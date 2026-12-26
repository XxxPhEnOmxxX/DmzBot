// The groups a team file's teams become (2026-12-13-11 R1f). Sidebar sections are on their way out, so each team is a
// group, made at the top when no group has its name, and the file's bots are moved into it. Nothing that exists is removed.
// A section is still made or kept where only it can do the work: a team with a Chief of Staff, one a Chief also answers
// for, one with a room, or one that already exists. Making groups takes `org.manage`; without it, apply does as before.
import type { HeadlessClient } from "./client.ts";
import type { TeamFile } from "./team-file.ts";

export interface Group {
  id: string;
  parentId: string | null;
  name: string;
  coordinatorId?: string;
  people: unknown[];
}

export interface Groups {
  /** Whether this person may make groups; false leaves teams as sections alone. */
  structure: boolean;
  /** Whether the server said so at all. */
  asked: boolean;
  units: Group[];
  /** The group each bot is in. */
  botUnit: Map<string, string>;
}

const key = (name: string | undefined) => (name ?? "").trim().toLowerCase();

export async function readGroups(client: HeadlessClient): Promise<Groups> {
  const view = await client.json<{ structure?: boolean; units?: Group[]; movable?: Array<{ id: string; unitId?: string }> }>("/api/org");
  return {
    structure: view.structure === true,
    asked: typeof view.structure === "boolean",
    units: view.units ?? [],
    botUnit: new Map((view.movable ?? []).flatMap((bot) => (bot.unitId ? [[bot.id, bot.unitId] as const] : []))),
  };
}

/** The group a team name means: the top one of that name, else the only one anywhere. */
export function groupNamed(groups: Pick<Groups, "units">, name: string): Group | undefined {
  const named = groups.units.filter((unit) => key(unit.name) === key(name));
  const top = named.find((unit) => unit.parentId === null);
  if (top || named.length < 2) return top ?? named[0];
  throw new Error(`team "${name}": ${named.length} groups have that name and none is at the top; rename one first`);
}

/** The team names (lowercased) that keep a section while sections exist. */
export function sectionTeams(file: TeamFile, sections: readonly string[]): Set<string> {
  return new Set([
    ...sections,
    ...file.bots.filter((bot) => bot.chief === true).map((bot) => bot.team),
    ...file.bots.flatMap((bot) => bot.manages),
    ...file.rooms.map((room) => room.team),
  ].filter((name): name is string => Boolean(name)).map(key));
}
