// The permission a bot's turn needs for the internal route it calls, in server mode (ADR 0012): the route's line
// (server/identity/internal-route-permissions.ts) against what whoever asked for the turn and the bot's owner both hold,
// read again on every call; and what was turned off or left out for the bot itself (bot-limits.ts), whoever asked. index.ts
// asks it inside its /api/internal/ block, after the fences that read the bot's other settings; it only ever refuses more
// than they do.
import { botOwner, type OwnedBot } from "../../shared/bot-owner.ts";
import { EVERYDAY_PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { internalRuleOf, internalUseOf } from "../identity/internal-route-permissions.ts";
import { createTurnAuthority, type TurnRefusal } from "../identity/turn-authority.ts";
import { type BotLimits, botLimitRefusal, missingTool } from "./bot-limits.ts";
import { createBodyNeeds, type BodyNeedsDeps, type BodyTurn } from "./internal-body-needs.ts";
import { NOT_IN_GROUP, routeInGroup, routeInMatter } from "./messenger-group-reach.ts";
import { MATTER_MESSENGER_TOOL_DEFINITION } from "../drivers/agents-messenger-tool.ts";
import { respondsForBot } from "../bot-responsibility.ts";
import { narrowedHere, withWholeAuthority } from "../request-context.ts";
import { enterCallTurn } from "../studio/call-turn.ts";
import { userError } from "../user-errors.ts";

/** What carries the engine's own calls: the tools behind it call their routes here, and each is asked. */
const CARRIES = /^\/api\/internal\/(?:hook|tool-result|tool-timing|mcp-http\/[^/]+)$/;
/** What the demands tool does there: it writes no words. */
const GIVES: ReadonlySet<unknown> = new Set(["list", "read", "assign", "take"]);

export interface InternalTurnGateDeps {
  /** The server's people. */
  people: { permissionsOf(key: string): ReadonlySet<Permission> | null };
  bot(id: string): OwnedBot | null | undefined;
  /** What the rules for a body read (internal-body-needs.ts). */
  body: BodyNeedsDeps;
  /** What the turn's bot is without; null when it cannot be told, and then what asks for a tool is refused. */
  limits(turn: BodyTurn): BotLimits | null;
  /** Whether this person reads the room now. */
  readsRoom?(person: string, groupId: string): boolean;
  /** The address of the web, for what a person may do only there. */
  web?(): string | null;
  /** In this conversation the turn only says who does what its group was asked (demands/group-line.ts). */
  givesOut?(threadId: string): boolean;
  /** Whether this conversation is of a messenger's group, where only what is on a closed list is reached (messenger-group-reach.ts). */
  inGroup?(threadId: string): boolean;
  /** Whether it is the work of a trigger of a group, which may also ask to speak there (spec 2026-12-27-99, section 5). */
  speaks?(threadId: string): boolean;
  /** Keeps what a trigger's line is about to see (messenger-trigger-speech.ts); false: it could not, and the call does not go. */
  lineReach?(turn: BodyTurn & { generation?: string }, method: string, path: string, readBody: () => Promise<unknown>): Promise<boolean>;
  /** Whether it is of someone outside answered only about a matter, where less still is reached. */
  apart?(threadId: string): boolean;
  /** Each call refused for want of a permission (agent-denials.ts). */
  onRefused?(capability: BodyTurn, permission: Permission, reason: TurnRefusal["reason"], route: string): void;
}

/** The body of a 403 for a permission the turn does not have. The app names the permission by its id. */
export function agentPermissionRefusal(permission: Permission) {
  return { ...userError("serverError.agents.permission", { permission }), code: "agent_permission" as const, permission };
}

/** Security: of the messenger route, a turn held to a matter may call only what its tool lists. */
const IN_MATTER: ReadonlySet<unknown> = new Set(MATTER_MESSENGER_TOOL_DEFINITION.inputSchema.properties.action.enum);
const listedInMatter = async (method: string, path: string, readBody: () => Promise<unknown>): Promise<boolean> =>
  method !== "POST" || path !== "/api/internal/messenger" || IN_MATTER.has((await readBody() as { action?: unknown } | null)?.action);

export function createInternalTurnGate({ people, bot, body, limits, readsRoom, web, givesOut, inGroup, speaks, apart, lineReach, onRefused }: InternalTurnGateDeps) {
  const turns = createTurnAuthority({
    permissionsOf: (key) => people.permissionsOf(key),
    ownerOf: (id) => { const found = bot(id); return found ? botOwner(found) : null; },
    useOnly: new Set(EVERYDAY_PERMISSIONS),
    respondsFor: respondsForBot,
  });
  const needsOf = createBodyNeeds(body);
  /** Security: one that cannot be read is held to what a group is. */
  const ofGroup = (threadId: string): boolean => { try { return inGroup?.(threadId) === true; } catch { return true; } };
  const ofMatter = (threadId: string): boolean => { try { return apart?.(threadId) === true; } catch { return true; } };
  const onlyOnWeb = (actor: string | undefined, permission: Permission): boolean =>
    actor !== undefined && narrowedHere(actor) && withWholeAuthority(() => people.permissionsOf(actor))?.has(permission) === true;
  async function speaking(threadId: string, path: string, readBody: () => Promise<unknown>): Promise<boolean> {
    try { return path === "/api/internal/messenger" && speaks?.(threadId) === true && (await readBody() as { action?: unknown } | null)?.action === "speak"; } catch { return false; }
  }
  async function judge(capability: BodyTurn, method: string, path: string, readBody: () => Promise<unknown>) {
    const line = internalRuleOf(method, path);
    const undeclared = { error: `no route: ${method} ${path}`, code: "route_undeclared" as const };
    // The gate (route-gate.ts) has already refused these; said again, so no caller of this passes one by.
    if (!line || line.turn === "off") return undeclared;
    // Security: anyone in the group writes to the model. The answer names no permission, so it says nothing of who asked.
    if (ofMatter(capability.threadId) ? !routeInMatter(method, path) || !await listedInMatter(method, path, readBody) : routeInGroup(method, path) !== "open" && ofGroup(capability.threadId) && !(method === "POST" && await speaking(capability.threadId, path, readBody))) return { error: NOT_IN_GROUP, code: "not_in_group" as const };
    // Security: its group knows only the kind and the state of that, so its words reach no room, bot or memory by a tool.
    if (method !== "GET" && !CARRIES.test(path) && givesOut?.(capability.threadId) && !(path === "/api/internal/demands" && GIVES.has((await readBody() as { action?: unknown } | null)?.action))) {
      return { error: "Not done: this conversation only says who in your group does it. Call demands with action assign, its id and to.", code: "gives_out" as const };
    }
    const use = internalUseOf(method, line);
    if (!use) return undeclared;
    const missing = capability.flowStep && "tools" in use && use.flow ? null : await missingTool(use, "none" in use ? null : limits(capability), readBody);
    if (missing !== null) return botLimitRefusal(missing);
    const refused = ({ permission, reason }: TurnRefusal) => {
      onRefused?.(capability, permission, reason, `${method} ${line.path}`);
      return reason === "actor-lacks" && !body.contact?.(capability.threadId) && onlyOnWeb(capability.actor, permission)
        ? { ...agentPermissionRefusal(permission), ...userError("serverError.agents.permissionOnWeb", { permission, link: web?.() ?? "" }) } : agentPermissionRefusal(permission);
    };
    const least = turns.mayTurn(capability, line.turn);
    if (!least.ok) return refused(least);
    if (!line.body) return null;
    const needs = needsOf(line.path, await readBody(), capability);
    if (!needs) return undeclared;
    for (const need of needs) {
      let answer;
      if (typeof need === "string") answer = turns.mayTurn(capability, need);
      else if ("edits" in need) answer = turns.mayEdit(capability, need.edits);
      else if ("manages" in need) answer = turns.mayManage(capability, need.manages);
      else {
        answer = turns.mayTurn(capability, "bots.manage");
        if (!answer.ok && capability.actor && readsRoom?.(capability.actor, need.room) && turns.mayJoinIn(capability)) continue;
      }
      if (!answer.ok) return refused(answer);
    }
    return null;
  }

  return {
    /** Null to let the call through; else the body of its 403. The line's own permission is asked for first, and the body is
     * read only where the line leaves the rest to it. */
    async refusal(capability: BodyTurn, method: string, path: string, readBody: () => Promise<unknown>) {
      // Before any await: what the route makes is made in this turn's call.
      if (capability.generation !== undefined) enterCallTurn({ threadId: capability.threadId, generation: capability.generation });
      const refusal = await judge(capability, method, path, readBody);
      if (refusal !== null || !lineReach || await lineReach(capability, method, path, readBody)) return refusal;
      return { error: "Not done: DmzBot could not keep what this work saw, so the call was not made. Try again.", code: "line_unmarked" as const };
    },
    /** Whether the turn holds a permission, for a route that leaves out what it may not read. */
    holds: (capability: BodyTurn) => (permission: Permission): boolean => turns.mayTurn(capability, permission).ok,
  };
}
