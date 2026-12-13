import type { Permission } from "../../shared/identity/permissions.ts";

export interface StreamAuthority {
  /** The `admin` scope: the admin form of every frame, and the owner's own window. */
  admin: boolean;
  /** What this person's permissions allow (server mode); in local mode the admin scope answers for all. */
  may: (permission: Permission) => boolean;
}

/** Whether a stream takes a frame as it was made, or the member's form of it. A frame of one area (`permission`) only
 * reaches who holds it, and a bot is whole for who manages bots. */
export function takesWholeFrame(client: StreamAuthority, kind: string, permission: Permission | undefined): boolean {
  return permission !== undefined || (kind === "bot" ? client.may("bots.manage") : client.admin);
}
