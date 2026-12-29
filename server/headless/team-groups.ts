// The groups a team file's teams become (2026-12-13-11). Each team is a group, made at the top when no group has its
// name, and the file's bots are moved into it. Nothing that exists is removed. Making groups takes `org.manage`;
// without it, apply brings the bots in without a team.
import type { HeadlessClient } from "./client.ts";

export interface Group {
  id: string;
  parentId: string | null;
  name: string;
  coordinatorId?: string;
  /** Still being put together: its bots take no work. */
  assembling?: true;
  people: unknown[];
}

export interface Groups {
  /** Whether this person may make groups. */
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
