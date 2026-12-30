// The door a turn nobody watches goes through before it sends, writes, deletes or gives access (ADR 0021): the mandate
// decides, beforehand, and there is never a card. A turn a person asked for is not this door's. The mandate records the
// refusals and tells the responsible; the door only tells of its own (`refused`, host/work-events.ts).
// Security invariant: what cannot be told is refused.
import type { ActionClass } from "../shared/action-class.ts";
import type { ActionAsk, TurnRef } from "../shared/mandate.ts";
import { classOf, type ClassOfCall } from "./action-class.ts";
import { readsDuringHold } from "./browser/dispatch.ts";
import { describesCall, HELD_ROUTES, type HeldActionsDeps, type What } from "./host/held-actions.ts";
import type { MandateHost } from "./host/mandate.ts";
import { COMPUTER_READS } from "./mandate-requests.ts";
import { mcpCallClass } from "./mcp-door.ts";

export type GateCall = Pick<ClassOfCall, "tool" | "server" | "args"> & {
  /** A tool of a person's own MCP server: its name is its own word, so it is classed as one (mcp-door.ts). */
  own?: { servers: readonly string[]; declared: ClassOfCall["declared"] };
};
/** Null: a person asked for this turn, so the mandate has no say. */
export type GateVerdict = null | { ok: true } | { ok: false; text: string };

const UNSURE = "Not done: DmzBot could not check what this automation may do by itself.";
const WAITING = "Not done: this is waiting for the person responsible for the automation. Do not try it again now: you will be told their answer.";
const THEIRS = "Not done: only a card of the person's does this, and nobody is in this turn. Tell them what you need and ask them to write here; then ask for it again.";
const partly = (down: readonly string[]): string => `Not done: nothing in this call ran, since ${down.join(", ")} was not allowed. Leave that out and call again with only the others, each with the same arguments: what was allowed still goes through.`;
const PERSON = "Not done: this needs a person to confirm it, and nobody is watching this run.";

/** The routes with a card of their own, as the tool each one is. */
const OWN_TOOLS: Readonly<Record<string, string>> = {
  "/api/internal/profile-requests": "propose_profile",
  "/api/internal/model-requests": "propose_model",
  "/api/internal/team-setup-requests": "propose_team_setup",
  "/api/internal/team-memory": "propose_team_memory",
  "/api/internal/skills/stage": "skill_manage",
  "/api/internal/bot-deletion-requests": "propose_bot_deletion",
  "/api/internal/agent-links": "agent_link",
  "/api/internal/trigger-requests": "trigger",
};

type Body = Record<string, unknown>;
/** The tool of an MCP frame that runs one; "" when the frame names none. */
const framed = (body: Body): { name: string; input: Body } | null => {
  if (body.method !== "tools/call") return null;
  const params = (body.params ?? {}) as { name?: unknown; arguments?: unknown };
  return { name: typeof params.name === "string" ? params.name : "", input: (params.arguments ?? {}) as Body };
};
/** The routes that are the mandate's "commands, files and browser" key: the tool when the call acts, null when it only
 * looks. The lists of what looks are closed. */
const NATIVE_ROUTES: Readonly<Record<string, (body: Body) => string | null>> = {
  "/api/internal/vm-exec": () => "vm_exec",
  "/api/internal/browser/mcp": (body) => { const call = framed(body); return call && !readsDuringHold(call as Parameters<typeof readsDuringHold>[0]) ? call.name : null; },
  "/api/internal/computer/mcp": (body) => { const call = framed(body); return call && !COMPUTER_READS.has(call.name) ? call.name : null; },
  // Saved steps click and type on the server's side, out of the two routes above.
  "/api/internal/skill-burgers/run": () => "run_saved_steps",
  "/api/internal/skill-burgers/resume": () => "run_saved_steps",
};

/** Whether the door looks at a call of this route. Only then may its body be read first (held-actions.ts describesCall). */
export const describesDoor = (path: string): boolean => describesCall(path) || Object.hasOwn(OWN_TOOLS, path) || Object.hasOwn(NATIVE_ROUTES, path);

const imports = (body: Body): boolean => body.action === "import" || (Array.isArray(body.skills) && body.skills.some((one) => (one as Body | null)?.action === "import"));
/** In a turn the server woke a bot for, an agent link too: its route has no other way (agent-links/tool.ts). */
const cardOfTheirs = (tool: string, body: Body): boolean => cardOnly(tool, body) || tool === "agent_link";
/** Calls that only ever go on with a person's card (direct-apply.ts, the bot deletion card). */
const cardOnly = (tool: string, body: Body): boolean => tool === "propose_bot_deletion" || (tool === "skill_manage" && imports(body));

export function createMandateGate(deps: {
  mandates: Pick<MandateHost, "unattended" | "ask" | "turnedDown"> & Partial<Pick<MandateHost, "givesAccess">>;
  generationOf(threadId: string): string | undefined;
  /** Told of a refusal of the door's own: what the mandate would allow and the door does not, or could not check. */
  refused?(turn: TurnRef, tool: string, cls: ActionClass | undefined, reason: "needs-person" | "unchecked"): void;
} & Pick<HeldActionsDeps, "roomOf" | "triggerKind"> & Partial<Pick<HeldActionsDeps, "savedToolClass" | "operatingBot" | "messengerTurn">>) {
  /** The turn running in a conversation now, for a door that was not handed one. */
  const turnOf = (botId: string, threadId: string): TurnRef => ({ botId, threadId, generation: deps.generationOf(threadId) ?? "" });

  /** Telling never changes the verdict. */
  const tell = (turn: TurnRef, tool: string, cls: ActionClass | undefined, reason: "needs-person" | "unchecked"): void => {
    try { deps.refused?.(turn, tool, cls, reason); } catch (error) { console.error("mandate gate: could not tell of a refusal", error); }
  };

  function calls({ botId, threadId, generation }: TurnRef, asked: readonly GateCall[], again = false): GateVerdict {
    const turn = { botId, threadId, generation };
    try {
      const unattended = deps.mandates.unattended(turn);
      if (!unattended) return null;
      const acts: ActionAsk[] = [];
      for (const { tool, server, args, own } of asked) {
        const override = unattended.override(tool, server);
        const cls: ActionClass | null = own
          ? mcpCallClass(server!, tool, own.declared, override ?? deps.savedToolClass?.(own.servers, tool))
          : classOf({ tool, server, args, threadId, override });
        if (cls === null) continue;
        acts.push({ ...turn, cls, tool, args, ...(server ? { server } : {}), ...(again ? { again } : {}) });
      }
      // One call that does several things waits as one, and its yes is for all of them.
      const { woken } = unattended, first = woken && acts.find((one) => woken.opensCard(one));
      if (!first && acts.length > 1) {
        const down = acts.flatMap((act) => { const target = deps.mandates.turnedDown(act); return target === null ? [] : [target ? `${act.tool} (${target})` : act.tool]; });
        // Asked now, what was allowed would be spent by a call that does not go.
        if (down.length && down.length < acts.length) return { ok: false, text: partly(down) };
      }
      // Every one is asked before any answer counts: a yes to one would be spent while another has still to be asked.
      let refusal: string | null = null, waits = false;
      for (const act of first ? [asked.length === 1 ? first : { ...first, args: asked.map(({ tool, args }) => ({ tool, args })), opensCard: true as const }] : acts) {
        const answer = deps.mandates.ask(act);
        if (answer.kind === "not-unattended") return null;
        if (answer.kind === "refuse") refusal ??= answer.message;
        else if (answer.kind === "wait") waits = true;
      }
      if (refusal !== null || waits) return { ok: false, text: refusal ?? WAITING };
      return { ok: true };
    } catch {
      if (asked[0]) tell(turn, asked[0].tool, undefined, "unchecked");
      return { ok: false, text: UNSURE };
    }
  }

  /** A click, a key or a command that reaches the server: the mandate's native key decides. */
  function native(turn: TurnRef, path: string, body: Body): string | null {
    let tool: string | null = null;
    try {
      tool = NATIVE_ROUTES[path]!(body);
      if (tool === null || !deps.mandates.unattended(turn)) return null;
      // A frame's id changes with every call: what was called is its name and arguments.
      const answer = deps.mandates.ask({ botId: turn.botId, threadId: turn.threadId, generation: turn.generation, cls: "native", tool, args: framed(body)?.input ?? body });
      if (answer.kind === "allow" || answer.kind === "not-unattended") return null;
      return answer.kind === "refuse" ? answer.message : WAITING;
    } catch {
      tell(turn, tool ?? path.replace("/api/internal/", ""), undefined, "unchecked");
      return UNSURE;
    }
  }

  return {
    calls,
    turnOf,
    /** Who answers for the automation of the turn running now and whether it may give access; null when a person asked. */
    automation(botId: string, threadId: string, tool: string): { responsible: string | null; givesAccess: boolean } | null {
      try {
        const turn = turnOf(botId, threadId), found = deps.mandates.unattended(turn);
        return found === null ? null : { responsible: found.responsible ?? null, givesAccess: deps.mandates.givesAccess?.(turn, tool) === true };
      } catch {
        return { responsible: null, givesAccess: false };
      }
    },
    /** Whether the turn running now is the mandate's: there is no person to confirm a change the mandate allowed. */
    unattended(botId: string, threadId: string): boolean {
      try {
        return deps.generationOf(threadId) !== undefined && deps.mandates.unattended(turnOf(botId, threadId)) !== null;
      } catch {
        return false;
      }
    },
    /** An internal route about to run: null lets it go on, else the sentence it is refused with. */
    route(turn: TurnRef, path: string, body: unknown): string | null {
      const rule = HELD_ROUTES[path], own = OWN_TOOLS[path];
      const call = body && typeof body === "object" && !Array.isArray(body) ? body as Body : {};
      if (Object.hasOwn(NATIVE_ROUTES, path)) return native(turn, path, call);
      // Security: this route alone knows the pages a mandate names, and refuses every other public page with nobody
      // there (routes/published-pages.ts).
      if (path === "/api/internal/pages/publish" && call.visibility === "public") return null;
      let what: What | null = null;
      try {
        if (typeof rule === "function") what = rule(call, turn, { ...deps, ownLook: () => false }); // a turn with nobody has no look of its own
        // A routine change is described here: the held rule above passes it to its own card.
        if (!what && own) what = { tool: own === "trigger" && call.action === "delete" ? "delete_trigger" : own, args: call };
      } catch {
        tell(turn, own ?? path.replace("/api/internal/", ""), undefined, "unchecked");
        return UNSURE;
      }
      if (!what) return null;
      try {
        const woken = cardOfTheirs(what.tool, call) && classOf({ tool: what.tool, server: "agents", args: what.args, threadId: turn.threadId }) !== null ? deps.mandates.unattended(turn)?.woken : undefined;
        if (woken) { woken.needsPerson(); return THEIRS; }
      } catch {
        return UNSURE;
      }
      const verdict = calls(turn, [what.mcp
        ? { tool: what.mcp.tool, server: what.mcp.server, args: what.args, own: what.mcp }
        : { tool: what.tool, server: "agents", args: what.args }]);
      if (!verdict) return null;
      if (!verdict.ok) return verdict.text;
      if (!cardOnly(what.tool, call)) return null;
      // The mandate would allow these: the refusal is this door's own, so it is this door that tells of it.
      tell(turn, what.tool, classOf({ tool: what.tool, server: "agents", args: what.args, threadId: turn.threadId }) ?? undefined, "needs-person");
      return PERSON;
    },
  };
}

export type MandateGate = ReturnType<typeof createMandateGate>;
