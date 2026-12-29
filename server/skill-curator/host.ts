// The curator's daily pass over what each bot learned: once a UTC day, by rule alone. A bot that was busy or failed is seen
// again the next hour; nothing changes while the usage ledger cannot be read.
import { setImmediate as nextTurn } from "node:timers/promises";

import { holdsRulesByPerson } from "../skill-patch.ts";
import { isLearnedSkill } from "../skills-index.ts";
import { listSkills, listStagedSkillWrites, readManifest, readSkillFile } from "../skills.ts";
import { flushUsageLedger, readUsage } from "../usage-ledger.ts";
import { archiveSkill } from "./archive.ts";
import { citedSkills, decide, workDaysAfter, type LedgerTurn } from "./decide.ts";
import { noteIdle, readCuration, restartCount, skillInUse, type SkillCuration } from "./state.ts";

const HOUR = 3_600_000;

export interface SkillCuratorDeps {
  dataDir: string;
  bots(): readonly string[];
  busy(botId: string): boolean;
  /** `features.skillCurator`, which also needs bots to make and list skills here: one that could not list an archived skill
   * could not find it again. */
  enabled(): boolean;
  /** The texts that make the bot use a skill with nobody watching (skillCitations). */
  citations(botId: string): readonly string[];
  now?(): number;
  onLedgerRead?(): void;
}

interface Automation { enabled: boolean; prompt: string; botId: string; botIds?: readonly string[]; groupId?: string }

/** The bot's instructions, the running automations it works in, and every channel that is on, whose bots change by event. */
export function skillCitations(bot: { id: string; soul?: string; description?: string }, from: {
  routines: readonly Automation[]; webhooks: readonly Automation[]; triggers: readonly Automation[];
  channels: ReadonlyArray<{ state: string; flow: unknown }>; groups: ReadonlyArray<{ id: string; memberIds: readonly string[] }>;
}): string[] {
  const rooms = new Set(from.groups.filter((group) => group.memberIds.includes(bot.id)).map((group) => group.id));
  const runs = (one: Automation) => one.enabled && (one.botId === bot.id || Boolean(one.botIds?.includes(bot.id)) || (one.groupId !== undefined && rooms.has(one.groupId)));
  return [
    bot.soul ?? "", bot.description ?? "",
    ...[...from.routines, ...from.webhooks, ...from.triggers].filter(runs).map((one) => one.prompt),
    ...from.channels.filter((channel) => channel.state !== "paused").map((channel) => JSON.stringify(channel.flow)),
  ];
}

const lastUse = (entry: SkillCuration): number => Math.max(entry.countedSince, entry.lastUsedAt ?? 0);

export function createSkillCurator(deps: SkillCuratorDeps) {
  const now = deps.now ?? Date.now;
  let day = "", waiting = new Set<string>(), running: Promise<void> | null = null, stopped = false;
  let first: NodeJS.Timeout | undefined, hourly: NodeJS.Timeout | undefined;

  /** One read for every bot that waits, from the oldest use among them. */
  async function turnsByBot(bots: Iterable<string>): Promise<Map<string, LedgerTurn[]>> {
    const oldest = Math.min(...[...bots].flatMap((botId) => Object.values(readCuration(botId)).filter((entry) => !entry.archived).map(lastUse)));
    const byBot = new Map<string, LedgerTurn[]>();
    if (!Number.isFinite(oldest)) return byBot;
    await flushUsageLedger(deps.dataDir);
    deps.onLedgerRead?.();
    for (const row of readUsage(deps.dataDir, { from: new Date(oldest), to: new Date(now()) }, { requireReadable: true })) {
      if (row.turn !== true) continue;
      const turns = byBot.get(row.botId);
      if (turns) turns.push(row); else byBot.set(row.botId, [row]);
    }
    return byBot;
  }

  /** What a pass would do with one bot's skills, told and not done. `unseen`: those whose count has not begun. */
  function judge(botId: string, turns: readonly LedgerTurn[]) {
    const manifest = readManifest(botId), curation = readCuration(botId);
    const archive: Array<{ name: string; workDays: number }> = [], idle: Record<string, number> = {}, unseen: string[] = [];
    const skills = listSkills(botId).filter((skill) => isLearnedSkill(skill) && skillInUse(skill) && !manifest[skill.name]?.owner);
    if (skills.length) {
      const cited = citedSkills(deps.citations(botId)), proposed = new Set(listStagedSkillWrites(botId).map((staged) => staged.name));
      for (const { name } of skills) {
        const entry = Object.hasOwn(curation, name) ? curation[name]! : undefined;
        if (!entry) { unseen.push(name); continue; }
        const work = workDaysAfter(turns, botId, lastUse(entry));
        const next = decide({ ...work, protected: cited.has(name) || proposed.has(name) || holdsRulesByPerson(manifest[name]!, readSkillFile(botId, name)) });
        if (next === "archive") archive.push({ name, workDays: work.days });
        else if (next === "idle") idle[name] = work.days;
      }
    }
    return { archive, idle, unseen };
  }

  function sweepBot(botId: string, turns: readonly LedgerTurn[]): void {
    const { archive, idle, unseen } = judge(botId, turns);
    for (const name of unseen) restartCount(botId, name, now());
    for (const { name, workDays } of archive) archiveSkill(botId, name, workDays, now());
    noteIdle(botId, idle);
  }

  /** What a first pass would archive now, for every bot, switched on or not. Writes nothing. */
  async function preview(): Promise<Array<{ botId: string; name: string; workDays: number }>> {
    const bots = deps.bots(), turns = await turnsByBot(bots);
    return bots.flatMap((botId) => judge(botId, turns.get(botId) ?? []).archive.map((one) => ({ botId, ...one })));
  }

  async function pass(): Promise<void> {
    if (!deps.enabled()) return;
    const today = new Date(now()).toISOString().slice(0, 10);
    if (today !== day) { day = today; waiting = new Set(deps.bots()); }
    if (!waiting.size) return;
    let turns: Map<string, LedgerTurn[]>;
    try {
      turns = await turnsByBot(waiting);
    } catch (error) {
      console.warn(`[skill curator] the usage ledger could not be read, so nothing changes: ${(error as Error).message}`);
      return;
    }
    const known = new Set(deps.bots());
    for (const botId of waiting) {
      await nextTurn();
      if (stopped || !deps.enabled()) return;
      if (!known.has(botId)) { waiting.delete(botId); continue; }
      if (deps.busy(botId)) continue;
      try {
        sweepBot(botId, turns.get(botId) ?? []);
        waiting.delete(botId);
      } catch (error) {
        console.warn(`[skill curator] bot ${botId} was not seen: ${(error as Error).message}`);
      }
    }
  }

  function sweep(): Promise<void> {
    return running ??= pass().finally(() => { running = null; });
  }
  const tick = () => { sweep().catch((error) => console.warn(`[skill curator] the pass failed: ${(error as Error).message}`)); };

  return {
    sweep,
    preview,
    start(): void {
      first = setTimeout(() => { tick(); hourly = setInterval(tick, HOUR); hourly.unref(); }, HOUR);
      first.unref();
    },
    stop(): void {
      stopped = true;
      clearTimeout(first);
      clearInterval(hourly);
    },
  };
}
