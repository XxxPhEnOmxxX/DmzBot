// What a bot's turn may do in server mode (ADR 0012): what whoever asked for it and the bot's owner both may, read again
// on every call. What the bot's own settings allow stays with the fences each route already has; this never widens them.
import type { Permission } from "../../shared/identity/permissions.ts";

export interface TurnAuthorityDeps {
  /** A person's effective permissions as identity.db has them now; null for anyone unknown, inactive or without a profile. */
  permissionsOf(key: string): ReadonlySet<Permission> | null;
  /** The key of the person who owns the bot, or null for a bot nobody owns. */
  ownerOf(botId: string): string | null;
  /** What a bot nobody owns may do: the catalog's permissions of use. */
  useOnly: ReadonlySet<Permission>;
}

/** `actor`: whoever asked for the turn, set by the server as the turn began (server/host/turn-actor.ts). */
export type TurnCapability = { botId: string; actor?: string };
export type TurnRefusal = { ok: false; permission: Permission; reason: "actor-lacks" | "owner-lacks" | "owner-inactive" | "no-actor" };
export type TurnAnswer = { ok: true } | TurnRefusal;

const NOTHING: ReadonlySet<Permission> = new Set();

export function createTurnAuthority(deps: TurnAuthorityDeps) {
  const askerOf = (capability: TurnCapability) => (capability.actor ? deps.permissionsOf(capability.actor) : null) ?? NOTHING;
  /** Null when the bot's owner is no longer active. */
  const ownerOf = (capability: TurnCapability) => {
    const owner = deps.ownerOf(capability.botId);
    return owner === null ? deps.useOnly : deps.permissionsOf(owner);
  };
  return {
    effectivePermissions(capability: TurnCapability): ReadonlySet<Permission> {
      const asker = askerOf(capability);
      if (!asker.size) return NOTHING;
      const owner = ownerOf(capability) ?? NOTHING;
      return new Set([...asker].filter((permission) => owner.has(permission)));
    },
    /** `need`: one permission, any one of several, or "chat" for what chatting already allows, which needs no permission. */
    mayTurn(capability: TurnCapability, need: Permission | readonly Permission[] | "chat"): TurnAnswer {
      if (need === "chat") return { ok: true };
      const wanted = typeof need === "string" ? [need] : need;
      const refuse = (reason: TurnRefusal["reason"], permission = wanted[0] ?? "bots.trust"): TurnRefusal => ({ ok: false, permission, reason });
      if (!capability.actor) return refuse("no-actor");
      const asker = askerOf(capability);
      const held = wanted.filter((permission) => asker.has(permission));
      if (!held.length) return refuse("actor-lacks");
      const owner = ownerOf(capability);
      if (!owner) return refuse("owner-inactive", held[0]);
      return held.some((permission) => owner.has(permission)) ? { ok: true } : refuse("owner-lacks", held[0]);
    },
  };
}

export type TurnAuthority = ReturnType<typeof createTurnAuthority>;
