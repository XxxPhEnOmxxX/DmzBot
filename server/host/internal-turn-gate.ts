// The permission a bot's turn needs for the internal route it calls, in server mode (ADR 0012): the route's line
// (server/identity/internal-route-permissions.ts) against what whoever asked for the turn and the bot's owner both hold,
// read again on every call. index.ts asks it inside its /api/internal/ block, after the fences that read the bot's own
// settings; it only ever refuses more than they do.
import { botOwner, type OwnedBot } from "../../shared/bot-owner.ts";
import { EVERYDAY_PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { internalRuleOf } from "../identity/internal-route-permissions.ts";
import { createTurnAuthority, type TurnRefusal } from "../identity/turn-authority.ts";
import { createBodyNeeds, type BodyNeedsDeps, type BodyTurn } from "./internal-body-needs.ts";
import { respondsForBot } from "../bot-responsibility.ts";
import { narrowedHere, withWholeAuthority } from "../request-context.ts";
import { userError } from "../user-errors.ts";

export interface InternalTurnGateDeps {
  /** The server's people. */
  people: { permissionsOf(key: string): ReadonlySet<Permission> | null };
  bot(id: string): OwnedBot | null | undefined;
  /** What the rules for a body read (internal-body-needs.ts). */
  body: BodyNeedsDeps;
  /** Whether this person reads the room now. */
  readsRoom?(person: string, groupId: string): boolean;
  /** The address of the web, for what a person may do only there. */
  web?(): string | null;
  /** Each call refused for want of a permission (agent-denials.ts). */
  onRefused?(capability: BodyTurn, permission: Permission, reason: TurnRefusal["reason"], route: string): void;
}

/** The body of a 403 for a permission the turn does not have. The app names the permission by its id. */
export function agentPermissionRefusal(permission: Permission) {
  return { ...userError("serverError.agents.permission", { permission }), code: "agent_permission" as const, permission };
}

export function createInternalTurnGate({ people, bot, body, readsRoom, web, onRefused }: InternalTurnGateDeps) {
  const turns = createTurnAuthority({
    permissionsOf: (key) => people.permissionsOf(key),
    ownerOf: (id) => { const found = bot(id); return found ? botOwner(found) : null; },
    useOnly: new Set(EVERYDAY_PERMISSIONS),
    respondsFor: respondsForBot,
  });
  const needsOf = createBodyNeeds(body);
  const onlyOnWeb = (actor: string | undefined, permission: Permission): boolean =>
    actor !== undefined && narrowedHere(actor) && withWholeAuthority(() => people.permissionsOf(actor))?.has(permission) === true;
  return {
    /** Null to let the call through; else the body of its 403. The line's own permission is asked for first, and the body is
     * read only where the line leaves the rest to it. */
    async refusal(capability: BodyTurn, method: string, path: string, readBody: () => Promise<unknown>) {
      const line = internalRuleOf(method, path);
      const undeclared = { error: `no route: ${method} ${path}`, code: "route_undeclared" as const };
      // The gate (route-gate.ts) has already refused these; said again, so no caller of this passes one by.
      if (!line || line.turn === "off") return undeclared;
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
    },
    /** Whether the turn holds a permission, for a route that leaves out what it may not read. */
    holds: (capability: BodyTurn) => (permission: Permission): boolean => turns.mayTurn(capability, permission).ok,
  };
}
