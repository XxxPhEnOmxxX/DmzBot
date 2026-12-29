// What moving a bot or a group gives and takes (2026-12-27-85), told before the move: the resources, skills, computer,
// context and pause that come from the groups, the coordination, the links between groups, and whose people talk to the
// bot. Security invariant (P4): an effect whose name the mover cannot read elsewhere leaves only `hidden`, never what it
// is, how many there are nor whose; and people are said by their group.
import type { AgentLink } from "../../shared/agent-link.ts";
import { botOwner, type OwnedBot } from "../../shared/bot-owner.ts";
import type { StudioImpactLine, StudioMeaning } from "../../shared/studio.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import type { ResourceGrants } from "../identity/resource-grants.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { unitLine } from "../unit-grants.ts";

/** Who moves: `person` is their key. */
export interface ImpactViewer { person: string; auth: RequestAuth; visible: Pick<VisibleSet, "bot" | "responsibleFor"> }

export type ImpactBot = OwnedBot & { id: string; name: string; unitId?: string; unitSubgroups?: boolean; hidden?: boolean };
type Units = ReadonlyMap<string, { name: string; parentId: string | null; archived: boolean; defaultLevel: "view" | "chat"; assembling?: boolean }>;

export interface ImpactDeps<Bot extends ImpactBot = ImpactBot> {
  units(): Units;
  bots(): readonly Bot[];
  coordinatorOf(unitId: string): string | undefined;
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
  | { activate: string; on: boolean };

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

const FAMILIES = ["mcp", "app", "skill", "computer", "context", "pause", "assembling", "coordination", "people", "link"];
/** How many bots a line names. */
const NAMED = 5;

const RESOURCE = { mcp: "server.studio.impact.mcp", app: "server.studio.impact.app" } as const;
const TALK = {
  chat: { gain: "server.studio.impact.peopleChat", loss: "server.studio.impact.peopleNoChat" },
  view: { gain: "server.studio.impact.peopleView", loss: "server.studio.impact.peopleNoView" },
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

  /** Everything the move changes for one bot, readable by the viewer or not. */
  function effects(viewer: ImpactViewer, before: Bot, after: Bot, was: Units, is: Units, say: Say): Effect[] {
    const found: Effect[] = [];
    const nameOf = (unitId: string) => is.get(unitId)?.name ?? "";
    const told = readsBot(viewer, before);
    const add = (gain: boolean, family: string, text: Effect["text"], readable = true, meaning: StudioMeaning = "granted") =>
      void found.push({ gain, family, meaning, readable: told && readable, text });
    const applies = (gain: boolean, family: string, what: string, readable?: boolean) =>
      add(gain, family, (who) => say(gain ? "server.studio.impact.gain" : "server.studio.impact.loss", { who, what }), readable);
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
          const ends = deps.seenLink(viewer, link.id);
          applies(gain, "link", ends ? say("server.studio.impact.link", ends) : "", ends !== null);
        }
      }
    }
    return found;
  }

  return function impactOf(viewer: ImpactViewer, move: ImpactMove): Impact {
    const spoken = deps.language?.(viewer.person);
    const say: Say = (key, params) => serverLine(spoken, key, params);
    const was = deps.units();
    const is = "group" in move && was.has(move.group) ? new Map(was).set(move.group, { ...was.get(move.group)!, parentId: move.parent })
      : "activate" in move && was.has(move.activate) ? new Map(was).set(move.activate, { ...was.get(move.activate)!, assembling: !move.on }) : was;
    const moved = (bot: Bot): Bot => {
      if (!("bot" in move) || move.bot !== bot.id) return bot;
      const stays = (bot.unitId ?? null) === move.to;
      return { ...bot, unitId: move.to ?? undefined, unitSubgroups: move.to !== null && (move.subgroups ?? (stays && bot.unitSubgroups === true)) };
    };

    let hidden = false;
    const lines = new Map<string, { effect: Effect; bots: string[] }>();
    for (const bot of deps.bots()) {
      if (bot.defaultBot || bot.hidden) continue;
      const touched = "bot" in move ? move.bot === bot.id : "activate" in move ? unitLine(was, bot.unitId).includes(move.activate)
        : bot.unitSubgroups === true || unitLine(was, bot.unitId).join() !== unitLine(is, bot.unitId).join();
      if (!touched) continue;
      for (const effect of effects(viewer, bot, moved(bot), was, is, say)) {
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
    return { gains: side(true), losses: side(false), hidden, ...("activate" in move ? {} : { stays: say("server.studio.impact.stays") }) };
  };
}
