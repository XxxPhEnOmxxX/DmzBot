// Synthetic facts for the link tests: Ana and Bruno have their own agents, Gina manages the bots and leads a group.
import type { AgentLink } from "../../shared/agent-link.ts";
import type { LinkFacts } from "./policy.ts";

export interface World {
  inactive: Set<string>;
  admins: Set<string>;
  managers: Set<string>;
  personalBots: Map<string, string>;
  bots: Set<string>;
  leads: Map<string, string>;
  coordinated: Set<string>;
  notHeld: Set<string>;
  /** Person id to the groups they are in. */
  members: Map<string, string[]>;
  archived: Set<string>;
}

export const world = (): World => ({
  inactive: new Set(),
  admins: new Set(["adm"]),
  managers: new Set(["gina", "adm"]),
  personalBots: new Map([["ana-bot", "ana"], ["bruno-bot", "bruno"]]),
  bots: new Set(["ana-bot", "bruno-bot", "billing", "stock"]),
  leads: new Map([["sales", "sam"], ["finance", "gina"]]),
  coordinated: new Set(["sales", "finance"]),
  notHeld: new Set(),
  members: new Map([["ana", ["sales"]]]),
  archived: new Set(),
});

export const factsOf = (at: World): LinkFacts => ({
  personActive: (person) => !at.inactive.has(person),
  isAdmin: (person) => at.admins.has(person),
  personalOwner: (bot) => at.personalBots.get(bot) ?? null,
  managesBot: (person, bot) => at.managers.has(person) && at.bots.has(bot) && !at.personalBots.has(bot),
  managesExternals: (person) => at.managers.has(person),
  leadsGroup: (person, group) => at.leads.get(group) === person,
  groupHasCoordinator: (group) => at.coordinated.has(group),
  groupLives: (group) => !at.archived.has(group),
  groupsOf: (person) => (at.members.get(person) ?? []).filter((group) => !at.archived.has(group)),
  holds: (person, released) => !(released.sources ?? []).some((source) => at.notHeld.has(`${person}:${source}`)),
});

export const linkRecord = (over: Partial<AgentLink> = {}): AgentLink => ({
  id: "l1",
  pairId: null,
  from: { kind: "person", id: "ana" },
  to: { kind: "person", id: "bruno" },
  can: ["ask"],
  mode: "requester",
  released: {},
  maxRounds: null,
  expiresAt: null,
  state: "active",
  requestedBy: "ana",
  grantedBy: "bruno",
  grantedAt: 1,
  adminBy: null,
  adminAt: null,
  fromPausedBy: null,
  toPausedBy: null,
  endedBy: null,
  endedAt: null,
  createdAt: 0,
  updatedAt: 0,
  ...over,
});
