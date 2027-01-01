// The server's side of who reads and who changes a demand (demands/view.ts, demands/commands.ts), and its routes.
import type { VisibleSet } from "../bot-visibility.ts";
import { atLeast } from "../../shared/bot-access.ts";
import { defaultBotPerson } from "../../shared/default-bot.ts";
import { audienceMember, type Audience } from "../audience.ts";
import type { GroupRule } from "../demands/assign.ts";
import { createDemandCommands } from "../demands/commands.ts";
import { createDemandCounts } from "../demands/counts.ts";
import { createDemandPrompt } from "../demands/prompt.ts";
import { createDemandView, type DemandBot } from "../demands/view.ts";
import type { createManages } from "../identity/manages.ts";
import type { Org } from "../identity/org.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createInternalDemandsRoutes } from "../routes/internal-demands.ts";
import type { RouteHandler } from "../routes/table.ts";
import { createDemandsRoutes } from "../routes/demands.ts";
import type { BotRecord, Store } from "../store.ts";
import type { UsageRow } from "../usage-ledger.ts";
import type { LineAccess } from "../work-lines/access.ts";
import type { SeenValues } from "../work-lines/key-guard.ts";
import type { CommitmentsHost } from "./commitments-host.ts";
import { createDemandGroups } from "./demand-groups.ts";
import type { DemandsHost } from "./demands-host.ts";
import type { FrontDemands } from "./line-front.ts";
import type { LinePlaces } from "./line-places.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface DemandBoardHostDeps {
  on(): boolean;
  demands: Pick<DemandsHost, "life" | "asks" | "authorize" | "onChange" | "onUnassigned" | "lead" | "held" | "contactName">;
  /** How a group gives out what it is asked (identity/unit-work.ts). */
  rule(unit: string): GroupRule;
  seen(thread: string): SeenValues | null;
  /** Whether a leader on the AI of this bot may read what its group was asked (lead-turn.ts). */
  mayTell(bot: BotRecord): boolean;
  audienceOf(threadId: string): Audience;
  lines: Pick<WorkLinesHost, "registry">;
  places: Pick<LinePlaces, "ofThread">;
  access: LineAccess;
  /** Whom the counts of a bot's work are for, and the usage ledger (line-access-host.ts). */
  counted: { sees(auth: RequestAuth, botId: string): boolean; usage(from: number): UsageRow[] };
  store: Pick<Store, "bot" | "groupByThread"> & { readonly bots: readonly BotRecord[] };
  people: Pick<PeopleDirectory, "byKey" | "permissionsOf">;
  org: Pick<Org, "read">;
  manages: Pick<ReturnType<typeof createManages>, "managesUnit" | "managesBot">;
  /** What this person sees now, by their own access alone. */
  visibleFor(person: { key: string; email: string }): VisibleSet;
  personName(key: string): string | null | undefined;
  stopThread(bot: string, thread: string, person?: string): Promise<void>;
  /** turn-taint.ts. */
  taint: { inherit(from: string, to: string): void; covers(to: string, from: string): boolean; markRead(threadId: string, source: { kind: "unknown" }): void };
  /** What people say in a conversation (commitments-host.ts). */
  said: Pick<CommitmentsHost, "wordsOf" | "promised" | "show">;
  readAcross(thread: string): void;
  zone(): string;
  /** Hands the turns' side to the front of the bot's work. */
  front(demands: FrontDemands): void;
  announce(): void;
}

/** Changes made together are told once. */
const WAIT_MS = 50;

export function createDemandBoardHost(deps: DemandBoardHostDeps): RouteHandler {
  const { on, demands, lines, places, access, store, people, org, manages } = deps;
  const life = demands.life();
  // Off, the demands were never opened, and nothing of this is there.
  if (!life) return createDemandsRoutes({ on: () => false, person: () => null, view: { open: () => null, boardOf: () => null }, runDemand: () => ({ ok: false, refused: "missing" }), may: () => [], get: () => undefined, counts: { sees: () => false, countsOf: () => { throw new Error("there are no demands"); } } });
  let timer: ReturnType<typeof setTimeout> | undefined;
  demands.onChange(() => { timer ??= setTimeout(() => { timer = undefined; deps.announce(); }, WAIT_MS); timer.unref?.(); });

  const botOf = (bot: BotRecord | null | undefined): DemandBot | null =>
    (!bot || bot.hidden ? null : { name: bot.name, unit: bot.unitId ?? null, personal: bot.defaultBot ? defaultBotPerson(bot) : null });
  const active = (key: string) => { const person = people.byKey(key); return person?.state === "active" ? person : null; };
  const own = (key: string): VisibleSet | null => { const person = active(key); return person && deps.visibleFor({ key, email: person.email }); };
  const uses = (key: string, bot: string): boolean => { const visible = own(key); return visible !== null && visible.bot(bot) && atLeast(visible.level(bot), "chat"); };
  const living = (id: string) => { const unit = org.read().units.get(id); return unit && !unit.archived ? unit : null; };

  const leads = (bot: string, unit: string) => org.read().coordinators.get(unit) === bot && living(unit) !== null && botOf(store.bot(bot)) !== null;
  const view = createDemandView({
    demands: life.demands, access, bot: (id) => botOf(store.bot(id)), bots: () => store.bots.flatMap((bot) => { const one = botOf(bot); return one ? [{ id: bot.id, ...one }] : []; }),
    sees(key, id) {
      const bot = botOf(store.bot(id));
      return bot !== null && (own(key)?.bot(id) === true || (active(key) !== null && manages.managesBot(key, { unitId: bot.unit, personal: bot.personal !== null })));
    },
    group(key, id) {
      const person = active(key);
      if (!person || !living(id)) return null;
      if (manages.managesUnit(key, id) || people.permissionsOf(key)?.has("org.manage")) return "manages";
      return org.read().people.get(id)?.has(person.id) ? "member" : null;
    },
    below(id) {
      const found = new Set([id]);
      for (const at of found) for (const unit of org.read().units.values()) if (unit.parentId === at && !unit.archived) found.add(unit.id);
      return [...found];
    },
    leadsHere(bot, thread) { const unit = store.groupByThread(thread)?.unitId; return unit !== undefined && leads(bot, unit) ? unit : null; },
    privateTo: (thread, person) => audienceMember(deps.audienceOf(thread)) === person,
    personName: (key) => deps.personName(key) ?? "", contactName: demands.contactName, asks: demands.asks,
  });
  const commands = createDemandCommands({
    life, access, view, now: Date.now, uses, reaches: uses,
    ofThread(thread, bot) { const id = places.ofThread(thread, bot); return id === null ? null : lines.registry()?.line(id) ?? null; },
    line: (id) => lines.registry()?.line(id) ?? null,
    lineFor(key) { const registry = lines.registry(); if (!registry) throw new Error("the lines of work cannot be read"); return registry.lineFor(key); },
    leads, authorize: demands.authorize, inherit: deps.taint.inherit,
    wordsOf: deps.said.wordsOf, promised: deps.said.promised, noted: deps.said.show,
    stop(bot, thread, person) { deps.stopThread(bot, thread, person).catch((error: unknown) => { console.error(`demands: a cancelled one's turn was not stopped (${error instanceof Error ? error.name : "error"})`); }); },
  });
  const groups = createDemandGroups({
    life, lines, demands, give: commands.give, rule: deps.rule, uses, seen: deps.seen,
    mayTell: (leader) => { const bot = store.bot(leader); return Boolean(bot && deps.mayTell(bot)); },
    leaderOf: (unit) => { const bot = org.read().coordinators.get(unit); return bot !== undefined && leads(bot, unit) ? bot : null; },
    bots: () => store.bots.flatMap((bot) => { const one = botOf(bot); return one ? [{ id: bot.id, ...one }] : []; }),
  });
  demands.onUnassigned(groups.due);
  const prompt = createDemandPrompt({ view, life, clean: (demand, thread) => thread !== undefined && !life.wordsLost(demand) && life.writtenIn(demand).every((from) => deps.taint.covers(thread, from)) });
  deps.front({
    demandBoard: prompt.demandBoard, runDemand: commands.runDemand,
    internal: createInternalDemandsRoutes({ on, view, runDemand: commands.runDemand, listed: prompt.listed, life, zone: deps.zone, now: Date.now, readAcross: deps.readAcross, inherit: deps.taint.inherit, markUnknown: (thread) => { deps.taint.markRead(thread, { kind: "unknown" }); } }),
    crosses(who, id) { const demand = life.demands.get(id); return demand !== undefined && view.crosses(who, demand); },
  });
  return createDemandsRoutes({
    on, view, ...commands, get: life.demands.get, counts: { sees: deps.counted.sees, countsOf: createDemandCounts({ demands: life.demands, usage: deps.counted.usage }) },
    person: (auth) => { const key = auth.kind === "session" ? personKey(auth.session) : null; return key !== null && active(key) ? key : null; },
  });
}
