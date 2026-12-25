/** A named, workspace-owned Boat. Assignment grants one team's Auto bots
 * access to the same desktop, files and desktop browser sessions. */
export interface TeamComputer {
  id: string;
  name: string;
  section: string | null;
  /** The group it is assigned to, in place of a department, with the group's name. */
  unit?: string;
  unitName?: string;
  state: string;
  held: boolean;
  problem?: string;
}

export interface TeamComputersPayload {
  computers: TeamComputer[];
  configured: boolean;
  problem?: string;
}
