import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { z } from "zod";
import { writeFileAtomic } from "./atomic.ts";
import { studioChanged } from "./studio/live.ts";

export const teamComputerCreate = z.object({
  name: z.string().trim().min(1).max(60).refine(value => [...value].every(character => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)),
  acknowledgeCost: z.literal(true),
  requestId: z.string().uuid(),
}).strict();
/** To the General one, the server's for bots in no group (`general`; false unassigns), or to a group, never both. */
export const teamComputerAssignment = z.object({
  general: z.boolean().optional(),
  unit: z.string().min(1).max(64).optional(),
  acknowledgeSharedAccess: z.literal(true),
}).strict().refine((value) => (value.general === undefined) !== (value.unit === undefined));
const entrySchema = z.object({
  id: z.string().uuid(), name: teamComputerCreate.shape.name,
  general: z.boolean(), unit: z.string().min(1).max(64).optional(), createdAt: z.number().finite().nonnegative(),
  problem: z.string().max(500).optional(),
}).strict();
const fileSchema = z.object({ version: z.literal(1), environmentId: z.string().uuid(), computers: z.array(entrySchema).max(100) }).strict();
export type TeamComputerRecord = z.infer<typeof entrySchema>;
export const teamComputerOwner = (id: string): string => `computer_${id}`;
/** Whether this bot belongs to whom the computer is assigned: a bot in a group to its group's, any other to the
 * General one. */
export const belongsToComputer = (bot: { unitId?: string }, computer: { general: boolean; unit?: string }): boolean =>
  computer.unit !== undefined ? bot.unitId === computer.unit : computer.general && !bot.unitId;
const failure = (message: string, status = 409) => Object.assign(new Error(message), { status });

/** Persist identity before any provider call, so a retried create keeps its Boat journal key; invalid restored state is never reset. */
export class TeamComputers {
  private entries: TeamComputerRecord[] = [];
  private problem?: string;
  private readonly file: string;
  private readonly environmentId: string;
  constructor(file: string, environmentId: string) {
    this.file = file;
    this.environmentId = environmentId;
    try {
      if (!existsSync(file)) return;
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 100_000) throw new Error("unsafe registry file");
      const saved = fileSchema.parse(JSON.parse(readFileSync(file, "utf8")));
      if (saved.environmentId !== environmentId) throw new Error("registry belongs to another workspace; its computers were not transferred");
      if (new Set(saved.computers.map(entry => entry.id)).size !== saved.computers.length) throw new Error("duplicate computer identity");
      const generals = saved.computers.filter(entry => entry.general);
      const units = saved.computers.flatMap(entry => entry.unit === undefined ? [] : [entry.unit]);
      if (generals.length > 1 || new Set(units).size !== units.length) throw new Error("a team has more than one computer");
      this.entries = saved.computers;
    } catch (error) {
      this.problem = `Team computer registry could not be loaded: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  list(): TeamComputerRecord[] {
    if (this.problem) throw failure(this.problem, 503);
    return this.entries.map(entry => ({ ...entry }));
  }
  get(id: string): TeamComputerRecord | undefined { return this.list().find(entry => entry.id === id); }
  general(): TeamComputerRecord | undefined { return this.list().find(entry => entry.general); }
  forUnit(unitId: string): TeamComputerRecord | undefined { return this.list().find(entry => entry.unit === unitId); }
  forBot(bot: { computer?: string; cloudBackend?: string; unitId?: string }): TeamComputerRecord | undefined {
    // Explicit destinations are permissions, not suggestions. Only Auto inherits, a grouped bot from its group alone.
    if (bot.computer !== undefined || bot.cloudBackend === "vps") return undefined;
    return bot.unitId ? this.forUnit(bot.unitId) : this.general();
  }
  create(name: string, id: string = randomUUID()): TeamComputerRecord {
    const entries = this.list();
    const existing = entries.find(entry => entry.id === id);
    if (existing) {
      if (existing.name !== name) throw failure("This creation id already names a different computer");
      return existing;
    }
    if (entries.length >= 100) throw failure("This workspace has reached its team computer limit");
    const entry = entrySchema.parse({ id, name, general: false, createdAt: Date.now() });
    this.save([...entries, entry]);
    return { ...entry };
  }
  assign(id: string, general: boolean): TeamComputerRecord {
    const entry = this.get(id);
    if (!entry) throw failure("No such team computer", 404);
    if (general && entry.unit !== undefined) throw failure("Unassign this computer before moving it to another team");
    if (general && this.list().some(other => other.id !== id && other.general)) throw failure("This team already has a computer; unassign it first");
    return this.patch(id, { general, unit: undefined });
  }
  assignUnit(id: string, unit: string): TeamComputerRecord {
    const entry = this.get(id);
    if (!entry) throw failure("No such team computer", 404);
    if (entry.general || (entry.unit !== undefined && entry.unit !== unit)) throw failure("Unassign this computer before moving it to another team");
    if (this.list().some(other => other.id !== id && other.unit === unit)) throw failure("This group already has a computer; unassign it first");
    return this.patch(id, { unit });
  }
  setProblem(id: string, problem?: string): TeamComputerRecord {
    return this.patch(id, { problem: problem?.slice(0, 500) });
  }
  private patch(id: string, patch: Partial<TeamComputerRecord>): TeamComputerRecord {
    const entries = this.list();
    const entry = entries.find(candidate => candidate.id === id);
    if (!entry) throw failure("No such team computer", 404);
    const next = entrySchema.parse({ ...entry, ...patch });
    this.save(entries.map(candidate => candidate.id === id ? next : candidate));
    return { ...next };
  }
  private save(entries: TeamComputerRecord[]): void {
    writeFileAtomic(this.file, JSON.stringify({ version: 1, environmentId: this.environmentId, computers: entries }), { mode: 0o600 });
    this.entries = entries;
    studioChanged();
  }
}
