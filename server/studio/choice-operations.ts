// What one bot leaves out of what reaches it, an app or a skill, as a family of the Studio's operations (2026-12-27-87).
// Security invariant: leaving out only restricts and asks no yes; taking back asks one, which shows the level and the
// accounts an app returns with, and the whole text of a skill nobody passed on. An undo is only while all is as the change
// left it and shows the same, so it never turns on a text that was not read.
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { z } from "zod";

import { withAppOff, withAppOn, type ConnectorScopes } from "../../shared/connector-scopes.ts";
import { EMAIL_SLUG } from "../../shared/email.ts";
import type { StudioImpactLine } from "../../shared/studio.ts";
import { canonicalToolkitSlug } from "../composio-project.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { archivedSkills } from "../skill-curator/state.ts";
import type { BotRecord } from "../store.ts";
import { StudioRefusal, type FamilyOutcome, type OperationFamily } from "./apply.ts";
import type { StoredOperation } from "./changes.ts";
import type { OperationPath } from "./operations.ts";
import { readsBot } from "./impact.ts";
import { leavesOut } from "./items.ts";
import type { StudioViewer } from "./structure.ts";
import { factOf } from "./touched.ts";

export type AppChoice = Pick<BotRecord, "connectorScopes" | "connectorTools">;
/** "library" is one every bot or the bot's group passes on; "native" comes with the bot's engine; "imported" was brought
 * from this computer for every bot; "own" is the bot's. */
export interface SkillFacts { name: string; kind: "own" | "imported" | "native" | "library"; blocked: boolean; /** Digest of its files. */ stamp: string }

export interface ChoiceFamilyDeps {
  bots(): readonly BotRecord[];
  /** Whether who asks may leave the bot with what `patch` gives back: its floor and managing connections (host/bot-floor.ts).
   * The screen is told as it saves; a change by a bot is asked while it is planned, so that the bot's owner is asked too. */
  opens(viewer: StudioViewer, bot: BotRecord, patch: Partial<BotRecord>): boolean;
  apps: {
    /** Every app a bot here could reach, the company's and each person's. */
    connected(): Promise<readonly string[]>;
    released(botId: string, app: string): boolean;
    /** Each person uses it with their own connection, so there is no account of the company's to pick. */
    eachPersons(app: string): boolean;
    /** `back`: its author puts back a change just made. */
    save(viewer: StudioViewer, bot: BotRecord, next: AppChoice, back?: boolean): void;
  };
  skills: {
    /** Null when the bot has none by this name, or none it may leave out by itself. */
    find(viewer: StudioViewer, bot: BotRecord, name: string): SkillFacts | null;
    /** Null when its files are not the ones that came in. */
    text(viewer: StudioViewer, bot: BotRecord, name: string): string | null;
    /** False when it could not be changed. */
    set(viewer: StudioViewer, bot: BotRecord, skill: SkillFacts, blocked: boolean): boolean;
  };
  language?(person: string): string | undefined;
}

const text = z.string().min(1).max(300);
const appSchema = z.object({ op: z.literal("set_bot_app"), bot: text, app: text, blocked: z.boolean() }).strict();
const skillSchema = z.object({ op: z.literal("set_bot_skill"), bot: text, skill: text, blocked: z.boolean() }).strict();

interface Chosen { scopes: ConnectorScopes | null; tools: NonNullable<AppChoice["connectorTools"]> | null }
/** What undoes, written by this file alone: the schemas above refuse the fields it has more. */
type PutBack =
  | { op: "set_bot_app"; bot: string; app: string; /** What undoing leaves it as. */ blocked: boolean; to: Chosen; now: Chosen }
  | { op: "set_bot_skill"; bot: string; skill: string; to: boolean; stamp: string };
type Asked = z.infer<typeof appSchema> | z.infer<typeof skillSchema> | PutBack;
interface Planned { outcome: FamilyOutcome; write(back?: boolean): void }

const missing = () => new StudioRefusal(404, "missing", "server.studio.refused.missing");
const denied = () => new StudioRefusal(403, "denied", "server.org.failed.denied");
const stale = () => new StudioRefusal(409, "stale", "server.studio.refused.since");
const stored = (undo: PutBack) => undo as unknown as StoredOperation;
const planned = (outcome: Partial<FamilyOutcome> & Pick<FamilyOutcome, "lines">, write: Planned["write"] = () => {}): Planned =>
  ({ outcome: { shown: [], gains: [], losses: [], hidden: false, confirm: false, undoable: true, undo: [], kept: [], ...outcome }, write });
export function choiceFamily({ bots, opens, apps, skills, language }: ChoiceFamilyDeps): OperationFamily {
  const sayTo = (viewer: StudioViewer) => (key: ServerLineKey, params?: Record<string, string | number>) => serverLine(language?.(viewer.person), key, params);
  const botSeen = (viewer: StudioViewer, id: string) => {
    const bot = bots().find((one) => one.id === id);
    if (!bot || !viewer.visible.bot(id)) throw missing();
    return bot;
  };
  /** Who may change each, as the bot's own routes ask it. */
  const forApps = (viewer: StudioViewer, id: string) => {
    const bot = botSeen(viewer, id);
    if (viewer.visible.level(id) !== "edit") throw denied();
    return bot;
  };
  const forSkills = (viewer: StudioViewer, id: string) => {
    const bot = botSeen(viewer, id);
    if (!readsBot(viewer, bot)) throw denied();
    return bot;
  };
  /** As the change keeps it: plain, so that what was read back compares equal. */
  const chosenBy = ({ connectorScopes, connectorTools }: AppChoice): Chosen =>
    JSON.parse(JSON.stringify({ scopes: connectorScopes ?? null, tools: connectorTools ?? null })) as Chosen;
  /** The levels without an app the tool list leaves out: saved with one, it would get its tools back (`grantScopedApps`). */
  const levels = ({ scopes, tools }: Chosen): ConnectorScopes | null => {
    if (!scopes || !tools) return scopes;
    // What the list leaves out is off already: it goes back as it was, like any other.
    return Object.keys(scopes.apps).filter((slug) => !Object.hasOwn(tools, slug)).reduce<ConnectorScopes>((rest, slug) => withAppOff(rest, [], slug), scopes);
  };
  const save = (viewer: StudioViewer, bot: BotRecord, { scopes, tools }: Chosen, back?: boolean) => apps.save(viewer, bot, { connectorScopes: scopes ?? undefined, connectorTools: tools ?? undefined }, back);
  const told = (viewer: StudioViewer, gain: boolean, family: "app" | "skill", name: string, who: string): StudioImpactLine =>
    ({ family, meaning: "granted", text: sayTo(viewer)(gain ? "server.studio.impact.gain" : "server.studio.impact.loss", { who, what: sayTo(viewer)(`server.studio.impact.${family}`, { name }) }) });

  /** With what an app is on: its level and its accounts. */
  function returnsWith(viewer: StudioViewer, scopes: ConnectorScopes | null, app: string, who: string): string[] {
    const say = sayTo(viewer), accounts = scopes?.accounts?.[app];
    return [
      say(scopes?.apps[app] === "read" ? "server.studio.apps.read" : "server.studio.apps.write", { who }),
      accounts?.length === 0 ? say("server.studio.apps.noAccount", { who }) : accounts ? say("server.studio.apps.accounts", { count: accounts.length }) : say("server.studio.apps.everyAccount"),
    ];
  }

  function choosingApp(viewer: StudioViewer, asked: z.infer<typeof appSchema>, connected: readonly string[], via: OperationPath): Planned {
    const say = sayTo(viewer), bot = forApps(viewer, asked.bot), app = canonicalToolkitSlug(asked.app), { blocked } = asked;
    const known = [...new Set([...connected, EMAIL_SLUG])];
    if (!known.some((slug) => canonicalToolkitSlug(slug) === app) || (app !== EMAIL_SLUG && !apps.released(bot.id, app))) throw missing();
    const what = say("server.studio.impact.app", { name: app }), who = bot.name;
    const line = say(blocked ? "server.studio.servers.blocked" : "server.studio.servers.unblocked", { who, what });
    if (leavesOut(bot, "app", app) === blocked) return planned({ lines: [line] });
    if (bot.composio === false) throw new StudioRefusal(409, "apps-off", "server.studio.refused.appsOff");
    const now = chosenBy(bot), lines = [line], { tools } = now, scopes = levels(now);
    let to: Chosen;
    if (blocked) {
      // No list is every app. The first one left out makes it a list, and never with an app the tool list leaves out.
      to = { scopes: withAppOff(scopes ?? undefined, tools ? Object.keys(tools) : known, app), tools };
      if (!scopes && !tools) lines.push(say("server.studio.apps.listed", { who }));
    } else {
      // Out of the tool list of a bot nobody limited: it had never been on, and the others stay as they are.
      const listed = scopes ?? { apps: Object.fromEntries(Object.keys(tools ?? {}).map((slug) => [slug, "write" as const])) };
      let next = Object.hasOwn(listed.apps, app) ? listed : withAppOn(listed, app);
      // Security: with nothing known of before, which accounts it had is not known either. Nobody is there to pick them, so
      // it is on in none, and who edits the bot picks them on its page.
      if (next !== listed && !Object.hasOwn(listed.off ?? {}, app) && app !== EMAIL_SLUG && !apps.eachPersons(app)) next = { ...next, accounts: { ...next.accounts, [app]: [] } };
      to = { scopes: next, tools: tools && !Object.hasOwn(tools, app) ? { ...tools, [app]: { tools: "*" } } : tools };
      lines.push(...returnsWith(viewer, next, app, who));
      if (via === "bot" && !opens(viewer, bot, { connectorScopes: to.scopes ?? undefined, connectorTools: to.tools ?? undefined })) throw denied();
    }
    const impact = [told(viewer, !blocked, "app", app, who)];
    return planned({
      lines, confirm: !blocked, ...(blocked ? { losses: impact } : { gains: impact }),
      undo: [stored({ op: "set_bot_app", bot: bot.id, app, blocked: !blocked, to: { scopes, tools }, now: to })], kept: [{ op: "set_bot_app", bot: bot.id, app, blocked }],
    }, () => save(viewer, bot, to));
  }

  /** Switching one on does not restore it (2026-12-27-92): said where it is switched on. */
  const staysArchived = (viewer: StudioViewer, bot: BotRecord, skill: SkillFacts, blocked: boolean): string[] =>
    !blocked && skill.kind === "own" && Object.hasOwn(archivedSkills(bot.id), skill.name) ? [sayTo(viewer)("server.studio.skills.archivedStays")] : [];

  function choosingSkill(viewer: StudioViewer, { bot: id, skill: name, blocked }: z.infer<typeof skillSchema>): Planned {
    const say = sayTo(viewer), bot = forSkills(viewer, id), skill = skills.find(viewer, bot, name);
    if (!skill) throw missing();
    const line = say(blocked ? "server.studio.skills.blocked" : "server.studio.skills.unblocked", { who: bot.name, name });
    if (skill.blocked === blocked) return planned({ lines: [line] });
    // The library's was read when it was approved, and the engine's is not kept here.
    const reads = !blocked && (skill.kind === "own" || skill.kind === "imported"), shown = reads ? skills.text(viewer, bot, name) : null;
    if (reads && !shown) throw new StudioRefusal(409, "unread", "server.studio.refused.unread");
    const impact = [told(viewer, !blocked, "skill", name, bot.name)];
    return planned({
      lines: [line, ...staysArchived(viewer, bot, skill, blocked)], shown: shown ? [shown] : [], confirm: !blocked, ...(blocked ? { losses: impact } : { gains: impact }),
      undo: [stored({ op: "set_bot_skill", bot: id, skill: name, to: !blocked, stamp: skill.stamp })], kept: [{ op: "set_bot_skill", bot: id, skill: name, blocked }],
    }, () => { if (!skills.set(viewer, bot, skill, blocked)) throw stale(); });
  }

  function puttingBack(viewer: StudioViewer, asked: PutBack): Planned {
    const say = sayTo(viewer);
    if (asked.op === "set_bot_app") {
      const bot = forApps(viewer, asked.bot);
      if (!isDeepStrictEqual(chosenBy(bot), asked.now)) throw stale();
      const { app, blocked, to } = asked, who = bot.name, what = say("server.studio.impact.app", { name: app }), impact = [told(viewer, !blocked, "app", app, who)];
      return planned({
        lines: [
          say(blocked ? "server.studio.servers.blocked" : "server.studio.servers.unblocked", { who, what }), ...(blocked ? [] : returnsWith(viewer, to.scopes, app, who)),
          // No list again is every app.
          ...(!to.scopes && !to.tools ? [say("server.studio.apps.unlisted", { who })] : []),
        ],
        confirm: !blocked, ...(blocked ? { losses: impact } : { gains: impact }),
      }, (back) => save(viewer, bot, to, back));
    }
    const bot = forSkills(viewer, asked.bot), skill = skills.find(viewer, bot, asked.skill);
    if (!skill || skill.blocked === asked.to || skill.stamp !== asked.stamp) throw stale();
    const { to: blocked, skill: name } = asked, reads = !blocked && (skill.kind === "own" || skill.kind === "imported"), shown = reads ? skills.text(viewer, bot, name) : null;
    if (reads && !shown) throw new StudioRefusal(409, "unread", "server.studio.refused.unread");
    const impact = [told(viewer, !blocked, "skill", name, bot.name)];
    return planned({
      lines: [say(blocked ? "server.studio.skills.blocked" : "server.studio.skills.unblocked", { who: bot.name, name }), ...staysArchived(viewer, bot, skill, blocked)], shown: shown ? [shown] : [], confirm: !blocked, ...(blocked ? { losses: impact } : { gains: impact }),
    }, () => { if (!skills.set(viewer, bot, skill, asked.to)) throw stale(); });
  }

  /** The apps each asked operation was rehearsed with: the run then waits for nothing, so that nothing changes between
   * the yes being checked and the writing. */
  const read = new WeakMap<object, readonly string[]>();
  async function connected(asked: Asked): Promise<readonly string[]> {
    if (asked.op !== "set_bot_app" || "to" in asked) return [];
    const known = read.get(asked) ?? await apps.connected().catch((error: unknown) => {
      console.error("the connected apps could not be read:", error);
      throw new StudioRefusal(502, "unreachable", "server.studio.refused.unreachable");
    });
    read.set(asked, known);
    return known;
  }
  const plan = (viewer: StudioViewer, asked: Asked, known: readonly string[], via: OperationPath): Planned =>
    ("to" in asked ? puttingBack(viewer, asked) : asked.op === "set_bot_app" ? choosingApp(viewer, asked, known, via) : choosingSkill(viewer, asked));

  return {
    name: "choices",
    operations: { set_bot_app: { paths: ["screen", "bot"], input: appSchema, alone: true, touches: ({ bot }) => [`bot:${bot}.apps`], givenBackBy: ({ blocked }) => (blocked === true ? "connectors.manage" : null) }, set_bot_skill: { paths: ["screen", "bot"], input: skillSchema, alone: true, touches: ({ bot, skill }) => [`bot:${bot}.skill:${skill}`] } },
    valueOf(key, viewer) {
      const at = factOf(key), bot = at && bots().find((one) => one.id === at.id);
      if (!at || !bot) return null;
      if (at.fact === "apps") return chosenBy(bot);
      const skill = at.fact.startsWith("skill:") ? skills.find(viewer, bot, at.fact.slice("skill:".length)) : null;
      return skill && { blocked: skill.blocked, stamp: skill.stamp };
    },
    async rehearse(viewer, [one], via) {
      const asked = one as Asked;
      if (asked.op === "set_bot_app") forApps(viewer, asked.bot);
      return plan(viewer, asked, await connected(asked), via).outcome;
    },
    async run(viewer, [one], { expect, record, back }, via) {
      // Nothing is awaited once what it needs was read: the owner's bound is asked by how far a run gets at once (apply.ts).
      const asked = one as Asked, known = read.get(asked) ?? (asked.op !== "set_bot_app" || "to" in asked ? [] : await connected(asked)), { outcome, write } = plan(viewer, asked, known, via);
      expect(outcome);
      write(back);
      record(outcome);
    },
  };
}

/** What tells one version of a skill's files from another. */
export const skillStamp = (...parts: readonly (string | undefined)[]): string => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
