/** The groups of people and bots (ADR 0014), as the screen and a bot's card read them. */
export type OrgRole = "member" | "responsible";
export type OrgLevel = "view" | "chat";

export interface OrgPerson {
  id: string;
  name: string;
  role: OrgRole;
  active: boolean;
}

export interface OrgUnitView {
  id: string;
  parentId: string | null;
  name: string;
  label: string;
  defaultLevel: OrgLevel;
  /** Whether the reader may change its people. */
  manages: boolean;
  /** Only for a group the reader is in or manages. */
  people?: OrgPerson[];
}

export interface OrgView {
  version: number;
  /** Whether the reader may create, move and archive groups and name responsibles (`org.manage`). */
  structure: boolean;
  units: OrgUnitView[];
  /** The people who can be put in a group; only for who manages one. */
  candidates?: Array<{ id: string; name: string; email: string }>;
}
