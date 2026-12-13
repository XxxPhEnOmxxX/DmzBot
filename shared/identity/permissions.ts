// The catalog of permissions a profile can hold in server mode (ADR 0010). The company combines these; it cannot add one.
// Names and one-line explanations are in the language catalogs, under `permission.<id>.name` and `.help`.
import { z } from "zod";

/** A profile holding any of these asks for an e-mailed code at sign-in. */
export const ADMINISTRATIVE_PERMISSIONS = [
  "people.manage",
  "profiles.manage",
  "security.manage",
  "audit.view",
  "agents.network",
  "providers.manage",
  "connectors.manage",
  "usage.manage",
  "server.manage",
  "bots.manage",
  "bots.trust",
] as const;

export const EVERYDAY_PERMISSIONS = [
  "bots.create",
  "content.share",
  "rooms.create",
  "routines.create",
  "connections.own",
  "tokens.create",
  "webhooks.create",
  "publish.create",
] as const;

export const PERMISSIONS = [...ADMINISTRATIVE_PERMISSIONS, ...EVERYDAY_PERMISSIONS] as const;
export type Permission = (typeof PERMISSIONS)[number];
export const permissionSchema = z.enum(PERMISSIONS);

export type PermissionGroupId = "people" | "server" | "bots" | "everyday";
export const PERMISSION_GROUPS: readonly { id: PermissionGroupId; permissions: readonly Permission[] }[] = [
  { id: "people", permissions: ["people.manage", "profiles.manage", "security.manage", "audit.view"] },
  { id: "server", permissions: ["agents.network", "providers.manage", "connectors.manage", "usage.manage", "server.manage"] },
  { id: "bots", permissions: ["bots.manage", "bots.trust"] },
  { id: "everyday", permissions: EVERYDAY_PERMISSIONS },
];

export type IdentityScope = "admin" | "client";
/** Server mode still fills `scopes` for the code not yet converted to `may()`: `admin` only for who holds every
 * administrative permission, so an unconverted check can deny too much but never admit too much (ADR 0010). */
export const scopesForPermissions = (held: ReadonlySet<Permission>): IdentityScope[] =>
  holdsAll(held, ADMINISTRATIVE_PERMISSIONS) ? ["admin", "client"] : ["client"];

/** What a script token may carry: the everyday permissions, never the one that makes tokens. */
export const TOKEN_PERMISSIONS: readonly Permission[] = EVERYDAY_PERMISSIONS.filter((p) => p !== "tokens.create");

const ADMINISTRATIVE: ReadonlySet<Permission> = new Set(ADMINISTRATIVE_PERMISSIONS);
export const isAdministrative = (permission: Permission): boolean => ADMINISTRATIVE.has(permission);

export function holdsAll(held: ReadonlySet<Permission>, needed: Iterable<Permission>): boolean {
  for (const permission of needed) if (!held.has(permission)) return false;
  return true;
}

/** Waits for 2026-12-13-04 (data per person): without `bots.manage` these four cannot be honored yet, so they do not count.
 * The only place of that rule; the gate and the app both use it, and that change deletes it. */
const WAITING_FOR_PER_PERSON_DATA: readonly Permission[] = ["bots.create", "content.share", "connections.own", "webhooks.create"];
export function effectivePermissions(held: ReadonlySet<Permission>): ReadonlySet<Permission> {
  if (held.has("bots.manage")) return held;
  const effective = new Set(held);
  for (const permission of WAITING_FOR_PER_PERSON_DATA) effective.delete(permission);
  return effective;
}
