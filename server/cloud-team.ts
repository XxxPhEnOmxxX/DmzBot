// What is left of a Team Cloud's member: the role words a team session carries (`owner`, `admin`, `member`; the app shows
// Super admin, Admin and User), the team that the modules kept for server mode still name, and how long a team session
// lasts (sessions.ts).

export type TeamRole = "owner" | "admin" | "member";

export interface CloudTeam {
  id: string;
  name: string;
}

export interface TeamMember {
  email: string;
  role: TeamRole;
}

/** Membership is live on the Admin only, and the Admin checks it at each pairing. So a team session ends within the hour
 * of its pairing however much it is used, and the app pairs again: a removed member's next pairing is refused by the Admin. */
export const TEAM_SESSION_MAX_MS = 60 * 60_000;

export function teamSessionExpiresAt(createdAt: number, proposed: number): number {
  return Math.min(proposed, createdAt + TEAM_SESSION_MAX_MS);
}
