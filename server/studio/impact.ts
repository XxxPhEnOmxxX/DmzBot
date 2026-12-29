// What moving a bot or a group gives and takes (2026-12-27-85), and choosing who coordinates or works for a group and who is in
// it (2026-12-27-88), told before it is done: the resources, skills, computer,
// context and pause that come from the groups, the coordination, the links between groups, and whose people talk to the
// bot. Security invariant (P4): an effect whose name the mover cannot read elsewhere leaves only `hidden`, never what it
// is, how many there are nor whose; and people are said by their group, but for the one a change is about.
// The three meanings: what comes from a group is granted, what comes with the work is routed, and what is of one bot alone is
// assigned.
import type { AgentLink } from "../../shared/agent-link.ts";
import { botOwner, type OwnedBot } from "../../shared/bot-owner.ts";
import type { StudioImpactLine, StudioMeaning } from "../../shared/studio.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import type { ResourceGrants } from "../identity/resource-grants.ts";
import type { GroupWork } from "../identity/unit-work.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { unitLine } from "../unit-grants.ts";

/** Who moves: `person` is their key. */
export interface ImpactViewer { person: string; auth: RequestAuth; visible: Pick<VisibleSet, "bot" | "responsibleFor"> }

export type ImpactBot = OwnedBot & { id: string; name: string; unitId?: string; unitSubgroups?: boolean; hidden?: boolean };
type Units = ReadonlyMap<string, { name: string; parentId: string | null; archived: boolean; defaultLevel: "view" | "chat"; assembling?: boolean }>;

type Role = "member" | "responsible";
type Roles = ReadonlyMap<string, Role>;
/** Of a group's work, what decides which bot gets it. */
type Work = Pick<GroupWork, "bot" | "pick" | "types">;

export interface ImpactDeps<Bot extends ImpactBot = ImpactBot> {
  units(): Units;
  bots(): readonly Bot[];
  coordinatorOf(unitId: string): string | undefined;
  /** Group id to person id to role. */
  peopleOf(): ReadonlyMap<string, Roles>;
  grants: Pick<ResourceGrants, "gains" | "losses">;
  /** Every skill this bot has, by whatever way, were it as given. */
  skills(bot: Bot): readonly string[];
  /** The team's computer this bot uses, were it as given. */
  computer(bot: Bot): { id: string; name: string } | undefined;
  /** Whether the group itself has a text; null asks for the general one. */
  hasContext(unitId: string | null): boolean;
  pausedByName(unitId: string): boolean;
  /** Whether a pause of its own, or of every bot, holds it wherever it is. */
  pausedItself(botId: string): boolean;
  /** Whether the viewer reads the group's settings; null asks for those of the bots in no group. */
  manages(viewer: ImpactViewer, unitId: string | null): boolean;
  /** The links that apply now. */
  activeLinks(): readonly Pick<AgentLink, "id" | "from" | "to">[];
  /** The link's two ends as the viewer is shown them (agent-links/view.ts); null when they are not shown the link. */
  seenLink(viewer: ImpactViewer, linkId: string): { from: string; to: string } | null;
  /** The language of the person the words are for. */
  language?(person: string): string | undefined;
}

export type ImpactMove =
  /** `subgroups` as in `move_bot`: unsaid, it stays as it is in the same group and closes in another. */
  | { bot: string; to: string | null; subgroups?: boolean }
  | { group: string; parent: string | null }
  /** The group starts to work, or goes back to being put together. */
  | { activate: string; on: boolean }
  /** Told before it is written, as the person's below. */
  | { coordinate: string; bot: string | null }
  | { work: string; was: Work; is: Work }
  /** `role` null: out of the group. */
  | { person: { id: string; name: string }; group: string; role: Role | null };

export type ImpactLine = StudioImpactLine;
export interface Impact {
  gains: ImpactLine[];
  losses: ImpactLine[];
  /** Something changes that the mover may not read about. */
  hidden: boolean;
  /** Of a move alone: that what is the bot's own goes with it. */
  stays?: string;
}

type Say = (key: ServerLineKey, params?: Record<string, string | number>) => string;
interface Effect { gain: boolean; family: string; meaning: StudioMeaning; readable: boolean; text(who: string): string }

const FAMILIES = ["mcp", "app", "skill", "computer", "context", "pause", "assembling", "coordination", "resource", "work", "people", "link"];
/** How many bots a line names. */
const NAMED = 5;

const RESOURCE = { mcp: "server.studio.impact.mcp", app: "server.studio.impact.app" } as const;
const TALK = {
  chat: { gain: "server.studio.impact.peopleChat", loss: "server.studio.impact.peopleNoChat" },
  view: { gain: "server.studio.impact.peopleView", loss: "server.studio.impact.peopleNoView" },
} as const;

const PERSON = {
  view: { gain: "server.studio.impact.personView", loss: "server.studio.impact.personNoView" },
  chat: { gain: "server.studio.impact.personChat", loss: "server.studio.impact.personNoChat" },
  manage: { gain: "server.studio.impact.personManages", loss: "server.studio.impact.personNoManages" },
} as const;

/** The bots of a line: the first few by name, and how many more. */
export const namesOf = (names: readonly string[], say: Say): string => (names.length <= NAMED ? names.join(", ")
  : say("server.studio.impact.more", { names: names.slice(0, NAMED).join(", "), count: names.length - NAMED }));

const only = <T>(these: readonly T[], those: readonly T[]): T[] => these.filter((one) => !those.includes(one));

/** Security (P4): whether the viewer reads what this bot has. What it gains or loses is named to nobody else. */
export const readsBot = ({ person, auth, visible }: ImpactViewer, bot: OwnedBot & { id: string }): boolean =>
  visible.bot(bot.id) && (may(auth, "bots.manage") || visible.responsibleFor(bot.id) || botOwner(bot) === person);

export function createImpact<Bot extends ImpactBot>(deps: ImpactDeps<Bot>) {
  /** The groups whose people the bot's group gives it to, with their level, and those whose responsibles manage it. */
  function audience(bot: Bot, units: Units) {
    const line = unitLine(units, bot.unitId);
    const level = line.length ? units.get(line[0]!)!.defaultLevel : null;
    const people = level === null ? [] : [...units.keys()].filter((id) => id === line[0] || (bot.unitSubgroups === true && unitLine(units, id).includes(line[0]!)));
    return { level, people, line };
  }

  /** The effects on one bot, as they are found. */
  function collect(viewer: ImpactViewer, bot: Bot, say: Say) {
    const found: Effect[] = [], told = readsBot(viewer, bot);
    const add = (gain: boolean, family: string, text: Effect["text"], readable = true, meaning: StudioMeaning = "granted") =>
      void found.push({ gain, family, meaning, readable: told && readable, text });
    const applies = (gain: boolean, family: string, what: string, readable?: boolean, meaning?: StudioMeaning) =>
      add(gain, family, (who) => say(gain ? "server.studio.impact.gain" : "server.studio.impact.loss", { who, what }), readable, meaning);
    const link = (gain: boolean, id: string) => {
      const ends = deps.seenLink(viewer, id);
      applies(gain, "link", ends ? say("server.studio.impact.link", ends) : "", ends !== null, "routed");
    };
    return { found, add, applies, link };
  }

  /** What one bot gets or loses by coordinating the group: the coordination, and the links that are of its coordinator. */
  function coordinating(viewer: ImpactViewer, bot: Bot, unitId: string, gain: boolean, say: Say): Effect[] {
    const { found, add, link } = collect(viewer, bot, say), group = deps.units().get(unitId)?.name ?? "";
    add(gain, "coordination", (who) => say(gain ? "server.studio.impact.coordinates" : "server.studio.impact.coordination", { who, group }), true, "assigned");
    for (const { id, from, to } of deps.activeLinks()) {
      for (const end of [from, to]) if (end.kind === "group" && end.id === unitId && end.scope === "bots-coordinator") link(gain, id);
    }
    return found;
  }

  /** What one bot gets or loses by the group's choice of who works for it. */
  function working(viewer: ImpactViewer, bot: Bot, { work, was, is }: Extract<ImpactMove, { work: string }>, say: Say): Effect[] {
    const { found, add } = collect(viewer, bot, say), group = deps.units().get(work)?.name ?? "";
    if ((was.bot === bot.id) !== (is.bot === bot.id)) {
      const gain = is.bot === bot.id;
      add(gain, "resource", (who) => say(gain ? "server.studio.impact.resource" : "server.studio.impact.noResource", { who, group }), true, "assigned");
    }
    // Named for a type, a bot gets nothing by it while the group picks in another way.
    const typesOf = ({ pick, types }: Work) => (pick === "type" ? types.filter((one) => one.bots.includes(bot.id)).map((one) => one.type) : []);
    const [then, now] = [typesOf(was), typesOf(is)];
    for (const [gain, types] of [[true, only(now, then)], [false, only(then, now)]] as const) {
      for (const type of types) add(gain, "work", (who) => say(gain ? "server.studio.impact.work" : "server.studio.impact.noWork", { who, group, type }), true, "routed");
    }
    return found;
  }

  /** What the groups let the person do with the bot (unit-access.ts), from who is in each. */
  function allowed(bot: Bot, person: string, units: Units, people: ReadonlyMap<string, Roles>): readonly (keyof typeof PERSON)[] {
    const { level, people: of, line } = audience(bot, units), roleIn = (unitId: string) => people.get(unitId)?.get(person);
    if (level === null) return [];
    if (line.some((unitId) => roleIn(unitId) === "responsible")) return ["chat", "manage"];
    return of.some((unitId) => roleIn(unitId) !== undefined) ? [level] : [];
  }

  /** What changes between one person and one bot by the groups. */
  function meeting(viewer: ImpactViewer, bot: Bot, name: string, then: readonly (keyof typeof PERSON)[], now: readonly (keyof typeof PERSON)[], say: Say): Effect[] {
    const { found, add } = collect(viewer, bot, say);
    const tell = (gain: boolean, what: keyof typeof PERSON) => add(gain, "people", (who) => say(PERSON[what][gain ? "gain" : "loss"], { name, who }));
    // Who chats with a bot sees it: that it is seen is said only when it is all there is.
    for (const what of only(now, then)) if (what !== "view" || !then.length) tell(true, what);
    for (const what of only(then, now)) if (what !== "view" || !now.length) tell(false, what);
    return found;
  }

  /** Everything the move changes for one bot, readable by the viewer or not. */
  function effects(viewer: ImpactViewer, before: Bot, after: Bot, was: Units, is: Units, say: Say): Effect[] {
    const { found, add, applies, link: linked } = collect(viewer, before, say);
    const nameOf = (unitId: string) => is.get(unitId)?.name ?? "";
    /** What is only after is gained, what is only before is lost. */
    const compare = <T>(then: readonly T[], now: readonly T[], each: (gain: boolean, one: T) => void) => {
      for (const one of only(now, then)) each(true, one);
      for (const one of only(then, now)) each(false, one);
    };
    const from = audience(before, was), to = audience(after, is);

    const released = (gain: boolean, resource: string) => {
      const at = resource.indexOf(":"), family = resource.slice(0, at) === "app" ? "app" : "mcp";
      applies(gain, family, say(RESOURCE[family], { name: resource.slice(at + 1) }));
    };
    for (const resource of deps.grants.gains(before.id, from.line, to.line)) released(true, resource);
    for (const resource of deps.grants.losses(before.id, from.line, to.line)) released(false, resource);

    if (before.unitId !== after.unitId) {
      compare(deps.skills(before), deps.skills(after), (gain, name) => applies(gain, "skill", say("server.studio.impact.skill", { name })));
      const [had, has] = [deps.computer(before), deps.computer(after)];
      if (had?.id !== has?.id) {
        for (const [gain, computer] of [[true, has], [false, had]] as const) {
          if (computer) applies(gain, "computer", say("server.studio.impact.computer", { name: computer.name }), may(viewer.auth, "bots.trust"));
        }
      }
    }

    const texts = ({ unitId }: Bot, line: readonly string[]): (string | null)[] => (unitId ? line : [null]).filter((id) => deps.hasContext(id));
    compare(texts(before, from.line), texts(after, to.line), (gain, unitId) =>
      applies(gain, "context", unitId === null ? say("server.studio.impact.generalContext") : say("server.studio.impact.context", { name: nameOf(unitId) }), deps.manages(viewer, unitId)));

    const [paused, pauses] = [from.line.find(deps.pausedByName), to.line.find(deps.pausedByName)];
    if ((paused === undefined) !== (pauses === undefined)) {
      const unitId = (pauses ?? paused)!;
      applies(pauses !== undefined, "pause", say("server.studio.impact.pause", { name: nameOf(unitId) }), deps.manages(viewer, unitId));
    }

    // A group being put together holds its bots as a pause does, and who starts to work is who nothing else holds.
    const waits = (units: Units, line: readonly string[]) => line.find((id) => units.get(id)?.assembling === true);
    const [waited, awaits] = [waits(was, from.line), waits(is, to.line)];
    if ((waited === undefined) !== (awaits === undefined) && pauses === undefined && !deps.pausedItself(before.id)) {
      const unitId = (awaits ?? waited)!;
      add(awaits === undefined, "assembling", (who) => (awaits === undefined ? say("server.studio.impact.starts", { who }) : say("server.studio.impact.waits", { who, group: nameOf(unitId) })), deps.manages(viewer, unitId));
    }

    const coordinates = (unitId: string | undefined) => unitId !== undefined && deps.coordinatorOf(unitId) === before.id;
    const leaves = coordinates(before.unitId) && after.unitId !== before.unitId;
    if (leaves) add(false, "coordination", (who) => say("server.studio.impact.coordination", { who, group: nameOf(before.unitId!) }), true, "assigned");

    const talk = (gain: boolean, level: "view" | "chat", unitId: string) =>
      add(gain, "people", (who) => say(TALK[level][gain ? "gain" : "loss"], { who, group: nameOf(unitId) }));
    for (const unitId of is.keys()) {
      const then = from.people.includes(unitId) ? from.level : null, now = to.people.includes(unitId) ? to.level : null;
      if (then === now) continue;
      if (now === "chat" || then === null) talk(true, now!, unitId);
      else talk(false, then, unitId);
    }
    compare(from.line, to.line, (gain, unitId) =>
      add(gain, "people", (who) => say(gain ? "server.studio.impact.answers" : "server.studio.impact.noAnswers", { who, group: nameOf(unitId) })));

    if (before.unitId !== after.unitId) {
      for (const link of deps.activeLinks()) {
        for (const end of [link.from, link.to]) {
          if (end.kind !== "group" || end.scope === "people") continue;
          // The bot arrives as one more bot of the group, and coordinates none.
          const gain = end.id === after.unitId && end.scope === "bots-all";
          if (!gain && !(end.id === before.unitId && (end.scope === "bots-all" || leaves))) continue;
          linked(gain, link.id);
        }
      }
    }
    return found;
  }

  return function impactOf(viewer: ImpactViewer, move: ImpactMove): Impact {
    const spoken = deps.language?.(viewer.person);
    const say: Say = (key, params) => serverLine(spoken, key, params);
    const was = deps.units();
    const is = "parent" in move && was.has(move.group) ? new Map(was).set(move.group, { ...was.get(move.group)!, parentId: move.parent })
      : "activate" in move && was.has(move.activate) ? new Map(was).set(move.activate, { ...was.get(move.activate)!, assembling: !move.on }) : was;
    const moved = (bot: Bot): Bot => {
      if (!("to" in move) || move.bot !== bot.id) return bot;
      const stays = (bot.unitId ?? null) === move.to;
      return { ...bot, unitId: move.to ?? undefined, unitSubgroups: move.to !== null && (move.subgroups ?? (stays && bot.unitSubgroups === true)) };
    };

    let hidden = false;
    const lines = new Map<string, { effect: Effect; bots: string[] }>();
    /** What each bot gets or loses by the change; undefined for one it does not touch. */
    const touching = (): ((bot: Bot) => Effect[] | undefined) => {
      if ("coordinate" in move) {
        const former = deps.coordinatorOf(move.coordinate) ?? null;
        return (bot) => (former === move.bot || (bot.id !== former && bot.id !== move.bot) ? undefined : coordinating(viewer, bot, move.coordinate, bot.id === move.bot, say));
      }
      if ("work" in move) return (bot) => working(viewer, bot, move, say);
      if ("person" in move) {
        const { person, group, role } = move, then = deps.peopleOf(), roles = new Map(then.get(group));
        if (role) roles.set(person.id, role); else roles.delete(person.id);
        const now = new Map(then).set(group, roles);
        return (bot) => meeting(viewer, bot, person.name, allowed(bot, person.id, was, then), allowed(bot, person.id, was, now), say);
      }
      return (bot) => {
        const touched = "to" in move ? move.bot === bot.id : "activate" in move ? unitLine(was, bot.unitId).includes(move.activate)
          : bot.unitSubgroups === true || unitLine(was, bot.unitId).join() !== unitLine(is, bot.unitId).join();
        return touched ? effects(viewer, bot, moved(bot), was, is, say) : undefined;
      };
    };
    const effectsOn = touching();
    for (const bot of deps.bots()) {
      if (bot.defaultBot || bot.hidden) continue;
      for (const effect of effectsOn(bot) ?? []) {
        if (!effect.readable) {
          hidden = true;
          continue;
        }
        const key = JSON.stringify([effect.gain, effect.family, effect.text("")]);
        const line = lines.get(key) ?? { effect, bots: [] };
        line.bots.push(bot.name);
        lines.set(key, line);
      }
    }
    const sorted = [...lines.values()].sort((a, b) => FAMILIES.indexOf(a.effect.family) - FAMILIES.indexOf(b.effect.family));
    const side = (gain: boolean) => sorted.filter(({ effect }) => effect.gain === gain)
      .map(({ effect: { family, meaning, text }, bots }): ImpactLine => ({ family, meaning, text: text(namesOf(bots, say)) }));
    return { gains: side(true), losses: side(false), hidden, ...("to" in move ? { stays: say("server.studio.impact.stays") } : "parent" in move ? { stays: say("server.studio.impact.staysEach") } : {}) };
  };
}
