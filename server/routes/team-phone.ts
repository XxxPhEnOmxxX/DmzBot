// What is left of "Open on your phone" on a Team Cloud: the member a team session was opened for, which the routes that
// still read a member use, and the pairing path the remote-access limit names (cloud-team-policy.ts).
import type { TeamMember } from "../cloud-team.ts";
import type { SessionRecord } from "../sessions.ts";

export const TEAM_PHONE_PAIRING_PATH = "/api/team/phone-pairing";

/** The member a team session was opened for, and when the Admin last vouched for them; null for any other session. */
export function sessionMember(session: Pick<SessionRecord, "membershipAuthority" | "email" | "teamRole" | "createdAt" | "memberCheckedAt">): { member: TeamMember; checkedAt: number } | null {
  if (session.membershipAuthority !== "team" || !session.email || !session.teamRole) return null;
  return { member: { email: session.email, role: session.teamRole }, checkedAt: session.memberCheckedAt ?? session.createdAt };
}
