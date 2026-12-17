// Server mode: the day's brief is one per person, in their own DmzBot's chat (2026-12-17-16). It is made of what they
// may read at the moment it is made, from internal sources alone. Security invariant: nothing here keeps what a person
// may see; every build asks visibility and identity.db again. The routine that switches it on is theirs, so the
// automation authority (ADR 0012) pauses it as it does any other.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { defaultBotPerson } from "../../shared/default-bot.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { NeedsYouItem } from "../../shared/today.ts";
import type { AskViewer } from "../ask-routing.ts";
import { writeFileAtomic } from "../atomic.ts";
import { routineVisible, type VisibleSet } from "../bot-visibility.ts";
import type { Routine, RoutineInput, RoutineManager, RoutineRun } from "../routines.ts";
import type { BotRecord, Store } from "../store.ts";
import type { TodayViewer } from "../today.ts";
import type { Brief, BriefDeps, PresenceAnswer } from "./brief.ts";
import type { CheckReport } from "./routine-checks.ts";

const FOLDER = "brief";
/** Whose brief routine was made, once: deleting it is how it is switched off, so it is never made again. */
const MADE_FILE = "routines.json";
const CHANGES_SETTLE_MS = 200;

const NAMES = {
  pt: { name: "Resumo do seu dia", prompt: "Junta o que espera por você e o que suas rotinas fizeram. Não consulta e-mail nem agenda." },
  en: { name: "Your day at a glance", prompt: "Gathers what is waiting for you and what your routines did. It consults no email and no calendar." },
};

/** What the server knows of its people, asked at each use. */
export interface PeopleForBriefs {
  active(): string[];
  may(person: string, permission: Permission): boolean;
  isActive(person: string): boolean;
  visible(person: string): VisibleSet;
  asks?(viewer: AskViewer, botId: string | undefined, threadId: string): boolean;
  needsYou(viewer: TodayViewer): NeedsYouItem[];
  /** The person a conversation is private to, else null. */
  privateTo(threadId: string): string | null;
  /** Whether unattended work may spend for this bot now: the monthly limit and the usage caps. */
  maySpend(botId: string): boolean;
}

export interface PersonBriefsDeps extends PeopleForBriefs {
  dataDir: string;
  store: Pick<Store, "bot" | "bots">;
  routines(): RoutineManager | null;
  runs(): RoutineRun[];
  mainThread(botId: string): string | undefined;
  everyMinutes: number;
  ideas?(botId: string): { ideas: string[]; conversations: number; threads?: string[] };
  /** A brief over the shared dependencies, with this person's own in their place. */
  create(own: Pick<BriefDeps, "file" | "bot" | "internalOnly" | "watching" | "mainThread" | "runs" | "needsYou" | "ideas">): Brief;
}

export function createPersonBriefs(deps: PersonBriefsDeps) {
  const folder = join(deps.dataDir, FOLDER);
  const madeFile = join(folder, MADE_FILE);
  let made: Record<string, string> = {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(madeFile, "utf8"));
    if (parsed && typeof parsed === "object") made = parsed as Record<string, string>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`brief: ${madeFile} is unreadable; starting fresh`);
  }
  mkdirSync(folder, { recursive: true, mode: 0o700 });

  const botOf = (person: string): BotRecord | null => deps.store.bots.find((bot) => bot.defaultBot && defaultBotPerson(bot) === person && !bot.hidden) ?? null;
  /** The person whose own DmzBot this is. */
  const personOf = (botId: string): string | null => {
    const bot = deps.store.bot(botId);
    return (bot?.defaultBot && defaultBotPerson(bot)) || null;
  };
  const routineOf = (person: string): Routine | undefined => {
    const bot = botOf(person);
    return bot ? deps.routines()?.listRoutines().find((one) => one.botId === bot.id && one.deliver === "brief" && one.createdBy === person) : undefined;
  };
  const watching = (person: string): boolean => deps.isActive(person) && routineOf(person)?.enabled === true;
  const viewer = (person: string): TodayViewer => {
    const visible = deps.visible(person);
    const asks = deps.asks, manages = deps.may(person, "bots.manage");
    return {
      admin: deps.may(person, "providers.manage") || deps.may(person, "connectors.manage") || deps.may(person, "usage.manage"),
      thread: (threadId) => visible.thread(threadId),
      routine: (run) => routineVisible(run, visible),
      ...(asks ? { asks: (botId: string | undefined, threadId: string) => asks({ person, admin: manages }, botId, threadId) } : {}),
    };
  };

  const briefs = new Map<string, Brief>();
  function briefOf(person: string): Brief {
    let brief = briefs.get(person);
    if (brief) return brief;
    brief = deps.create({
      file: `${FOLDER}/${person}.json`,
      internalOnly: true,
      bot: () => botOf(person),
      watching: () => watching(person),
      mainThread: (botId) => {
        const threadId = deps.mainThread(botId);
        return threadId && deps.privateTo(threadId) === person ? threadId : undefined;
      },
      runs: () => {
        const visible = deps.visible(person);
        return deps.runs().filter((run) => routineVisible(run, visible))
          .map((run) => (run.threadId && !visible.thread(run.threadId) ? { ...run, threadId: undefined } : run));
      },
      needsYou: () => deps.needsYou(viewer(person)),
      ideas: (botId) => {
        const dreamt = deps.ideas?.(botId);
        const visible = deps.visible(person);
        // An idea may rest on any chat its dream read: one they no longer read takes them all off.
        return dreamt?.threads?.every((threadId) => visible.thread(threadId)) ? dreamt : { ideas: [], conversations: 0 };
      },
    });
    briefs.set(person, brief);
    return brief;
  }

  /** Their routine, made as theirs the first time they arrive holding the permission one takes. */
  function ensure(person: string, language: string | undefined): void {
    const manager = deps.routines(), bot = botOf(person);
    if (made[person] || !manager || !bot || !deps.isActive(person) || !deps.may(person, "routines.create")) return;
    const words = language?.startsWith("pt") ? NAMES.pt : NAMES.en;
    const input: RoutineInput = {
      name: words.name, prompt: words.prompt, botId: bot.id, enabled: true, timeoutMinutes: 15,
      schedule: { type: "interval", everyMinutes: deps.everyMinutes, anchorAt: Date.now() + deps.everyMinutes * 60_000 },
      checks: ["runs"], access: "read-and-draft", deliver: "brief",
    };
    const routine = routineOf(person) ?? manager.create(input, undefined, { person });
    made = { ...made, [person]: routine.id };
    writeFileAtomic(madeFile, `${JSON.stringify(made)}\n`, { mode: 0o600 });
  }

  const known = (): string[] => deps.active().filter((person) => made[person]);
  let settling: ReturnType<typeof setTimeout> | null = null;
  const sharing = new Map<string, string>();
  /** Something a brief shows may have changed, access included: today's cards are made again. */
  function changed(): void {
    if (settling) return;
    settling = setTimeout(() => {
      settling = null;
      for (const person of known()) {
        const brief = briefOf(person);
        void (watching(person) ? brief.refresh() : brief.prune()).catch((error: unknown) => console.warn("brief: a card was not made again", error));
      }
    }, CHANGES_SETTLE_MS);
    settling.unref?.();
  }

  return {
    personOf,
    changed,
    /** A bot changed: cards are made again only when who may use it did, since bots change with every turn. */
    botChanged(bot: { id: string; access?: unknown; visibility?: unknown } | null | undefined): void {
      if (!bot) return;
      const now = JSON.stringify([bot.access, bot.visibility]);
      if (sharing.get(bot.id) === now) return;
      sharing.set(bot.id, now);
      changed();
    },
    /** Whether this briefing routine is its own person's, on their own DmzBot. */
    owns: (routine: Pick<Routine, "botId" | "createdBy">): boolean => Boolean(routine.createdBy) && personOf(routine.botId) === routine.createdBy,
    async arrive(person: string, source: "desktop" | "phone", timeZone?: string, language?: string): Promise<PresenceAnswer> {
      if (!deps.isActive(person)) return { returned: false };
      try {
        ensure(person, language);
      } catch (error) {
        console.warn("brief: a person's routine was not made", error);
      }
      return briefOf(person).active(source, timeZone, language);
    },
    async report(found: CheckReport): Promise<void> {
      const person = found.routine.createdBy;
      if (person && personOf(found.routine.botId) === person && deps.isActive(person)) await briefOf(person).report(found);
    },
    /** A check of a person's briefing routine failed: their card says so now, while it is on and may spend. */
    async failed(routineId: string): Promise<void> {
      const routine = deps.routines()?.routineById(routineId), person = routine?.createdBy;
      if (!routine || !person || personOf(routine.botId) !== person || !watching(person) || !deps.maySpend(routine.botId)) return;
      await briefOf(person).refresh().catch((error: unknown) => console.warn("brief: a card was not made again", error));
    },
    tick(): void {
      for (const person of known()) briefOf(person).tick();
    },
    /** Whether this DmzBot dreams tonight for its ideas: only while its person's brief is on and it may spend. */
    dreams(botId: string): boolean {
      const person = personOf(botId);
      return person !== null && watching(person) && deps.maySpend(botId);
    },
  };
}

export type PersonBriefs = ReturnType<typeof createPersonBriefs>;
