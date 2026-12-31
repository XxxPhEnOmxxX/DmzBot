/** The groups of people and bots (ADR 0014), as the screen and a bot's card read them. */
export type OrgRole = "member" | "responsible";
export type OrgLevel = "view" | "chat";
/** What bots of different groups may do (server/unit-wall.ts). */
export type OrgReach = "open" | "coordinators" | "closed";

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
  /** Still being put together: its bots take no work until it is activated. Only to who manages it. */
  assembling?: true;
  /** Only for a group the reader is in or manages. */
  people?: OrgPerson[];
  /** The bot that coordinates it, for who manages the group or the structure. */
  coordinatorId?: string;
  /** This person may open the group\'s room. */
  room?: true;
  /** Whom its blocked work goes to and how it gives out demands, for who manages it (2026-12-27-81). */
  work?: GroupWorkView;
}

/** How a group gives out a demand with no owner: the least loaded, whoever waited longest, or the bots of its kind. */
export type GroupWorkPick = "load" | "order" | "type";
export interface GroupWorkType { type: string; bots: string[] }
export interface GroupWorkView {
  /** The group's own resource bot; null uses the one of the group above. */
  bot: string | null;
  /** The id of whom it turns to; null is who answers for the group. */
  person: string | null;
  pick: GroupWorkPick;
  types: GroupWorkType[];
  /** Whether the group has a way to a person, its own or from above. */
  resource: boolean;
  /** Whom the group's own bot turns to now (2026-12-27-90). Absent when that is who answers for a group above that the
   * reader does not manage. */
  turnsTo?: { id: string; name: string };
}

export interface OrgView {
  version: number;
  /** Whether the reader may create, move and archive groups and name responsibles (`org.manage`). */
  structure: boolean;
  units: OrgUnitView[];
  reach: OrgReach;
  /** The people who can be put in a group; only for who manages one. */
  candidates?: Array<{ id: string; name: string; email: string }>;
  /** The bots the reader may move between groups, and where each is; only for who manages a group. */
  movable?: OrgBot[];
}

/** `unconnected`: it asked for a connection it was not given; only for who manages its group (2026-12-27-88). */
export interface OrgBot { id: string; name: string; unitId: string | null; subgroups?: true; unconnected?: true }

/** One change to the groups as a bot asks for it. A group is its id, or the name of a living one. */
export type OrgOperation =
  | { op: "create_group"; name: string; parent?: string; label?: string; level?: OrgLevel }
  | { op: "change_group"; group: string; name?: string; parent?: string; label?: string; level?: OrgLevel }
  | { op: "archive_group"; group: string }
  /** Its bots start to work: a group is made being put together, and holds them until this. */
  | { op: "activate_unit"; group: string }
  | { op: "set_reach"; reach: OrgReach }
  | { op: "add_person"; group: string; person: string; role?: OrgRole }
  | { op: "remove_person"; group: string; person: string }
  /** Back to the text the last change of a group's context replaced. */
  | { op: "undo_group_context"; group: string; before?: string }
  /** A group's whole context (Q788); `before` marks the text the card showed, set by the server. */
  | { op: "set_group_defaults"; group: string; defaults: UnitDefaults; before?: string }
  | { op: "set_group_context"; group: string; text: string; before?: string }
  /** `group` is where the bot goes, or "none" to take it out; `subgroups` opens it to the groups under that one. */
  | { op: "set_coordinator"; group: string; bot: string }
  /** What is left out stays as it is; "none" clears `bot` or `person`. */
  | { op: "set_group_work"; group: string; bot?: string; person?: string; pick?: GroupWorkPick; types?: GroupWorkType[] }
  | { op: "move_bot"; bot: string; group: string; subgroups?: boolean };

/** Where a node of the Studio goes among those of its parent: right after `after`, or first. Ids as in `StudioNode`. */
export interface ArrangeOperation { op: "arrange"; node: string; parent: string; after: string | null; side?: "left" | "right" | null }

/** A bot's card about the groups: waiting for the yes of who asked, or the receipt of what applied at once. */
export interface OrgRequestCard {
  requestId: string;
  botId: string;
  threadId: string;
  /** The key of the person who asked, the only one who answers or undoes. */
  person: string;
  reason: string;
  operations: (OrgOperation | ArrangeOperation)[];
  /** What Undo runs, while what `change` touched is as it left it. */
  undo?: (OrgOperation | ArrangeOperation)[];
  /** The change it made, as `/api/studio/changes/:id/undo` takes it. */
  change?: string;
  /** The card no longer undoes it, since that gives back access: it leads to the line of the history. */
  undoLate?: boolean;
  result?: { state: "applied" | "denied" | "failed"; error?: string };
}

/** What a bot changed on the structure with the tool `studio` (2026-12-27-91): the receipt, or what waits for the yes. */
export interface StudioRequestCard {
  requestId: string;
  botId: string;
  threadId: string;
  /** The key of the person who asked, the only one who answers or undoes. */
  person: string;
  reason: string;
  /** By id, as the Studio's executor takes them. */
  operations: ({ op: string } & Record<string, unknown>)[];
  change?: string;
  undoable?: boolean;
  /** As in `OrgRequestCard`. */
  undoLate?: boolean;
  /** Of the preview the yes is to, while it waits for one. */
  mark?: string;
  /** The conversation held content from outside when it was asked. */
  readOutside?: boolean;
  /** The engine's call it came from: the same one asked again is not done again. */
  callId?: string;
  result?: { state: "applied" | "denied" | "failed"; error?: string };
}

/** What a new bot of a group starts with (2026-12-13-11 F6a3). */
export interface UnitDefaults {
  modelSelection?: { instanceId: string; model: string; effort?: "low" | "medium" | "high" | "max" | "xhigh" };
  approvalMode?: "ask" | "auto";
  soul?: string;
  capabilityProfile?: import("./capability-profiles.ts").CapabilityProfileId;
}
