// The lasting calls of a bot's own tools that have no card of their own, in a conversation that holds them
// (risk-gate.ts), and what it publishes under an "ask before sending" rule of its own: the route refuses at once, posts a card, and the person's yes lets that same call through once. Nothing
// waits inside a call, so no engine's time limit matters.
// Security invariants: a yes is for one route and body, one conversation, one bot and whoever the turn acts for, once, for
// nine minutes; a card nobody here remembers runs nothing.
import { shownName } from "../messengers/sender.ts";
import { createHash, randomUUID } from "node:crypto";

import type { ApprovalMode } from "../../shared/approval-mode.ts";
import type { ToolClass } from "../../shared/action-class.ts";
import type { OutboundPolicy } from "../../shared/outbound.ts";
import type { OptionCardData } from "../../shared/wire.ts";
import { classOf, type ClassOfCall } from "../action-class.ts";
import { MCP_CALL_ROUTE, mcpCallClass } from "../mcp-door.ts";
import type { FillConsent } from "../login-fill.ts";
import { HELD_NOTE } from "../auto-approve.ts";
import { sendsWithoutAsking } from "../outbound-hold.ts";
import { movesMoney } from "../risk-gate.ts";
import { personDriven } from "./unattended-turns.ts";
import { redactSecretsInText } from "../redact.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import type { Store } from "../store.ts";
import { parseTriggerRequest } from "../trigger-tools.ts";

const WAIT_MS = 9 * 60_000;
const FILL_LOGIN = "/api/internal/fill-login";
const SHOWN_MAX = 4_000;

export interface HeldTurn { botId: string; threadId: string; generation: string }

export interface HeldActionsDeps {
  store: Pick<Store, "appendMessage" | "messagesFor" | "patchMessage">;
  holds(botId: string, threadId: string): boolean;
  /** This turn's saved logins need no card (freeSavedLogin). */
  savedLoginFree?(turn: HeldTurn): boolean;
  /** Where a fill_login would type and as whom, for its card; never a password. */
  loginTarget?(turn: HeldTurn, body: Body): Promise<{ site: string; login?: string; email?: string } | undefined>;
  /** An app_settings call that changes only the person's own look (themes/tool.ts `ownLook`). */
  ownLook(turn: HeldTurn, body: Record<string, unknown>): boolean;
  /** The conversation of a link whose other bot operates this one (host/line-front.ts `connected`). */
  operatingBot?(threadId: string): boolean;
  /** A demands call that changes one in a line of work that is not the turn's (host/line-front.ts). */
  demandElsewhere?(turn: HeldTurn, body: Record<string, unknown>): boolean;
  /** The turn answers a conversation of a messenger, which is the one its messenger tool acts on (host/messenger-transfer.ts). */
  messengerTurn?(turn: HeldTurn): boolean;
  /** Who left the message of this number, for the card of who would be ignored or blocked (host/messenger-messages-left.ts). */
  messengerLeft?(turn: HeldTurn, number: number): { name: string; phone?: string } | null;
  /** Whoever the turn acts for (host/turn-actor.ts). */
  actorOf(threadId: string, generation: string): string | null;
  triggerKind(id: string): "schedule" | "app" | "webhook";
  /** The class a person saved for a tool of their own MCP server; `server` lists the names mounted as one. */
  savedToolClass(server: readonly string[], tool: string): ToolClass | undefined;
  /** The room this conversation belongs to: posting there is answering. */
  roomOf(threadId: string): string | undefined;
  bot(id: string): { name: string; color: string; outbound?: OutboundPolicy } | null | undefined;
  /** Nobody is in this turn's conversation: its mandate answers there, never a card. */
  unattended(turn: HeldTurn): boolean;
  /** Hands the answer to the turn parked on the card; false when none is parked yet. */
  answered(threadId: string, messageId: string, text: string): boolean;
  posted?(turn: HeldTurn, title: string): void;
}

type Body = Record<string, unknown>;
/** What a route would do, as the tool classOf knows; null when this call of it asks nothing. */
export type What = { tool: string; args: Body; mcp?: { servers: string[]; server: string; tool: string; declared: ClassOfCall["declared"] } };
type Describe = (body: Body, turn: HeldTurn, deps: Pick<HeldActionsDeps, "roomOf" | "triggerKind"> & Partial<Pick<HeldActionsDeps, "ownLook" | "operatingBot" | "demandElsewhere" | "messengerTurn">>) => What | null;

const as = (tool: string, more: Body = {}): Describe => (body) => ({ tool, args: { ...body, ...more } });
/** Reading, organising, answering, or native (commands, files, clicks: not classified). */
const PASS = "pass";
/** The route has a card of its own, or refuses by itself. */
const OWN = "own";

function declaresProvider(body: Body): boolean {
  if (body.action !== "set" || body.id !== "engines") return false;
  try {
    const value = typeof body.value === "string" ? JSON.parse(body.value) as unknown : body.value;
    return (value as { kind?: unknown } | null)?.kind === "declare";
  } catch {
    return false;
  }
}

/** Every internal route a turn can POST to. A new one is named here, or held-actions.test.ts fails. */
type Rule = Describe | "pass" | "own";
const RULES: ReadonlyArray<readonly [string, Rule]> = [
  ...["hook", "tool-result", "tool-timing", "options-card", "attach-file", "voice-note", "speech/generate", "images/generate",
    "images/edit", "videos/generate", "helpers/decide", "helpers/extract", "what-changed", "waits", "waits/cancel", "check-backs",
    "notifications/read", "thread-title", "x/search", "x/user-posts", "x/post", "x/profile", "research/search", "research/endpoint",
    "research/call", "threads", "threads/:id/close", "main-thread", "folders", "folders/move", "coordinate-bots", "retry-thread",
    "post-to-thread", "bursts", "channel-event", "connectors/request", "connectors/find", "data/mcp", "request-credential",
    "request-sign-in", "browser/mcp", "computer/mcp", "computer/select", "computer/journal", "vm-exec", "skill-burgers/run",
    "skill-burgers/resume", "mcp-http/:kind"].map((path): [string, Rule] => [path, PASS]),
  ...["connectors/mcp", "email/mcp", "team-memory", "bot-deletion-requests", "team-setup-requests", "studio", "profile-requests", "model-requests",
    "skills/stage", "agent-links", "group-connections", "write-first"].map((path): [string, Rule] => [path, OWN]),
  // Asking for a connection (connection-asks.ts) connects nothing: it leaves a request, and the card a person answers is
  // its own. Held, work with nobody there could not say what it lacks; what connects is held on its own route.
  ["connection-requests", OWN],
  ["people/message", as("message_person")],
  // A person's own MCP server, asked by whoever makes the call (drivers/chat-mcp-tools.ts) before it reaches the server.
  ["mcp-call", (body) => {
    const server = String(body.server ?? ""), tool = String(body.tool ?? "");
    const aliases = Array.isArray(body.aliases) ? body.aliases.filter((one): one is string => typeof one === "string").slice(0, 20) : [];
    const declared = { readOnlyHint: body.readOnlyHint === true, destructiveHint: body.destructiveHint === true };
    return { tool: `${server}: ${tool}`.slice(0, 200), args: (body.arguments ?? {}) as Body, mcp: { servers: [server, ...aliases], server, tool, declared } };
  }],
  // Posting where the turn already speaks is answering (and the route refuses it).
  ["post-to-room", (body, turn, deps) => {
    const room = deps.roomOf(turn.threadId);
    return room && body.groupId === room ? null : { tool: "post_to_room", args: body };
  }],
  ["create-bot", as("create_bot")],
  ["create-room", as("manage_room", { action: "create" })],
  ["manage-room", as("manage_room")],
  ["pages/publish", as("publish_page")],
  ["pages/unpublish", as("unpublish_page")],
  // What widens a link has a card of its own (page-link-tool.ts) and what only narrows asks nothing.
  ["page-links", (body) => (body.action === "new_address" ? { tool: "page_links", args: body } : null)],
  // The route publishes when the action is left out; looking up what is hosted is reading.
  ["apps/publish", (body) => (body.action === "status" ? null : { tool: "publish_app", args: { ...body, action: body.action ?? "publish" } })],
  ["share", as("share")],
  // Listing tools reads; a classification has its own card when it widens (routes/internal-mcp.ts).
  ["mcp-servers", (body, turn, deps) => (body.action === "tools" || body.action === "classify" ? null : as("mcp_server")(body, turn, deps))],
  // Declaring where an AI's key goes is refused outright in such a conversation (app-settings/registry-declarations.ts):
  // a card here would ask for a yes that changes nothing.
  ["app-settings", (body, turn, deps) => (declaresProvider(body) || deps.ownLook?.(turn, body) ? null : as("app_settings")(body, turn, deps))],
  ["event-channel", as("event_flow")],
  // Whoever made another bot an operator of this one said yes to that, and nobody is in their link's conversation to ask.
  ["line-act", (body, turn, deps) => (deps.operatingBot?.(turn.threadId) ? null : { tool: "line_act", args: body })],
  ["demands", (body, turn, deps) => (deps.demandElsewhere?.(turn, body) && !deps.operatingBot?.(turn.threadId) ? { tool: "demands", args: { ...body, action: "elsewhere" } } : null)],
  // Every turn there read someone from outside, and nobody is in it to say yes. Passing on that same conversation goes: only
  // to a bot of that channel, and the rule between groups already cuts what goes with it. Asking for no more messages does
  // not: it holds in every channel of the company on that service. A report
  // and "off_matter" act on that conversation too, and the route refuses them where no matter is open (messenger-matter.ts).
  // Reading what strangers left changes nothing (the route says who may); ignoring, blocking and settings wait as the rest.
  ["messenger", (body, turn, deps) => (body.action === "left_read" || (["transfer", "report", "off_matter"].includes(body.action as string) && deps.messengerTurn?.(turn)) ? null : { tool: "messenger", args: { ...body, action: "elsewhere", asked: body.action } })],
  ["skill-burgers/edit", as("workflow_edit", { action: "set_when" })],
  ["skill-burgers/undo", as("workflow_edit", { action: "undo" })],
  ["memory", as("memory_update")],
  ["memory/log", as("memory_log")],
  ["fill-login", as("fill_login")],
  ["cloud-computer/reset", as("reset_cloud_computer")],
  // A routine change has its own card; a webhook's or an app's applies on its own.
  ["trigger-requests", (body, _turn, deps) => {
    const request = parseTriggerRequest(body, deps.triggerKind);
    if (request.ok && request.kind === "schedule") return null;
    const action = request.ok ? request.operation.action : "create";
    // Taking one over posts its own card, whatever the conversation read (host/take.ts).
    if (action === "take") return null;
    // Answering what waits has its own checks and card (host/pending-tool.ts).
    if (action === "allow" || action === "deny") return null;
    return { tool: action === "delete" ? "delete_trigger" : "trigger", args: { ...body, action } };
  }],
];
export const HELD_ROUTES: Readonly<Record<string, Rule>> = Object.fromEntries(RULES.map(([path, rule]) => [`/api/internal/${path}`, rule]));

/** What puts the bot's work where others reach it, and so follows its "Send on your behalf" rule. */
const publishes = (path: string, { action }: Body): boolean =>
  (path === "/api/internal/apps/publish" && (action ?? "publish") === "publish")
  || (path === "/api/internal/share" && (action === "publish" || action === "publish_to_repo"));

/** Messages, which a rule that sends without asking was chosen to let through, after outside content too. */
const SENDS = new Set(["/api/internal/people/message", "/api/internal/post-to-room"]);

/** Whether a call of this route is looked at. Only then may the door read its body: the engine's hooks read the
 * request stream themselves, and a second reader waits forever. */
export const describesCall = (path: string): boolean => typeof HELD_ROUTES[path] === "function";

const stable = (value: unknown): string => JSON.stringify(value, (_key, one: unknown) =>
  one && typeof one === "object" && !Array.isArray(one) ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => (a < b ? -1 : 1))) : one);

const ANSWERS = {
  allowed: (tool: string) => `The person allowed what was waiting on their card (${tool}). Call it again now with exactly the same arguments; it goes through once.`,
  denied: (tool: string) => `The person said no to what was waiting on their card (${tool}). Do not try it again; go on without it.`,
  expired: (tool: string) => `Nobody answered the card for ${tool} in time, so it was not done.`,
};
const AFTER = "A card was posted for them. You will be told their answer; only then call this again with exactly the same arguments.";
const REFUSAL = {
  "approval.held.outsideContent": `Not done yet: this conversation read content from outside, so this needs the person's yes. ${AFTER}`,
  "approval.held.outbound": `Not done yet: this bot asks before sending on a person's behalf, so this needs their yes. ${AFTER}`,
};

/** Q921: a saved login goes with no card only at Auto ("Approve for me") and Full access, in a turn a person's own
 * message started (or a card's answer continued) that no mandate decides. Every other level and turn keeps the card. */
export const freeSavedLogin = ({ level, request, generation, mandated }: {
  level: ApprovalMode; request: { personLine?: true; origin?: { kind: string }; generations: ReadonlySet<string> } | undefined; generation: string; mandated: boolean;
}): boolean => (level === "auto" || level === "full") && !mandated && personDriven(request) && request!.generations.has(generation);

/** Security: the name is of someone outside, on a card that asks for a yes: one short line (sender.ts), in quotes it
 * cannot close, and said to be theirs. */
function leftWho(deps: Pick<HeldActionsDeps, "messengerLeft">, turn: HeldTurn, path: string, { action, number }: Body): string {
  if (path !== "/api/internal/messenger" || (action !== "left_block" && action !== "left_ignore") || !Number.isInteger(number)) return "";
  const found = deps.messengerLeft?.(turn, number as number);
  if (!found) return "";
  const language = conversationLanguage(turn.threadId), name = shownName(found.name.replace(/["“”«»]/g, ""));
  const who = serverLine(language, name ? "server.messengers.leftCardWho" : "server.messengers.leftCardNoName", { number: String(number), name });
  return `${who}\n${found.phone ? `${serverLine(language, "server.messengers.leftCardPhone", { phone: shownName(found.phone) })}\n` : ""}`;
}

export function createHeldActions(deps: HeldActionsDeps) {
  // ponytail: kept in memory, so a restart closes the open cards on their answer; the bot asks again.
  const open = new Map<string, { key: string; threadId: string; clock: ReturnType<typeof setTimeout> }>();
  const grants = new Map<string, number>();

  const find = (threadId: string, requestId: string) => deps.store.messagesFor(threadId).find((one) => one.card?.requestId === requestId && one.card.heldAction);

  /** Hands a settled card's answer to the parked turn, once. */
  function resume(threadId: string, messageId: string): boolean {
    const card = deps.store.messagesFor(threadId).find((one) => one.id === messageId)?.card;
    const held = card?.heldAction;
    if (!card || !held?.result || held.resumed || !deps.answered(threadId, messageId, ANSWERS[held.result](held.tool))) return false;
    deps.store.patchMessage(threadId, messageId, { card: { ...card, heldAction: { ...held, resumed: true } } });
    return true;
  }

  function settle(threadId: string, requestId: string, result: keyof typeof ANSWERS, patch: Partial<OptionCardData>): void {
    const pending = open.get(requestId);
    if (pending) clearTimeout(pending.clock);
    open.delete(requestId);
    const message = find(threadId, requestId);
    if (!message?.card) return;
    deps.store.patchMessage(threadId, message.id, { card: { ...message.card, ...patch, heldAction: { ...message.card.heldAction!, result } } });
    resume(threadId, message.id);
  }

  /** A held fill_login that goes with no card: the fill must then keep to the saved login (FillConsent "saved").
   * An address of the bot's own choosing is no saved login. */
  const waives = (turn: HeldTurn, path: string, body: unknown): boolean =>
    path === FILL_LOGIN && !(body as Body | null)?.email && deps.holds(turn.botId, turn.threadId) && deps.savedLoginFree?.(turn) === true;

  const door = {
    resume,
    waives,
    /** Null lets the call through; else the sentence it is refused with. fill_login passes here: only its route knows
     * whether a yes would release anything, so `fillLogin` calls back with `ask` and the `target` its card names; a yes
     * is for that site and login too. */
    check(turn: HeldTurn, path: string, body: unknown, ask = false, target?: Body): string | null {
      if (!ask && path === FILL_LOGIN) return null;
      const rule = HELD_ROUTES[path];
      if (typeof rule !== "function") return null;
      const call = body && typeof body === "object" && !Array.isArray(body) ? body as Body : {};
      const bot = deps.bot(turn.botId);
      // A rule a person chose for the bot was given beforehand: "allow" sends and publishes even after outside content.
      const published = publishes(path, call);
      const free = Boolean(bot?.outbound && sendsWithoutAsking(bot.outbound, true, false));
      if ((published || SENDS.has(path)) && free) return null;
      // A person's own server may send or only change: which, the class says below.
      const chosen = (published || path === MCP_CALL_ROUTE) && !free ? bot?.outbound : undefined;
      const held = deps.holds(turn.botId, turn.threadId);
      if (!held && !(chosen && !deps.unattended(turn))) return null;
      const why = held ? "approval.held.outsideContent" : "approval.held.outbound";
      const what = rule(call, turn, deps);
      if (!what) return null;
      const cls = what.mcp
        ? mcpCallClass(what.mcp.server, what.mcp.tool, what.mcp.declared, deps.savedToolClass(what.mcp.servers, what.mcp.tool))
        : classOf({ tool: what.tool, server: "agents", args: what.args, threadId: turn.threadId });
      // The rule lets a send through, never a payment after outside content. Named as a tool of a server, so that the first
      // word of an upper-case name is not taken for a connected app's.
      const lets = what.mcp && free && cls === "send-pay" && !(held && movesMoney(`mcp__own__${what.mcp.tool}`));
      if (cls === null || lets) return null;
      const key = [turn.threadId, turn.botId, deps.actorOf(turn.threadId, turn.generation) ?? "", createHash("sha256").update(`${path}\n${stable(call)}${target ? `\n${stable(target)}` : ""}`).digest("hex")].join("\n");
      const until = grants.get(key);
      grants.delete(key);
      if (until !== undefined && Date.now() < until) return null;
      if ([...open.values()].some((one) => one.key === key)) return REFUSAL[why];
      const requestId = randomUUID();
      const title = serverLine(conversationLanguage(turn.threadId), cls === "send-pay" ? "server.outsideContent.send.title" : "server.outsideContent.change.title");
      deps.store.appendMessage(turn.threadId, {
        role: "bot", kind: "options",
        ...(bot && deps.roomOf(turn.threadId) ? { from: { botId: turn.botId, name: bot.name, color: bot.color } } : {}),
        card: {
          // fill_login's arguments are the caller's ids: its card says where the password would go instead.
          title, subtitle: redactSecretsInText(`${what.tool}\n${leftWho(deps, turn, path, call)}${JSON.stringify(path === FILL_LOGIN ? target ?? {} : call, null, 2)}`).slice(0, SHOWN_MAX), options: ["Allow", "Deny"], requestId, tool: what.tool,
          held: HELD_NOTE[why], heldCode: why, heldAction: { tool: what.tool },
        },
      });
      const clock = setTimeout(() => settle(turn.threadId, requestId, "expired", { expired: true, options: [] }), WAIT_MS);
      clock.unref?.();
      open.set(requestId, { key, threadId: turn.threadId, clock });
      deps.posted?.(turn, title);
      return REFUSAL[why];
    },
    /** The person's answer; null when the card is not one of these. */
    resolve(threadId: string, requestId: string, behavior: string): { ok: true; outcome: "allowed-once" | "rejected" | "unavailable" } | null {
      const message = find(threadId, requestId);
      if (!message?.card) return null;
      const pending = open.get(requestId);
      if (!pending || pending.threadId !== threadId) {
        if (!message.card.answered && !message.card.expired) deps.store.patchMessage(threadId, message.id, { card: { ...message.card, answered: "unavailable", dismissed: true } });
        return { ok: true, outcome: "unavailable" };
      }
      const allowed = behavior === "allow";
      if (allowed) grants.set(pending.key, Date.now() + WAIT_MS);
      settle(threadId, requestId, allowed ? "allowed" : "denied", { answered: allowed ? "allow" : "deny" });
      return { ok: true, outcome: allowed ? "allowed-once" : "rejected" };
    },
    /** POST /api/internal/fill-login. A held turn's fill runs first with no yes (or, waived, with the saved login
     * only) and posts the card only when it finds a yes would release something, which a yes already given answers.
     * `alive` throws once the turn has ended. */
    async fillLogin<T extends { needsCard?: true }>(turn: HeldTurn, body: unknown, fill: (consent: FillConsent) => Promise<T>, alive: () => void): Promise<{ waiting: string; outcome?: undefined } | { waiting?: undefined; outcome: T }> {
      let outcome = await fill(!deps.holds(turn.botId, turn.threadId) ? "full" : waives(turn, FILL_LOGIN, body) ? "saved" : "none");
      if (outcome.needsCard) {
        const target = await deps.loginTarget?.(turn, body as Body).catch(() => undefined);
        alive();
        const waiting = door.check(turn, FILL_LOGIN, body, true, target);
        if (waiting) return { waiting };
        outcome = await fill("full");
      }
      return { outcome };
    },
  };
  return door;
}
