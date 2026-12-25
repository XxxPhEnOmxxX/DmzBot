import { teamPeoplePage } from "@/lib/app-links";
import { useStoreSelector } from "@/state/store-select";
import { useCloudTeamPeople } from "@/state/team-people";

/** Where "Invite people" goes: the team's People page on the website, opened on its invite box, for the team's Owner
 * and Admins; null for its members and off a team. */
export function useTeamInviteLink(): string | null {
  const team = useStoreSelector((s) => s.config?.team);
  const admin = useCloudTeamPeople()?.admin === true;
  return admin ? teamPeoplePage(team, "invite") : null;
}
