// What a bot asks to have connected (2026-12-27-89): the request it leaves, the card about it and the answer to that card.
// Security invariants: asking connects nothing. The card is read from the server by each reader, as they stand then, and the
// message carries the bot and the item alone, so what the bot wrote is one line inside words of the server's. The yes is
// connect_bot's (or release_resource's) with the mark of what was shown, asked by a person's own session; whoever may not
// is refused with nothing changed, and recorded. Who is outside is told nothing of settings, and never kept.
import { createHash } from "node:crypto";

import { z } from "zod";

import type { ApprovalMode } from "../../shared/approval-mode.ts";
import { CAPABILITY_IDS } from "../../shared/capabilities.ts";
import type { ConnectionAskLine, ConnectionAskView } from "../../shared/connection-ask.ts";
import { CONNECTION_IDS, isConnectionId, type ConnectionId } from "../../shared/connections.ts";
import type { ResourceKey } from "../../shared/resource-grants.ts";
import { nodeId } from "../../shared/studio.ts";
import { ASKED_OUTSIDE, type ConnectionRequest, type ConnectionRequests } from "../connection-requests.ts";
import type { ProfileOff } from "../never-wider.ts";
import { redactSecretsInText } from "../redact.ts";
import { may } from "../request-auth.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import { StudioRefusal, type StudioOperations } from "../studio/apply.ts";
import { ITEM_NAME } from "../studio/connection-operations.ts";
import type { StudioViewer } from "../studio/structure.ts";
import { mayConnect } from "./may-connect.ts";
import { oneLine } from "./text-clip.ts";

export const REASON_MAX = 200;
/** Cards already posted are remembered for so many turns: one a turn for each item. */
const TURNS_KEPT = 200;

export interface AskingTurn {
  botId: string;
  /** The bot whose turn it is, when it asks for another. */
  by?: string;
  threadId: string;
  generation?: string;
  /** Who asked for the turn. */
  actor?: string;
  /** Nobody is there to read a card (ADR 0021). */
  unattended: boolean;
}
type Item = ConnectionId | ResourceKey;
type Say = (key: ServerLineKey, params?: Record<string, string | number>) => string;

/** What each lets the bot do, in one sentence. */
const BRINGS = {
  data: "server.connection.brings.data",
  pages: "server.connection.brings.pages",
  automations: "server.connection.brings.automations",
  teamwork: "server.connection.brings.teamwork",
  "skill-authoring": "server.connection.brings.skill-authoring",
  setup: "server.connection.brings.setup",
  credentials: "server.connection.brings.credentials",
  images: "server.connection.brings.images",
  voice: "server.connection.brings.voice",
  email: "server.connection.brings.email",
  research: "server.connection.brings.research",
  files: "server.connection.brings.files",
  web: "server.connection.brings.web",
  subagents: "server.connection.brings.subagents",
  browser: "server.connection.brings.browser",
  computer: "server.connection.brings.computer",
  "dmzbot-docs": "server.connection.brings.dmzbot-docs",
  "social-posts": "server.connection.brings.social-posts",
} as const satisfies Record<ConnectionId, string>;
const APPROVAL = {
  ask: "server.connection.approval.ask",
  edits: "server.connection.approval.edits",
  auto: "server.connection.approval.auto",
  full: "server.connection.approval.full",
  custom: "server.connection.approval.custom",
} as const satisfies Record<ApprovalMode, string>;

export interface ConnectionAsksDeps {
  store: { bot(id: string): BotRecord | null | undefined; appendMessage: Store["appendMessage"]; activePath: Store["activePath"] };
  requests: Pick<ConnectionRequests, "ask" | "refuse" | "close" | "openFor" | "refusedFor">;
  operations: Pick<StudioOperations, "preview" | "apply">;
  /** What a person sees and may do now, without a session of theirs; null for who may do nothing here. */
  viewer(person: string): StudioViewer | null;
  profileOff: ProfileOff;
  /** Whether they answer for the bot through its group. */
  responds(person: string, botId: string): boolean;
  /** Why the bot goes without a capability: nobody connected it, or somebody switched it off; null when it has it. */
  lacks(bot: BotRecord, item: string): "connection" | "limit" | null;
  resources: {
    /** The one of the company's by its exact name. */
    find(name: string): Promise<ResourceKey | null>;
    /** As `lacks`: not released to the bot, or left out by the bot itself. */
    lacks(bot: BotRecord, resource: ResourceKey): "connection" | "limit" | null;
    /** What a reader who may release it is told of it: how far it goes, and by which accounts. */
    details(resource: ResourceKey, bot: BotRecord, say: Say): Promise<string[]>;
  };
  /** Something here can speak for the bot: without it, connecting voice gives it nothing. */
  voiceSetUp(bot: BotRecord): boolean;
  /** Whose line it is, in a room. */
  from(botId: string, threadId: string): Message["from"] | undefined;
  /** Somebody outside is in this conversation, or began it. */
  outside(threadId: string): boolean;
  /** What the bot says there goes to a messenger. */
  messenger(threadId: string): boolean;
  readOutside(threadId: string): boolean;
  /** Where this server opens on the web; null when this server has no address. */
  link(): string | null;
  /** Who talks to the bot, in words. */
  audience(bot: BotRecord, say: Say): string;
  approval(bot: BotRecord): ApprovalMode;
  /** Tells who may connect it. */
  notify(botId: string, item: string): void;
  /** A row in the admin activity: somebody asked for what they may not do, or said no. Neither has the reason. */
  denied(viewer: StudioViewer, bot: BotRecord, item: string): void;
  refused(viewer: StudioViewer, bot: BotRecord, item: string): void;
  language(person: string): string | undefined;
  threadLanguage(threadId: string): string | undefined;
}

export class ConnectionAskRefusal extends StudioRefusal {
  /** What there is to answer now. */
  readonly view?: ConnectionAskView;
  constructor(status: number, code: string, line: ServerLineKey, view?: ConnectionAskView, params?: Record<string, string>) {
    super(status, code, line, undefined, params);
    this.view = view;
  }
}

const asked = z.object({ item: z.string().trim().min(1).max(200), reason: z.string().trim().min(1).max(4_000) }).strict();
/** As app_settings asks: what the person asked for themselves has nothing more to say. */
const switched = asked.partial({ reason: true });
const isResource = (item: string): item is ResourceKey => item.startsWith("mcp:") || item.startsWith("app:");
const isItem = (item: string): item is Item => isConnectionId(item) || isResource(item);
const resourceOf = (key: ResourceKey) => ({ family: key.startsWith("app:") ? "app" as const : "mcp" as const, name: key.slice(4) });

export const itemName = (item: string, say: Say): string => (isConnectionId(item) ? say(ITEM_NAME[item])
  : resourceOf(item as ResourceKey).family === "app" ? say("server.studio.impact.app", { name: item.slice(4) }) : say("server.studio.impact.mcp", { name: item.slice(4) }));

/** Whether they may connect `item` to `bot` now. */
export function mayConnectItem({ profileOff, responds }: Pick<ConnectionAsksDeps, "profileOff" | "responds">, { person, auth, visible }: StudioViewer, bot: BotRecord, item: string): boolean {
  if (!visible.bot(bot.id)) return false;
  if (!isConnectionId(item)) return isResource(item) && may(auth, "connectors.manage");
  return mayConnect({ person, holds: (permission) => may(auth, permission), edits: visible.level(bot.id) === "edit", responds: responds(person, bot.id) }, bot, item, profileOff).ok;
}

export function createConnectionAsks(deps: ConnectionAsksDeps) {
  const { store, requests, operations, resources } = deps;
  const missing = () => new ConnectionAskRefusal(404, "missing", "server.studio.refused.missing");
  const sayTo = (viewer: StudioViewer): Say => (key, params) => serverLine(deps.language(viewer.person), key, params);
  const seen = (viewer: StudioViewer, botId: string): BotRecord => {
    const bot = store.bot(botId);
    if (!bot || !viewer.visible.bot(botId)) throw missing();
    return bot;
  };
  const openOf = (botId: string, item: string) => requests.openFor(botId)?.find((one) => one.item === item);
  const operationFor = (bot: BotRecord, item: Item, opens?: true) => [isConnectionId(item)
    ? { op: "connect_bot", bot: bot.id, items: [item], ...(opens ? { opens } : {}) }
    : { op: "release_resource", ...resourceOf(item), node: nodeId("bot", bot.id) }];

  function stateOf(bot: BotRecord, item: Item, open: ConnectionRequest | undefined): ConnectionAskView["state"] {
    const lacks = isConnectionId(item) ? deps.lacks(bot, item) : resources.lacks(bot, item);
    if (lacks === null || (lacks === "limit" && !open?.opens)) return "connected";
    return open ? "open" : requests.refusedFor(bot.id).some((one) => one.item === item) ? "refused" : "closed";
  }

  /** What this reader is shown now, with the mark of the operation under it. */
  async function look(viewer: StudioViewer, botId: string, item: string): Promise<{ view: ConnectionAskView; bot: BotRecord; under?: string; operation: object[] }> {
    const bot = seen(viewer, botId);
    if (!isItem(item)) throw missing();
    const say = sayTo(viewer), what = itemName(item, say), who = bot.name, open = openOf(botId, item), state = stateOf(bot, item, open);
    const allowed = mayConnectItem(deps, viewer, bot, item), title = say("server.connection.title", { what, who }), operation = operationFor(bot, item, open?.opens);
    if (state !== "open" || !open) return { bot, operation, view: { state, title, lines: [], may: allowed } };
    const lines: ConnectionAskView["lines"] = [], add = (kind: ConnectionAskLine, text: string) => void lines.push({ kind, text });
    if (isConnectionId(item)) add("brings", say(BRINGS[item]));
    else {
      add("brings", say("server.connection.brings.resource", { what }));
      if (allowed) for (const text of await resources.details(item, bot, say)) add("brings", text);
    }
    // Security: what the bot wrote may quote its conversation: for who configures the bot, and who reads that conversation.
    const reads = allowed || viewer.visible.level(botId) === "edit" || (open.threadId !== undefined && viewer.visible.thread(open.threadId));
    if (open.forgotten) add("reason", say("server.connection.reasonGone"));
    else if (open.reason && reads) add("reason", say("server.connection.reason", { who, reason: open.reason }));
    if (open.readOutside) add("outside", say("server.connection.readOutside"));
    if (!allowed) {
      add("who", isResource(item) ? say("server.connection.who.connectors", { who }) : item === "computer" ? say("server.connection.who.computer", { who }) : say("server.connection.who.manages", { who }));
      return { bot, operation, view: { state, title, lines, may: false } };
    }
    const preview = await operations.preview(viewer, operation);
    add("audience", deps.audience(bot, say));
    add("approval", say(APPROVAL[deps.approval(bot)]));
    // Its first line is the title's, and a capability's last one is when it applies.
    for (const text of preview.lines.slice(1, isConnectionId(item) ? -1 : undefined)) add("limit", text);
    add("applies", say("server.studio.connection.applies"));
    add("where", say("server.connection.where", { who }));
    const mark = createHash("sha256").update(JSON.stringify([preview.mark, title, lines])).digest("hex");
    return { bot, operation, under: preview.mark, view: { state, title, lines, may: true, mark } };
  }

  const posted = new Map<string, Set<string>>();
  /** One card for each item in a turn, however often the bot asks; and while the request is open (`waiting`), one in
   * the conversation: the card is read as things stand, so the one there still answers it. */
  function postOnce({ botId, by, threadId, generation }: AskingTurn, bot: BotRecord, item: Item, waiting: boolean): void {
    if (waiting && store.activePath(threadId).some((one) => one.connectionAsk?.botId === botId && one.connectionAsk.item === item)) return;
    if (generation !== undefined) {
      const key = `${threadId}\n${generation}`, items = posted.get(key) ?? new Set();
      if (items.has(item)) return;
      posted.set(key, items.add(item));
      if (posted.size > TURNS_KEPT) posted.delete(posted.keys().next().value!);
    }
    const say: Say = (key, params) => serverLine(deps.threadLanguage(threadId), key, params), from = deps.from(by ?? botId, threadId);
    store.appendMessage(threadId, { role: "bot", kind: "text", ...(from ? { from } : {}), text: say("server.connection.asked", { who: bot.name, what: itemName(item, say) }), connectionAsk: { botId, item } });
  }

  const reply = (text: string) => ({ status: 200, body: { ok: true, text } });
  const GO_ON = "Go on with what you can do without it, and do not wait for it.";
  const NOT_HERE = "You can't do that here. Say so in one line, without naming a setting or that something is missing, and go on with what you can do.";

  /** Nothing is kept and no card is shown: a yes to it would give the bot no voice. */
  function noVoice({ actor, unattended, threadId }: AskingTurn): string {
    const none = "Nothing was asked: this server has no voice service set up, so connecting voice would not let you speak.";
    const who = "whoever manages AI providers and keys on this server";
    if (unattended || !actor) return `${none} Setting it up is for ${who}. Nobody is here to answer: do what you can without it, and end by saying both.`;
    const viewer = deps.viewer(actor), link = deps.messenger(threadId) ? deps.link() : null;
    const how = viewer && may(viewer.auth, "providers.manage") ? `The person here can set it up, in Settings on the web${link ? `, at ${link}` : ""}.` : `The person here can't set it up: that is for ${who}.`;
    return `${none} ${how} Tell them both in one line. ${GO_ON}`;
  }

  return {
    /** `opens`: it was asked to be switched on in the bot too. */
    async ask(turn: AskingTurn, input: unknown, opens?: true): Promise<{ status: number; body: Record<string, unknown> }> {
      const parsed = (opens ? switched : asked).safeParse(input), bot = store.bot(turn.botId);
      if (!parsed.success || !bot) return { status: 400, body: { error: "request_connection takes item and reason." } };
      const outside = deps.outside(turn.threadId), { item: named } = parsed.data;
      const own = (CAPABILITY_IDS as readonly string[]).includes(named) || isConnectionId(named), item = own ? named : await resources.find(named);
      if (item === null) return outside ? reply(NOT_HERE) : { status: 400, body: { error: `Nothing here is called ${JSON.stringify(named)}. item is one of ${CONNECTION_IDS.join(", ")}, or the exact name of one of the company's servers or apps.` } };
      const lacks = own ? deps.lacks(bot, item) : resources.lacks(bot, item as ResourceKey);
      if (item === "voice" && (lacks !== "limit" || opens) && !deps.voiceSetUp(bot)) return reply(outside ? NOT_HERE : noVoice(turn));
      if (lacks === null) return reply("You already have it. If a tool of it is not in your list, it comes with your next message.");
      if ((lacks === "limit" && !opens) || !isItem(item)) return reply(outside ? NOT_HERE : "Somebody switched this off for you, so it is not for you to ask. Say so in one line if it matters, and go on.");
      const reason = parsed.data.reason === undefined ? undefined : oneLine(redactSecretsInText(parsed.data.reason), REASON_MAX);
      const { state, quiet } = requests.ask(bot.id, item, { ...(reason ? { reason } : {}), threadId: turn.threadId, ...(outside ? { asked: ASKED_OUTSIDE } : turn.actor ? { asked: turn.actor } : {}),
        ...(deps.readOutside(turn.threadId) ? { readOutside: true } : {}), ...(opens ? { opens } : {}) });
      if (state === "full") return reply(outside ? NOT_HERE : `You have too many open requests, so this one was not kept. Say what is missing in one line. ${GO_ON}`);
      const viewer = outside || turn.unattended || !turn.actor ? null : deps.viewer(turn.actor), able = viewer !== null && mayConnectItem(deps, viewer, bot, item);
      if (viewer) postOnce(turn, bot, item, state === "updated");
      if (!able && !quiet) deps.notify(bot.id, item);
      if (outside) return reply(NOT_HERE);
      if (!viewer) return reply("The request is kept, and whoever can connect it is told. Nobody is here to answer: do not wait. Do what you can without it, and end by saying what was missing.");
      const link = deps.messenger(turn.threadId) ? deps.link() : null;
      const where = deps.messenger(turn.threadId) ? `The person answers it on the web${link ? `, at ${link}` : ""}: give them that in one line; a yes said in this chat connects nothing.`
        : "A card is in the conversation; a yes said in words connects nothing.";
      return reply(`${able ? `Asked. ${where}` : `Asked. The person here can't connect it: whoever can is told. ${where}`} ${GO_ON} Once connected, it is yours from your next message.`);
    },

    view: async (viewer: StudioViewer, botId: string, item: string): Promise<ConnectionAskView> => (await look(viewer, botId, item)).view,

    async answer(viewer: StudioViewer, botId: string, item: string, { answer, mark }: { answer: "connect" | "later"; mark?: string }): Promise<ConnectionAskView> {
      const { view, bot, under, operation } = await look(viewer, botId, item);
      if (view.state !== "open") return view;
      if (!view.may) {
        deps.denied(viewer, bot, item);
        throw new ConnectionAskRefusal(403, "denied", "server.connection.refused", undefined, { who: bot.name });
      }
      if (answer === "later") {
        requests.refuse(botId, item);
        deps.refused(viewer, bot, item);
        return (await look(viewer, botId, item)).view;
      }
      if (mark === undefined || mark !== view.mark) throw new ConnectionAskRefusal(409, "changed", "server.studio.refused.changed", view);
      try {
        await operations.apply(viewer, operation, under);
      } catch (error) {
        if (!(error instanceof StudioRefusal) || error.status !== 409) throw error;
        throw new ConnectionAskRefusal(409, "changed", "server.studio.refused.changed", (await look(viewer, botId, item)).view);
      }
      requests.close(botId, [item]);
      return (await look(viewer, botId, item)).view;
    },
  };
}
export type ConnectionAsks = ReturnType<typeof createConnectionAsks>;
