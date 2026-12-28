// What one bot leaves out of what reaches it, an app or a skill, as a family of the Studio's operations (2026-12-27-87).
// Security invariant: leaving out only restricts and asks no yes; taking back asks one, which shows the level and the
// accounts an app returns with, and the whole text of a skill nobody passed on. An undo is only while all is as the change
// left it, so it never turns on a text that was not read.
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { z } from "zod";

import type { ConnectorScope, ConnectorScopes } from "../../shared/connector-scopes.ts";
import { EMAIL_SLUG } from "../../shared/email.ts";
import type { StudioImpactLine } from "../../shared/studio.ts";
import { canonicalToolkitSlug } from "../composio-project.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { BotRecord } from "../store.ts";
import { StudioRefusal, type FamilyOutcome, type OperationFamily } from "./apply.ts";
import type { StoredOperation } from "./changes.ts";
import { readsBot } from "./impact.ts";
import { leavesOut } from "./items.ts";
import type { StudioViewer } from "./structure.ts";

export type AppChoice = Pick<BotRecord, "connectorScopes" | "connectorTools">;
/** "library" is one every bot or the bot's group passes on; "native" comes with the bot's engine; "imported" was brought
 * from this computer for every bot; "own" is the bot's. */
export interface SkillFacts { name: string; kind: "own" | "imported" | "native" | "library"; blocked: boolean; /** Digest of its files. */ stamp: string }

export interface ChoiceFamilyDeps {
  bots(): readonly BotRecord[];
  apps: {
    /** Every app a bot here could reach, the company's and each person's. */
    connected(): Promise<readonly string[]>;
    released(botId: string, app: string): boolean;
    /** What undoes the last standing change that has all of `asked`. */
    last(asked: Readonly<Record<string, string | boolean>>): StoredOperation[] | null;
    save(viewer: StudioViewer, bot: BotRecord, next: AppChoice): void;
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
  | { op: "set_bot_app"; bot: string; to: Chosen; now: Chosen }
  | { op: "set_bot_skill"; bot: string; skill: string; to: boolean; stamp: string };
type Asked = z.infer<typeof appSchema> | z.infer<typeof skillSchema> | PutBack;
interface Planned { outcome: FamilyOutcome; write(): void }

const missing = () => new StudioRefusal(404, "missing", "server.studio.refused.missing");
const denied = () => new StudioRefusal(403, "denied", "server.org.failed.denied");
const stale = () => new StudioRefusal(409, "stale", "server.studio.refused.since");
const stored = (undo: PutBack) => undo as unknown as StoredOperation;
const planned = (outcome: Partial<FamilyOutcome> & Pick<FamilyOutcome, "lines">, write: () => void = () => {}): Planned =>
  ({ outcome: { shown: [], gains: [], losses: [], hidden: false, confirm: false, undoable: true, undo: [], kept: [], ...outcome }, write });
const without = <T>(record: Readonly<Record<string, T>>, app: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([slug]) => canonicalToolkitSlug(slug) !== app));
const scoped = (apps: ConnectorScopes["apps"], accounts: Record<string, string[]>): ConnectorScopes => (Object.keys(accounts).length ? { apps, accounts } : { apps });

export function choiceFamily({ bots, apps, skills, language }: ChoiceFamilyDeps): OperationFamily {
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
    const kept = <T>(record: Record<string, T> = {}) => Object.fromEntries(Object.entries(record).filter(([slug]) => Object.hasOwn(tools, slug)));
    return scoped(kept(scopes.apps), kept(scopes.accounts));
  };
  const save = (viewer: StudioViewer, bot: BotRecord, { scopes, tools }: Chosen) => apps.save(viewer, bot, { connectorScopes: scopes ?? undefined, connectorTools: tools ?? undefined });
  const told = (viewer: StudioViewer, gain: boolean, family: "app" | "skill", name: string, who: string): StudioImpactLine =>
    ({ family, meaning: "granted", text: sayTo(viewer)(gain ? "server.studio.impact.gain" : "server.studio.impact.loss", { who, what: sayTo(viewer)(`server.studio.impact.${family}`, { name }) }) });

  /** The level and the accounts an app had when it was last left out here. */
  function before(botId: string, app: string): { level: ConnectorScope; accounts?: string[] } {
    const undo = apps.last({ op: "set_bot_app", bot: botId, app, blocked: true })?.[0] as Extract<PutBack, { op: "set_bot_app" }> | undefined;
    const had = undo?.to.scopes;
    return { level: had?.apps[app] ?? "write", ...(had?.accounts?.[app] ? { accounts: had.accounts[app] } : {}) };
  }

  function choosingApp(viewer: StudioViewer, asked: z.infer<typeof appSchema>, connected: readonly string[]): Planned {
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
      const others = scopes?.apps ?? Object.fromEntries((tools ? Object.keys(tools) : known).map((slug) => [slug, "write" as const]));
      to = { scopes: scoped(without(others, app), without(scopes?.accounts ?? {}, app)), tools };
      if (!scopes && !tools) lines.push(say("server.studio.apps.listed", { who }));
    } else {
      const had = before(bot.id, app), off = scopes !== null && !Object.hasOwn(scopes.apps, app);
      const level = off ? had.level : scopes?.apps[app] ?? "write", accounts = off ? had.accounts : scopes?.accounts?.[app];
      to = {
        scopes: off ? scoped({ ...scopes.apps, [app]: level }, { ...scopes.accounts, ...(accounts ? { [app]: accounts } : {}) }) : scopes,
        tools: tools && !Object.hasOwn(tools, app) ? { ...tools, [app]: { tools: "*" } } : tools,
      };
      lines.push(say(level === "read" ? "server.studio.apps.read" : "server.studio.apps.write", { who }));
      if (accounts) lines.push(say("server.studio.apps.accounts", { count: accounts.length }));
    }
    const impact = [told(viewer, !blocked, "app", app, who)];
    return planned({
      lines, confirm: !blocked, ...(blocked ? { losses: impact } : { gains: impact }),
      undo: [stored({ op: "set_bot_app", bot: bot.id, to: { scopes, tools }, now: to })], kept: [{ op: "set_bot_app", bot: bot.id, app, blocked }],
    }, () => save(viewer, bot, to));
  }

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
      lines: [line], shown: shown ? [shown] : [], confirm: !blocked, ...(blocked ? { losses: impact } : { gains: impact }),
      undo: [stored({ op: "set_bot_skill", bot: id, skill: name, to: !blocked, stamp: skill.stamp })], kept: [{ op: "set_bot_skill", bot: id, skill: name, blocked }],
    }, () => { if (!skills.set(viewer, bot, skill, blocked)) throw stale(); });
  }

  function puttingBack(viewer: StudioViewer, asked: PutBack): Planned {
    if (asked.op === "set_bot_app") {
      const bot = forApps(viewer, asked.bot);
      if (!isDeepStrictEqual(chosenBy(bot), asked.now)) throw stale();
      return planned({ lines: [] }, () => save(viewer, bot, asked.to));
    }
    const bot = forSkills(viewer, asked.bot), skill = skills.find(viewer, bot, asked.skill);
    if (!skill || skill.blocked === asked.to || skill.stamp !== asked.stamp) throw stale();
    return planned({ lines: [] }, () => { if (!skills.set(viewer, bot, skill, asked.to)) throw stale(); });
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
  const plan = (viewer: StudioViewer, asked: Asked, known: readonly string[]): Planned =>
    ("to" in asked ? puttingBack(viewer, asked) : asked.op === "set_bot_app" ? choosingApp(viewer, asked, known) : choosingSkill(viewer, asked));

  return {
    operations: { set_bot_app: { paths: ["screen"], input: appSchema, alone: true }, set_bot_skill: { paths: ["screen"], input: skillSchema, alone: true } },
    async rehearse(viewer, [one]) {
      const asked = one as Asked;
      if (asked.op === "set_bot_app") forApps(viewer, asked.bot);
      return plan(viewer, asked, await connected(asked)).outcome;
    },
    async run(viewer, [one], record) {
      const asked = one as Asked, known = read.get(asked) ?? await connected(asked), { outcome, write } = plan(viewer, asked, known);
      write();
      record(outcome);
    },
  };
}

/** What tells one version of a skill's files from another. */
export const skillStamp = (...parts: readonly (string | undefined)[]): string => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
