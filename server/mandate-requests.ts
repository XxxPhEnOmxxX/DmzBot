// What the engine asks during a turn nobody watches (ADR 0021): the server answers every request, and none becomes a
// card. DmzBot's own tools are left to their routes and the connected-apps relay, which have their own doors.
// Security invariant: what is not recognised is native and goes to the mandate; nothing is allowed for want of a rule.
import { OWN_APPS_SERVER } from "../shared/own-apps.ts";
import type { ApprovalMode } from "../shared/approval-mode.ts";
import { autoVerdict } from "./auto-approve.ts";
import type { ToolClass } from "../shared/action-class.ts";
import type { ProviderAdapter, RuntimeEvent } from "./contracts.ts";
import type { ActionAsk, SettledAnswer, TurnRef, UnattendedTurn } from "../shared/mandate.ts";
import type { MandateHost } from "./host/mandate.ts";
import { mcpCallClass } from "./mcp-door.ts";
import { providerRequestTool } from "./provider-tool-allow.ts";
import { denyAtSafetyFloor, heldAtSafetyFloor } from "./safety-floor-gate.ts";
import { conversationLanguage, serverLine } from "./server-lines.ts";

type RequestOpened = Extract<RuntimeEvent, { type: "request.opened" }>;
type Adapter = Pick<ProviderAdapter, "respondToRequest" | "interruptTurn">;
type Say = (message: { role: "bot"; kind: "activity"; tool: { name: string; ok: boolean } }) => unknown;
type Bot = { id: string; name: string; modelSelection: { instanceId: string } };

const UNSURE = "Not done: DmzBot could not check what this automation may do by itself.";
/** An outside contact gets words, never a card. */
const IN_WORDS = "Nobody sees a question card here. Ask in the text of your answer: it is sent to them, and what they reply comes back to you.";
const LEVEL = "Not done: at this bot's approval level this needs a person's yes, and nobody is watching this run.";

/** DmzBot's bridges whose calls the server sees again, at their route or relay. */
const ROUTED: ReadonlySet<string> = new Set(["agents", "browser", "data", "email", "composio", OWN_APPS_SERVER]);
/** The computer can be mounted straight into the engine, so its calls are decided here: these two only look. */
export const COMPUTER_READS: ReadonlySet<string> = new Set(["screenshot", "get_screen_size"]);

/** Pi names the person's own server only in its question's title, `Allow <server>:<tool>?` (pi-mcp-extension.ts).
 * Security: read for Pi alone, whose other question is a native tool's and starts with that tool's name. */
function piServerAsk(event: RequestOpened, ownServers: Record<string, unknown>): { server: string; tool: string } | null {
  const asked = event.provider === "pi" ? /^Allow ([^:]+):(.+)\?$/s.exec(event.tool) : null;
  return asked && Object.hasOwn(ownServers, asked[1]!) ? { server: asked[1]!, tool: asked[2]! } : null;
}

export interface MandateRequestsDeps {
  mandates: Pick<MandateHost, "unattended" | "ask" | "nativeFree">;
  generationOf(threadId: string): string | undefined;
  /** Nobody sees the cards of this conversation: an outside contact's. */
  unseen?(threadId: string): boolean;
  /** The bot's own level here, whatever this turn runs its engine at. */
  level(botId: string, threadId: string): ApprovalMode;
  ownServers(botId: string): Record<string, unknown>;
  /** The class a person saved for a tool of their own MCP server. */
  savedToolClass(servers: readonly string[], tool: string): ToolClass | undefined;
  adapter(instanceId: string): Adapter | undefined;
  stale(event: RequestOpened): boolean;
  release(threadId: string): void;
  /** A request the bot's own level refused, or one that could not be checked: the mandate's own refusals tell this themselves. */
  notRun(threadId: string, tool: string, command: string): void;
  /** The responsible's answer to a wait, and word that the bot heard it (host/mandate.ts, host/mandate-wait.ts). */
  settled(pendingId: string): Promise<SettledAnswer>;
  told(pendingId: string): void;
  claim(pendingId: string): () => void;
  decide(row: { threadId: string; requestId?: string; botId: string; botName: string; tool: string; summary: string; decision: "auto-approved" | "auto-denied"; source: "routine"; unattended: true }): void;
}

export function createMandateRequests(deps: MandateRequestsDeps) {
  /** Requests parked on a wait; one the engine gave up meanwhile (its own approval deadline) leaves the map. */
  const parked = new Map<string, object>();
  const parkedKey = (event: { threadId: string; requestId?: string }) => `${event.threadId}\0${event.requestId}`;

  /** What the engine runs this turn with: "ask" where the server has to see each request, so it can refuse it. */
  function engineTurn(botId: string, threadId: string, level: ApprovalMode): { approvalMode: ApprovalMode; nativeAsks?: true; watched?: true } {
    try {
      const free = deps.mandates.nativeFree({ botId, threadId, generation: deps.generationOf(threadId) ?? "" });
      if (free === false) return { approvalMode: "ask", nativeAsks: true };
      if (free === null) return { approvalMode: level, watched: true };
      // An own MCP server has no route of the server's to stop it at: only the engine's question does.
      return { approvalMode: Object.keys(deps.ownServers(botId)).length === 0 ? level : "ask" };
    } catch {
      return { approvalMode: "ask", nativeAsks: true };
    }
  }

  /** What a request is, as the mandate asks about it; null when a route or a look answers for it. */
  function described(event: RequestOpened, asker: Bot, turn: TurnRef, override: UnattendedTurn["override"]): ActionAsk | null {
    const servers = deps.ownServers(asker.id);
    const piOwn = piServerAsk(event, servers);
    const named = piOwn ?? providerRequestTool(event.tool, event.summary, servers);
    if (!piOwn && named && ROUTED.has(named.server)) return null;
    const computer = !piOwn && named?.server === "computer";
    if (computer && COMPUTER_READS.has(named.tool)) return null;
    const own = named && !computer;
    const cls = own ? mcpCallClass(named.server, named.tool, undefined, override(named.tool, named.server) ?? deps.savedToolClass([named.server], named.tool)) : "native";
    // The call as the engine describes it, with the whole command line where that is shortened, tells one from another.
    return cls === null ? null : { ...turn, cls, tool: named?.tool ?? event.tool, args: { command: event.summary, ...(event.commandLine === undefined ? {} : { line: event.commandLine }) }, ...(named ? { server: named.server } : {}) };
  }

  /** Null lets the request through; else what the engine is told, or the wait it is parked on. */
  function refusal(event: RequestOpened, asker: Bot): string | null | { pendingId: string; action: ActionAsk } {
    const turn = { botId: asker.id, threadId: event.threadId, generation: deps.generationOf(event.threadId) ?? "" };
    const action = described(event, asker, turn, deps.mandates.unattended(turn)!.override);
    if (!action) return null;
    const answer = deps.mandates.ask(action);
    if (answer.kind === "refuse") return answer.message;
    if (answer.kind === "wait") return { pendingId: answer.pendingId, action };
    if (action.cls !== "native") return null;
    // "Free" is the bot's level: what it would approve without a card goes on.
    const verdict = autoVerdict(deps.level(asker.id, event.threadId), event.tool, { requiresExplicitApproval: event.requiresExplicitApproval, summary: event.summary });
    return heldAtSafetyFloor(event, verdict).approve ? null : LEVEL;
  }

  return {
    engineTurn,
    /** The engine closed a request: one still parked here can no longer take the answer. */
    resolved(event: { threadId: string; requestId?: string }): void {
      parked.delete(parkedKey(event));
    },
    /** True when the turn is nobody's to watch, and the request was answered here. */
    answers(event: RequestOpened, asker: Bot, say: Say): boolean {
      // A question keeps its own card: its answer is words for the bot, and whatever it does next meets the doors.
      if (event.requestType === "question" || event.questions?.length) {
        if (!deps.unseen?.(event.threadId)) return false;
        void tell(event, asker, { behavior: "answer", message: IN_WORDS }).finally(() => { if (!deps.stale(event)) deps.release(event.threadId); });
        return true;
      }
      let message: string | null | { pendingId: string; action: ActionAsk };
      try {
        const turn = { botId: asker.id, threadId: event.threadId, generation: deps.generationOf(event.threadId) ?? "" };
        const unattended = deps.mandates.unattended(turn);
        // For a person's demand the bot's level and what they saved come first (inPlaceOfCard). Security: with nobody
        // behind it, or somebody who may no longer, neither of the two frees anything.
        if (!unattended || (unattended.woken && deps.mandates.nativeFree(turn) === null)) return false;
        message = refusal(event, asker);
      } catch {
        message = UNSURE;
      }
      if (message && typeof message !== "string") {
        const { pendingId, action } = message, release = deps.claim(pendingId), key = parkedKey(event), wait = {};
        parked.set(key, wait);
        void deps.settled(pendingId).then(async () => {
          const givenUp = parked.get(key) !== wait;
          if (!givenUp) parked.delete(key);
          // A turn gone meanwhile, or an engine that stopped waiting, hears it in the run's next turn: the yes is not
          // spent here, so it still goes through once there.
          if (givenUp || deps.stale(event)) return;
          const after = deps.mandates.ask({ ...action, pendingId });
          if (await respond(event, asker, say, after.kind === "refuse" ? after.message : null)) deps.told(pendingId);
        }).catch((error: unknown) => console.error("[mandate] Could not answer a waiting request.", error)).finally(release);
        return true;
      }
      reply(event, asker, say, message);
      return true;
    },
    /** Asked where a permission card is about to open: true when the server woke the bot, and the request was answered here. */
    inPlaceOfCard(event: RequestOpened, asker: Bot, say: Say): boolean {
      if (event.requestType === "question" || event.questions?.length) return false;
      let message: string | null = UNSURE;
      try {
        const turn = { botId: asker.id, threadId: event.threadId, generation: deps.generationOf(event.threadId) ?? "" };
        const unattended = deps.mandates.unattended(turn);
        if (!unattended?.woken) return false;
        const action = described(event, asker, turn, unattended.override);
        const answer = action && deps.mandates.ask({ ...action, opensCard: true });
        message = answer === null || answer.kind === "allow" ? null : answer.kind === "refuse" ? answer.message : UNSURE;
      } catch { /* what cannot be told is refused */ }
      reply(event, asker, say, message);
      return true;
    },
  };

  function adapterOf(event: RequestOpened, asker: Bot): Adapter | undefined { return deps.adapter(event.providerInstanceId ?? asker.modelSelection.instanceId); }

  /** False when the engine did not take it: its turn is stopped, or it would wait for ever. */
  async function tell(event: RequestOpened, asker: Bot, decision: Parameters<Adapter["respondToRequest"]>[2]): Promise<boolean> {
    const adapter = adapterOf(event, asker);
    try {
      if (event.requestId === undefined || !adapter) throw new Error("no request to answer");
      if (await adapter.respondToRequest(event.threadId, event.requestId, decision) === "unavailable") throw new Error("nobody took the answer");
      return true;
    } catch {
      if (event.turnId && !deps.stale(event)) await adapter?.interruptTurn(event.threadId, event.turnId).catch(() => {});
      return false;
    }
  }

  /** Tells the engine, and records it. */
  function reply(event: RequestOpened, asker: Bot, say: Say, message: string | null): void {
    void respond(event, asker, say, message).catch(() => console.error("[mandate] Could not answer a request."));
  }

  /** False when the engine did not take the answer. */
  async function respond(event: RequestOpened, asker: Bot, say: Say, message: string | null): Promise<boolean> {
    if (message === LEVEL || message === UNSURE) deps.notRun(event.threadId, event.tool, event.summary);
    if (message) say({ role: "bot", kind: "activity", tool: { name: serverLine(conversationLanguage(event.threadId), "server.automations.mandate.refusedRow", { what: event.summary.slice(0, 120) }), ok: false } });
    deps.decide({ threadId: event.threadId, requestId: event.requestId, botId: asker.id, botName: asker.name, tool: event.tool, summary: event.summary, decision: message ? "auto-denied" : "auto-approved", source: "routine", unattended: true });
    const decision = message ? { behavior: "deny" as const, message } : { behavior: "allow" as const };
    const adapter = adapterOf(event, asker);
    // A never-list command is denied in place of any allow.
    if (!message && event.requestId && denyAtSafetyFloor({ event, requestId: event.requestId, bot: asker, adapter, isCurrent: () => !deps.stale(event), say, release: () => deps.release(event.threadId) })) return true;
    const taken = await tell(event, asker, decision);
    if (!deps.stale(event)) deps.release(event.threadId);
    return taken;
  }
}
