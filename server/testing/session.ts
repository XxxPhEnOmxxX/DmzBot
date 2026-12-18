import { EVERYDAY_PERMISSIONS, PERMISSIONS, scopesForPermissions, type Permission } from "../../shared/identity/permissions.ts";
import type { ProfileKind } from "../identity/profiles.ts";
import type { RequestAuth } from "../request-auth.ts";

/** A signed-in person for a unit test of code that takes a `RequestAuth`: the stand-in for the `{ kind: "loopback",
 * scopes: ["admin", "client"] }` those tests built by hand. It carries the principal the server mode builds, so `may()`
 * answers by the permissions asked for and nothing else. Integration tests sign in through the fixture, not through this. */
export interface TestSessionOptions {
  /** The person's address, which is also their id here, as the server-mode fixture keys them. */
  email?: string;
  /** What the person's profile gives them. `"all"` is the owner's; the default is a member's everyday ones. */
  permissions?: "all" | "everyday" | Iterable<Permission>;
  profileKind?: ProfileKind;
  via?: "bearer" | "cookie" | "ticket";
  credential?: "browser" | "token" | "operator";
}

const held = (permissions: TestSessionOptions["permissions"]): ReadonlySet<Permission> =>
  new Set(permissions === "all" ? PERMISSIONS : permissions === undefined || permissions === "everyday" ? EVERYDAY_PERMISSIONS : permissions);

export function testSession(options: TestSessionOptions = {}): RequestAuth {
  const email = options.email ?? "owner@acme.test";
  const permissions = held(options.permissions);
  const kind = options.profileKind ?? (options.permissions === "all" ? "owner" : "member");
  return {
    kind: "session", via: options.via ?? "cookie", scopes: scopesForPermissions(permissions),
    session: { id: email, userId: email, identityPerson: true, email } as unknown as Extract<RequestAuth, { kind: "session" }>["session"],
    principal: { personId: email, profile: { id: kind, kind }, permissions, credential: options.credential ?? "browser" },
  };
}

/** The owner: every permission. What a test of an administrative route signs in as. */
export const ownerTestSession = (email?: string): RequestAuth => testSession({ ...(email ? { email } : {}), permissions: "all" });

/** A member with the given permissions on top of nothing, to prove one permission opens one route. */
export const holding = (...permissions: Permission[]): RequestAuth => testSession({ permissions });
