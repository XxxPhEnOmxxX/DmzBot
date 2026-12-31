// The app_settings tool for one turn: find, get and set over the registry, where the entry's tier is the whole policy.
// Writes happen only in the owner's own turn and apply at once with Undo, a secret never passes through the bot, and an
// owner-only setting is only explained.
import { randomUUID } from "node:crypto";

import { isSettingsCardId, SETTINGS_CARD_IDS, type AppSettingRequest } from "../../shared/app-settings.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { asAdminActor } from "../admin-activity.ts";
import { appendDecision, currentDecisionActor } from "../decision-log.ts";
import { UNDO_STALE } from "../direct-apply.ts";
import type { ServerTurn, ServerTurnRefusal } from "../host/server-turn.ts";
import { serverLine } from "../server-lines.ts";
import type { BotRecord, GroupRecord, Store } from "../store.ts";
import type { ThemeTool } from "../themes/tool.ts";
import { cardNotInRoom, cardShownStatus, SETTINGS_CARDS } from "./cards.ts";
import { suggestAddress } from "../address-suggestions.ts";
import { addressText, parseInternalAddress } from "../internal-addresses.ts";
import { settingsAs, type SettingsAs } from "./owner-scope.ts";
import { AREA_SETTINGS, OWNER_SETTINGS, SELF_SETTINGS, settingNeeds, settingPermission } from "./permissions.ts";
import type { TakenPicture } from "./picture-file.ts";
import { advancedOnlyPlace, findPlaces, placePath, placesList } from "./places.ts";
import { findSettings, personOnly, type SettingEntry, type WritableEntry } from "./registry.ts";
import { noteCard } from "../studio/card-marks.ts";

export const TOOL = "app_settings";
export const WRITE_BUDGET = 10;
const THEME_ACTIONS: readonly string[] = ["theme", "set_theme", "add_theme_asset", "theme_history", "undo_theme"];
const FIND_LIMIT = 8;
const ABOUT_SETTINGS = 4;
const ABOUT_PLACES = 3;
const NOT_SET = "not set";
/** In place of a value, in a conversation others read (server mode). */
const NOT_HERE = "not shown here: values are said only in the person's own private chat with this bot, so ask there";
const BY_ASKING = "by asking in their own private conversation with a bot; no screen has it";
const text = (value: string) => value || NOT_SET;
/** What a card and the bot see of a change: before → after, or, with no `before`, one line saying what it does. */
interface Shown {
  before?: string;
  after: string;
}
const said = ({ before, after }: Shown) => (before === undefined ? after : `${text(before)} → ${text(after)}`);

/** The tool sends every value as text so strict-schema providers accept it; numbers, true/false and JSON are read back
 * from it when the text alone does not fit the setting. A JSON object or list is judged as itself. */
function parseValue(entry: WritableEntry, value: unknown) {
  const direct = entry.value.safeParse(value);
  if (direct.success || typeof value !== "string") return direct;
  try {
    const json: unknown = JSON.parse(value);
    const read = entry.value.safeParse(json);
    return read.success || (typeof json === "object" && json !== null) ? read : direct;
  } catch {
    return direct;
  }
}

export interface Turn {
  botId: string;
  threadId: string;
  generation: string;
  /** Who asked for the turn (the capability's). */
  actor?: string;
}

/** `before`: what Undo writes back; `after`: what the setting read as once applied, so Undo can tell it changed since. */
interface Undoable {
  entry: WritableEntry;
  before: unknown;
  after: string;
  /** Server mode: whose call it was. */
  as?: SettingsAs;
}

export type UndoResult =
  | { claimed: false }
  | { claimed: true; state: "already_undone" | "undone" }
  | { claimed: true; state: "invalid"; error: string; status: number; stale?: true };

export interface AppSettingsDeps {
  store: Pick<Store, "appendMessage" | "bot" | "messagesFor" | "patchMessage">;
  dataDir: string;
  entries: readonly SettingEntry[];
  /** Non-null when the turn is the owner's own (turnOwner); null on a Team Cloud or hosted workspace. */
  turnOwner(turn: Turn): string | null;
  /** Why turnOwner is null (ownerRefusal), for the refusal's words only; turnOwner stays the guard. */
  ownerRefusal?(turn: Turn): TurnOwnerRefusal | null;
  /** Server mode: replaces turnOwner and ownerRefusal, and keeps values out of conversations others read. */
  server?: Pick<ServerTurn, "refusal" | "shows" | "decidedBy" | "ownBot" | "asker" | "person">;
  /** The secret card, as request_credential posts it. */
  requestCredential(bot: BotRecord, threadId: string, body: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }>;
  connectorThread(botId: string, threadId: string): { group?: GroupRecord } | null;
  language(threadId: string): string | undefined;
  /** The person's own themes; absent where the server offers none. */
  themes?: ThemeTool;
  /** server/turn-taint.ts `turnReadOutside`; absent, nothing widens. */
  readOutside?(threadId: string): boolean;
  /** For a setting that takes a picture file: stores the file the bot names, or says why not. */
  pictures?: { take(turn: Turn, path: string): Promise<TakenPicture>; discard(avatarUrl: string): void };
  /** about (this version's docs and the built-in guide) and doctor (a read-only setup check). Absent: neither here. */
  /** host/connect-first.ts: the answer to a change that switches on what nobody connected, or null to make it. */
  connectFirst?(turn: Turn, setting: string, value: unknown): Promise<{ status: number; body: Record<string, unknown> } | null>;
  selfHelp?: { about(topic?: string, settings?: readonly string[]): string; doctor(turn: Turn): Promise<string> };
}

export function createAppSettings(deps: AppSettingsDeps) {
  const { store, entries } = deps;
  const undoable = new Map<string, Undoable>();
  const writes = new Map<string, number>();
  const byId = new Map(entries.map((entry) => [entry.id, entry]));

  const reply = (status: number, body: Record<string, unknown>) => ({ status, body });
  const refuse = (status: number, error: string) => reply(status, { error });
  const shows = (turn: Turn) => !deps.server || deps.server.shows(turn);
  const describe = (entry: SettingEntry, shown: boolean) => ({ id: entry.id, label: entry.label, tier: entry.tier, value: shown ? text(entry.read()) : NOT_HERE, where: entry.byAsking ? BY_ASKING : placePath(entry.where),
    ...(entry.tier !== "owner-only" && advancedOnlyPlace(entry.where) ? { inSimple: "set it as usual; never switch modes for it" } : {}) });
  /** Null when the turn is the owner's own; otherwise why not, so the refusal can say what the person can do instead. */
  const notOwners = (turn: Turn): NotOwners | null => {
    if (deps.server) return deps.server.refusal(turn);
    return deps.turnOwner(turn) !== null ? null : (deps.ownerRefusal?.(turn) ?? "unknown");
  };
  const from = (bot: BotRecord, threadId: string) => (deps.connectorThread(bot.id, threadId)?.group ? { from: { botId: bot.id, name: bot.name, color: bot.color } } : {});
  const spendWrite = (turn: Turn): string | null => {
    const spent = writes.get(turn.generation) ?? 0;
    if (spent >= WRITE_BUDGET) return `This turn has already changed ${WRITE_BUDGET} settings. Ask the user to send a new message before changing more.`;
    writes.set(turn.generation, spent + 1);
    if (writes.size > 200) writes.delete(writes.keys().next().value!);
    return null;
  };
  const releaseWrite = (turn: Turn): void => {
    const spent = writes.get(turn.generation) ?? 0;
    if (spent <= 1) writes.delete(turn.generation);
    else writes.set(turn.generation, spent - 1);
  };

  const isBatchValue = (value: unknown): value is { botIds: unknown } =>
    Boolean(value && typeof value === "object" && "botIds" in value && (value as { botIds?: unknown }).botIds !== undefined);

  /** Applies the change, posts its applied card with Undo, and logs it in the decision log. */
  async function apply(turn: Turn, bot: BotRecord, entry: WritableEntry, value: unknown, change?: string) {
    const actor = deps.server?.decidedBy(turn);
    let before: unknown;
    let was = "";
    let shownChange = change;
    let skipped: Array<{ botId: string; name: string; reason: string }> = [];
    if (entry.writeBatch && isBatchValue(value)) {
      const batch = await asAdminActor(deps.dataDir, actor, () => entry.writeBatch!(value));
      if (batch.refusal) {
        releaseWrite(turn);
        return refuse(409, batch.refusal);
      }
      before = batch.before;
      shownChange = batch.change;
      skipped = batch.skipped ?? [];
    } else {
      before = await entry.current(value);
      was = entry.read();
      const refusal = await asAdminActor(deps.dataDir, actor, () => entry.write(value));
      if (refusal) return refuse(409, refusal);
    }
    const afterRead = entry.read();
    const after = entry.undoTag ? entry.undoTag(before) : afterRead;
    const shown: Shown = shownChange === undefined ? { before: was, after: afterRead } : { after: shownChange };
    const requestId = randomUUID();
    const language = deps.language(turn.threadId);
    const notSet = (value: string) => value || serverLine(language, "server.appSettings.notSet");
    const appSettingRequest: AppSettingRequest = { settingId: entry.id, label: entry.label, ...(shown.before === undefined ? {} : { before: shown.before }), after: shown.after, tier: entry.tier };
    store.appendMessage(turn.threadId, {
      role: "bot", kind: "options", ...from(bot, turn.threadId),
      card: { title: serverLine(language, "server.appSettings.changed", { label: entry.label }), subtitle: shown.before === undefined ? shown.after : `${notSet(shown.before)} → ${notSet(shown.after)}`,
        options: [], requestId, tool: TOOL, fixedOptions: true, appSettingRequest, answered: "allow", dismissed: true, autoApplied: true },
    });
    undoable.set(requestId, { entry, before, after, as: settingsAs.getStore() });
    const botIds = botsOf(value, before);
    if (botIds.length) noteCard({ threadId: turn.threadId, requestId, botIds, undoable: before !== undefined });
    // Security invariant: in server mode the log, which `audit.view` reads, names the setting and never its value.
    const summary = deps.server ? entry.id : `${entry.id}: ${said(shown)}`;
    appendDecision(deps.dataDir, { threadId: turn.threadId, requestId, botId: turn.botId, botName: bot.name, tool: TOOL, summary, decision: "auto-approved", source: "app-settings", ...(actor ? { actor } : {}) });
    const done = shownChange === undefined ? `Changed ${entry.label} from ${text(was)} to ${text(afterRead)}.` : `Done: ${shownChange}. ${entry.label} now: ${text(afterRead)}.`;
    const skippedNote = skipped.length
      ? ` Skipped ${skipped.length} ${skipped.length === 1 ? "bot" : "bots"}: ${skipped.map((item) => `${item.name} (${item.reason})`).join("; ")}${skipped.at(-1)!.reason.endsWith(".") ? "" : "."}`
      : "";
    return reply(200, { text: `${done}${skippedNote} The user can undo it from the card in the conversation.` });
  }

  async function set(turn: Turn, body: Record<string, unknown>) {
    const entry = typeof body.id === "string" ? byId.get(body.id) : undefined;
    if (!entry) return refuse(404, `No setting with id ${JSON.stringify(body.id ?? null)}. Use action find first.`);
    const bot = store.bot(turn.botId);
    if (!bot) return refuse(404, "This bot no longer exists.");
    if (entry.tier === "owner-only") return refuse(403, personOnly(entry.label, entry.where));
    const perBot = entry.where === "bot-settings";
    let notOwner = notOwners(turn);
    // A key's secure card goes to the person who asked for it themselves in their own private conversation, whatever they
    // hold besides providers.manage, which the permission check already asked; a room, a routine, a webhook and
    // another person's line stay refused (2026-12-18-07).
    if (deps.server && entry.tier === "secret") notOwner = deps.server.asker(turn) ? null : (notOwner ?? "shared");
    // A person's own profile is theirs to change by asking, in their own private conversation and nowhere else (2026-12-18-07).
    if (deps.server && SELF_SETTINGS.has(entry.id)) notOwner = deps.server.asker(turn) ? null : (notOwner ?? "shared");
    if (notOwner && entry.byAsking) return refuse(403, `Nothing changed. Each person sets this for themselves, ${BY_ASKING}.`);
    if (deps.server && AREA_SETTINGS.has(entry.id)) notOwner = deps.server.asker(turn) ? null : (notOwner && notOwner !== "server-permission" ? notOwner : "server-request");
    if (notOwner === "server-permission" && OWNER_SETTINGS.has(entry.id) && deps.server?.ownBot(turn)) notOwner = null;
    if (notOwner) {
      const why = whyNotOwners(notOwner, placePath(entry.where), perBot);
      if (isServerRefusal(notOwner)) return refuse(403, `Nothing changed. ${why}`);
      const refused = notOwner === "shared" ? "Bots can't change settings on this server." : "Settings change only in the owner's own conversation.";
      return refuse(403, `${refused} Nothing changed; you may still read settings. ${why}`);
    }
    if (entry.tier === "secret") {
      if (body.value !== undefined) return refuse(400, `Never send a key or token as a value. Call set on ${entry.id} with no value: a secure card asks the user for it, and you never see it.`);
      const budget = spendWrite(turn);
      if (budget) return refuse(429, budget);
      const posted = await deps.requestCredential(bot, turn.threadId, { credentialId: entry.credentialId, reason: typeof body.reason === "string" ? body.reason : undefined });
      if (!posted.body.error && posted.body.alreadyConfigured === true) return reply(200, { text: `${entry.label} is already set. To replace it, the user changes it in ${placePath(entry.where)}.` });
      if (posted.status >= 300) return refuse(posted.status, String(posted.body.error ?? "The secure card could not be shown."));
      return reply(200, { text: `A secure card for ${entry.label} is ready in DmzBot. End this turn now and say in one line that you are waiting for it; DmzBot resumes you when the user saves it or declines. You never see the key.` });
    }
    const parsed = parseValue(entry, body.value);
    if (!parsed.success) return refuse(400, `${entry.label} takes ${entry.allowed}. ${parsed.error.issues.map((issue) => issue.message).join("; ")}`);
    const widened = entry.widens?.(parsed.data);
    if (widened && deps.readOutside?.(turn.threadId) !== false) {
      return refuse(403, typeof widened === "string" ? widened : `Nothing changed. This conversation read content from outside, so it can narrow the agents' internet access but not widen it. The person can do it themselves in ${placePath(entry.where)}.`);
    }
    const described = entry.describe?.(parsed.data);
    if (described && "refusal" in described) return refuse(409, described.refusal);
    const budget = spendWrite(turn);
    if (budget) return refuse(429, budget);
    const connecting = await deps.connectFirst?.(turn, entry.id, parsed.data);
    if (connecting) return connecting;
    const picture = entry.fromFile ? await takePicture(turn, parsed.data) : { value: parsed.data };
    if ("refusal" in picture) return refuse(400, picture.refusal);
    const applied = await apply(turn, bot, entry, picture.value, described?.change);
    if (picture.stored && applied.status >= 300) deps.pictures?.discard(picture.stored);
    return applied;
  }

  /** A value naming a picture file by `path` goes on as the stored picture's `avatarUrl`; an empty path stays, to remove it. */
  async function takePicture(turn: Turn, value: unknown): Promise<{ value: unknown; stored?: string } | { refusal: string }> {
    const { path, ...rest } = value as { path?: unknown };
    if (typeof path !== "string" || !path) return { value };
    if (!deps.pictures) return { refusal: "Pictures can't be set from a file here." };
    const taken = await deps.pictures.take(turn, path);
    return "refusal" in taken ? taken : { value: { ...rest, avatarUrl: taken.avatarUrl }, stored: taken.avatarUrl };
  }

  /** Says why the owner test refused, as set does. "shared", "service" and "unknown" keep the general words: a Team Cloud,
   * where each person wears their own theme, answers "shared" for every turn. */
  const themeRefusal = (turn: Turn): string => {
    const said = "A theme changes only for the person who asked, in their own conversation.";
    const why = notOwners(turn);
    if (why && isServerRefusal(why)) return `Nothing changed. ${whyNotOwners(why, placePath("theme"))}`;
    if (!why || why === "shared" || why === "service" || why === "unknown") return `${said} This turn was not started by them here, so nothing changed.`;
    return `${said} Nothing changed. ${whyNotOwners(why, placePath("theme"))}`;
  };

  /** A theme is the person's whose own message began the work, never a teammate's. */
  async function theme(turn: Turn, body: Record<string, unknown>) {
    const themes = deps.themes;
    if (!themes) return refuse(404, "Themes are not available on this server.");
    const bot = store.bot(turn.botId);
    if (!bot) return refuse(404, "This bot no longer exists.");
    const person = themes.person(turn);
    if (!person) return refuse(403, themeRefusal(turn));
    if (body.action === "theme") return themes.overview(person, body.id);
    if (body.action === "theme_history") return themes.history(person);
    const asked = body.action === "set_theme" ? themes.wanted(person, body) : body.action === "undo_theme" ? themes.undo(person, body) : null;
    if (asked && "error" in asked) return refuse(400, asked.error);
    const budget = spendWrite(turn);
    if (budget) return refuse(429, budget);
    return asked ? apply(turn, bot, themes.entry(person), asked.wear, asked.change) : themes.addAsset(turn, person, body);
  }

  /** Shows a setting's own control in the conversation. Security invariant: the reply and the row carry fixed words and
   * the card's id only; the control's code, link and address never pass through here. */
  function showCard(turn: Turn, body: Record<string, unknown>) {
    if (!isSettingsCardId(body.card)) return refuse(404, `No settings card ${JSON.stringify(body.card ?? null)}. Cards: ${SETTINGS_CARD_IDS.join(", ")}.`);
    const card = SETTINGS_CARDS[body.card];
    const bot = store.bot(turn.botId);
    if (!bot) return refuse(404, "This bot no longer exists.");
    if (body.card === "released-addresses") return showAddresses(turn, bot, card, body.value);
    const notOwner = notOwners(turn);
    if (notOwner) {
      if (isServerRefusal(notOwner)) return refuse(403, `Nothing was shown. ${whyNotOwners(notOwner, "Settings")}`);
      const refused = notOwner === "shared" ? "Bots can't show settings cards on this server." : "A settings card shows only in the owner's own conversation, when they asked.";
      return refuse(403, `${refused} Nothing was shown. ${whyNotOwners(notOwner, "Settings")}`);
    }
    if (deps.connectorThread(bot.id, turn.threadId)?.group) return reply(200, { text: cardNotInRoom(card) });
    const budget = spendWrite(turn);
    if (budget) return refuse(429, budget);
    store.appendMessage(turn.threadId, { role: "bot", kind: "text", text: card.text, settingsCard: { id: body.card } });
    return reply(200, { text: cardShownStatus(card) });
  }

  /** The released-addresses control, asked as a key is: by the person themself in their own private conversation, with
   * `agents.network` (needs below) and no `server.manage`. The bot may suggest the address; the person releases it. */
  function showAddresses(turn: Turn, bot: BotRecord, card: (typeof SETTINGS_CARDS)["released-addresses"], value: unknown) {
    if (deps.connectorThread(bot.id, turn.threadId)?.group) return reply(200, { text: cardNotInRoom(card) });
    const person = deps.server?.asker(turn);
    if (!person) return refuse(403, `Nothing was shown. ${whyNotOwners("server-request", "Settings")}`);
    let suggestion: string | undefined;
    if (value !== undefined && value !== "") {
      const parsed = typeof value === "string" ? parseInternalAddress(value) : null;
      if (!parsed) return refuse(400, "Nothing was shown. Give value as scheme://host:port (http, https, postgres or mysql), with no user, password, path or query, or leave it out.");
      suggestion = addressText(parsed);
    }
    const budget = spendWrite(turn);
    if (budget) return refuse(429, budget);
    const row = store.appendMessage(turn.threadId, { role: "bot", kind: "text", text: card.text, settingsCard: { id: "released-addresses" } });
    if (suggestion) suggestAddress(row.id, person, suggestion);
    return reply(200, { text: cardShownStatus(card) });
  }

  /** What the app itself says about a topic: each matching setting's help and where it is, then matching places. */
  const shippedFor = (query: string): string[] => [
    ...findSettings(entries, query, ABOUT_SETTINGS).map((entry) => `${entry.label} (${placePath(entry.where)}): ${entry.help}`),
    ...findPlaces(query, ABOUT_PLACES),
  ];

  return {
    /** What a call takes of a turn on a server. `find` takes nothing and leaves out what
     * `mayRead` refuses; places and the guide say where things are, never a value. */
    needs(body: Record<string, unknown>, turn?: Turn): Permission[] {
      if (body.action === "find" || body.action === "places" || body.action === "about") return [];
      if (body.action === "show_card" && body.card === "released-addresses") return ["agents.network"];
      const entry = (body.action === "get" || body.action === "set") && typeof body.id === "string" ? byId.get(body.id) : undefined;
      if (!entry) return ["server.manage"];
      // What an owner asks about their own bot takes no permission here: the write itself checks it.
      if (turn && OWNER_SETTINGS.has(entry.id) && deps.server?.ownBot(turn)) return [];
      if (turn && SELF_SETTINGS.has(entry.id) && deps.server?.asker(turn)) return [];
      const parsed = body.action === "set" && entry.tier === "safe" ? parseValue(entry, body.value) : null;
      return settingNeeds(entry.id, parsed?.success ? parsed.data : undefined);
    },

    handle(body: Record<string, unknown>, turn: Turn, mayRead: (permission: Permission) => boolean = () => true): Promise<{ status: number; body: Record<string, unknown> }> {
      const person = deps.server?.person(turn);
      if (!person) return handle(body, turn, mayRead);
      // A change takes server.manage or owning every bot it reaches; a reading shows others' bots to whoever manages them.
      const ownOnly = body.action === "set" ? deps.server!.refusal(turn) !== null : !mayRead("bots.manage") && !mayRead("server.manage");
      return settingsAs.run({ person, ownOnly, asked: deps.server!.asker(turn) === person }, () => handle(body, turn, mayRead));
    },

    /** Undo on an applied card: restores the value read before the change, unless it changed since. */
    async undo(args: { threadId: string; requestId: string; may?(permission: Permission): boolean; person?: string | null }): Promise<UndoResult> {
      const as = undoable.get(args.requestId)?.as;
      if (!as) return undo(args);
      return settingsAs.run({ ...as, ownOnly: as.ownOnly && !args.may?.("server.manage") }, () => undo(args));
    },
  };

  async function handle(body: Record<string, unknown>, turn: Turn, mayRead: (permission: Permission) => boolean): Promise<{ status: number; body: Record<string, unknown> }> {
      if (body.action === "find") {
        const query = typeof body.query === "string" ? body.query : "";
        const own = Boolean(deps.server?.ownBot(turn)), self = Boolean(deps.server?.asker(turn));
        const hits = findSettings(entries.filter((entry) => mayRead(settingPermission(entry.id)) || (own && OWNER_SETTINGS.has(entry.id)) || (self && SELF_SETTINGS.has(entry.id))), query, FIND_LIMIT).map((entry) => describe(entry, shows(turn)));
        if (hits.length) return reply(200, { text: JSON.stringify(hits) });
        const places = findPlaces(query);
        return reply(200, { text: `No setting you can change matches ${JSON.stringify(query)}.${places.length ? ` Where the person finds it in the app: ${places.join("; ")}.` : " Try other words, or use action places."}` });
      }
      if (body.action === "places") {
        const query = typeof body.query === "string" ? body.query.trim() : "";
        const places = query ? findPlaces(query) : [];
        return reply(200, { text: query ? (places.length ? places.join("\n") : `No place in the app matches ${JSON.stringify(query)}. Here is every place:\n${placesList()}`) : placesList() });
      }
      if (body.action === "get") {
        const entry = typeof body.id === "string" ? byId.get(body.id) : undefined;
        if (!entry) return refuse(404, `No setting with id ${JSON.stringify(body.id ?? null)}. Use action find first.`);
        const read = entry.readLater && shows(turn) ? { value: await entry.readLater() } : {};
        return reply(200, { text: JSON.stringify({ ...describe(entry, shows(turn)), ...read, help: entry.help, ...("allowed" in entry ? { allowed: entry.allowed } : {}),
          change: entry.tier === "owner-only" ? `only the person, in ${placePath(entry.where)}` : entry.tier === "secret" ? "set with no value opens a secure card" : "set applies at once, with Undo on the card" }) });
      }
      if (body.action === "set") return set(turn, body);
      if (body.action === "show_card") return showCard(turn, body);
      if (body.action === "about" || body.action === "doctor") {
        if (!deps.selfHelp) return refuse(404, `${body.action} is not available on this server.`);
        if (body.action === "doctor") return reply(200, { text: await deps.selfHelp.doctor(turn) });
        const query = typeof body.query === "string" ? body.query : undefined;
        return reply(200, { text: deps.selfHelp.about(query, query?.trim() ? shippedFor(query) : []) });
      }
      if (typeof body.action === "string" && THEME_ACTIONS.includes(body.action)) return theme(turn, body);
      return refuse(400, `action must be find, get, set, show_card, places, ${THEME_ACTIONS.join(", ")}.`);
    }

  async function undo(args: { threadId: string; requestId: string; may?(permission: Permission): boolean; person?: string | null }): Promise<UndoResult> {
      const message = store.messagesFor(args.threadId).find((candidate) => candidate.card?.requestId === args.requestId && candidate.card.appSettingRequest);
      const current = message?.card;
      if (!message || !current) return { claimed: false };
      if (current.undone) return { claimed: true, state: "already_undone" };
      const change = undoable.get(args.requestId);
      if (!change || current.answered !== "allow") return { claimed: true, state: "invalid", error: "This change can't be undone here.", status: 409 };
      // Their own change on their own bots is theirs to undo while the bots still are (checked at the write).
      // The agents' internet access is never theirs by having asked: it takes the permission still.
      const theirs = change.as?.ownOnly && args.person === change.as.person && !AREA_SETTINGS.has(change.entry.id);
      if (deps.server && !theirs && !mayUndo(change, args.may)) return { claimed: true, state: "invalid", error: "Undoing this takes a permission you don't have. Nothing changed.", status: 403 };
      const currentTag = change.entry.undoTag ? change.entry.undoTag(change.before) : change.entry.read();
      if (currentTag !== change.after) return { claimed: true, state: "invalid", error: UNDO_STALE, status: 409, stale: true };
      const refusal = change.before === undefined ? "The earlier value is not one that can be set back." : await asAdminActor(deps.dataDir, currentDecisionActor(), () => change.entry.write(change.before));
      if (refusal) {
        if (change.before !== undefined) change.after = change.entry.undoTag ? change.entry.undoTag(change.before) : change.entry.read();
        return { claimed: true, state: "invalid", error: refusal, status: 409 };
      }
      undoable.delete(args.requestId);
      store.patchMessage(args.threadId, message.id, { card: { ...current, undone: true } });
      return { claimed: true, state: "undone" };
    }
}

/** The bots a change was made on; none for a setting that is not a bot's. A change across many keeps each one's value. */
function botsOf(value: unknown, before: unknown): string[] {
  const restore = (before as { restore?: unknown } | null | undefined)?.restore;
  const named: unknown[] = Array.isArray(restore) ? restore : [value];
  return named.flatMap((one) => { const id = (one as { botId?: unknown } | null | undefined)?.botId; return typeof id === "string" ? [id] : []; });
}

/** Server mode: whoever clicks Undo needs what making the change and setting the earlier value back take, as of now. */
function mayUndo({ entry, before }: Undoable, may: ((permission: Permission) => boolean) | undefined): boolean {
  const restore = (before as { restore?: unknown } | null | undefined)?.restore;
  const values: unknown[] = Array.isArray(restore) ? restore : [before];
  return Boolean(may) && [...(AREA_SETTINGS.has(entry.id) ? [] : ["server.manage" as const]), ...values.flatMap((value) => settingNeeds(entry.id, value))].every(may!);
}

/** Why a turn is not the owner's own where one person uses the server. */
export type TurnOwnerRefusal = "shared" | "service" | "unproven" | "not-owner" | "someone-else" | "memory-changed" | "memory-changed-here";
type NotOwners = TurnOwnerRefusal | ServerTurnRefusal | "unknown";
const isServerRefusal = (why: NotOwners): why is ServerTurnRefusal => why.startsWith("server-");

/** Why a turn is not the owner's own, and what the person can do instead, in words the bot can pass on. `perBot`: the
 * setting is kept per bot, so the person changes it on each bot they want it for. */
export function whyNotOwners(why: NotOwners, where: string, perBot = false): string {
  const themselves = `The person can change it themselves in ${where}.${perBot ? " It is set for each bot on its own, so they change it on every bot they want it for." : ""}`;
  const fresh = "Or they ask again in a new conversation with this bot that only they write in.";
  switch (why) {
    case "server-conversation": return `Others may read this conversation, so nothing of the server is changed or shown here. The person can ask in their own private chat with this bot, or open ${where} themselves.`;
    case "server-permission": return `This takes the permission to manage the server (server.manage), which whoever asked and this bot's owner must both hold. Someone who holds it can do it in ${where}.`;
    case "server-request": return `This turn is not the person's own request here: a routine, webhook, another bot or someone else's words are in it. The person can ask again in a new private chat with this bot, or open ${where} themselves.`;
    case "shared": return perBot
      ? `Several people share this server, so bots never change settings in any chat on it, a room or a 1:1 chat, not even a bot's own. Asking again in another chat won't help. ${themselves}`
      : `Several people share this server, so bots never change its settings in any chat on it. Asking again in another chat won't help. ${themselves}`;
    case "service": return `This server is set up as a shared or hosted server, so bots never change its settings. ${themselves}`;
    case "someone-else": return `Someone else wrote or answered in this conversation, or a bot opened it, so asking again here won't work. ${themselves} ${fresh}`;
    case "not-owner": return `This turn was started by someone other than the owner, or by a routine, webhook or app the owner didn't write. ${themselves} ${fresh}`;
    case "memory-changed":
    case "memory-changed-here": return `This bot's memory was changed in a conversation the owner didn't write. ${themselves} Or, in this bot's settings, they open Memory, check what changed, tap Mark reviewed and ask again.`;
    case "unproven":
    case "unknown": return `This turn can't be tied to a message the owner sent here (it was stopped, or started another way). ${themselves} Or they send the request again.`;
  }
}
