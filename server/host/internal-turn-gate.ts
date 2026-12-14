// The permission a bot's turn needs for the internal route it calls, in server mode (ADR 0012): the route's line
// (server/identity/internal-route-permissions.ts) against what whoever asked for the turn and the bot's owner both hold,
// read again on every call. index.ts asks it inside its /api/internal/ block, after the fences that read the bot's own
// settings; it only ever refuses more than they do.
import { botOwner, type OwnedBot } from "../../shared/bot-owner.ts";
import { EVERYDAY_PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { internalRuleOf } from "../identity/internal-route-permissions.ts";
import { createTurnAuthority, type TurnCapability } from "../identity/turn-authority.ts";
import { userError } from "../user-errors.ts";

export interface InternalTurnGateDeps {
  /** Server mode's people; null in local mode, where no turn is judged. */
  people: { permissionsOf(key: string): ReadonlySet<Permission> | null } | null;
  bot(id: string): OwnedBot | null | undefined;
}

/** The body of a 403 for a permission the turn does not have. The app names the permission by its id. */
export function agentPermissionRefusal(permission: Permission) {
  return { ...userError("serverError.agents.permission", { permission }), code: "agent_permission" as const, permission };
}

export function createInternalTurnGate({ people, bot }: InternalTurnGateDeps) {
  const turns = people && createTurnAuthority({
    permissionsOf: (key) => people.permissionsOf(key),
    ownerOf: (id) => { const found = bot(id); return found ? botOwner(found) : null; },
    useOnly: new Set(EVERYDAY_PERMISSIONS),
  });
  return {
    /** Null to let the call through; else the body of its 403. */
    refusal(capability: TurnCapability, method: string, path: string) {
      if (!turns) return null;
      const line = internalRuleOf(method, path);
      // The gate (route-gate.ts) has already refused these; said again, so no caller of this passes one by.
      if (!line || line.turn === "off") return { error: `no route: ${method} ${path}`, code: "route_undeclared" as const };
      for (const need of [line.turn, ...(line.also ?? [])]) {
        const answer = turns.mayTurn(capability, need);
        if (!answer.ok) return agentPermissionRefusal(answer.permission);
      }
      return null;
    },
  };
}
