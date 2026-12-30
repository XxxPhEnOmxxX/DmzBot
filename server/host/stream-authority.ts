import type { Permission } from "../../shared/identity/permissions.ts";

export interface StreamAuthority {
  /** The `admin` scope: the admin form of every frame, and the owner's own window. */
  admin: boolean;
  /** What this person's permissions allow. */
  may: (permission: Permission) => boolean;
}

/** Whether a stream takes a frame as it was made, or the member's form of it. A frame of one area (`permission`) only
 * reaches who holds it, and a bot is whole for who manages bots. */
export function takesWholeFrame(client: StreamAuthority, kind: string, permission: Permission | undefined): boolean {
  return permission !== undefined || (kind === "bot" ? client.may("bots.manage") : client.admin);
}

/** The groups are read by a signed-in person only (GET /api/org, GET /api/studio), so their changes are told to nobody else: a script's
 * stream gets not even the version. */
export function receivesFrame(client: { person?: { token?: true } }, kind: string): boolean {
  return (kind !== "org" && kind !== "studio" && kind !== "studio-mark" && kind !== "demands") || (client.person !== undefined && !client.person.token);
}
