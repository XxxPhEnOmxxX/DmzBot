// What is connected to a bot, as a family of the Studio's operations (2026-12-27-89): the only way an id gets in or out of
// `connections` once the bot exists. Security invariant: each item is asked of who asks, in the preview and again as it is
// written, and one refused refuses the call. Connecting gives, so it asks a yes; disconnecting only takes. A limit of the
// bot stays where it is and wins, but for two: who manages the bot, connecting an item, opens again the limit in its floor
// for that item; and `opens`, which asks to switch the item on in the bot as well. Which, is told before the yes and after.
import { isDeepStrictEqual } from "node:util";

import { z } from "zod";

import { CAPABILITIES } from "../../shared/capabilities.ts";
import { CONNECTION_IDS, connectionsOf, isConnectableSkill, type ConnectionId } from "../../shared/connections.ts";
import type { StudioImpactLine } from "../../shared/studio.ts";
import { isToolGroup, type ToolGroup } from "../../shared/tool-groups.ts";
import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import { closedByManager, mayConnect, setsItsFloor, type Connecting } from "../host/may-connect.ts";
import type { ProfileOff } from "../never-wider.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import { may } from "../request-auth.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { BotRecord } from "../store.ts";
import { StudioRefusal, type FamilyOutcome, type OperationFamily } from "./apply.ts";
import type { StoredOperation } from "./changes.ts";
import type { StudioViewer } from "./structure.ts";
import { factOf } from "./touched.ts";

/** What a person reads for each. */
export const ITEM_NAME = {
  data: "server.studio.connection.item.data",
  pages: "server.studio.connection.item.pages",
  automations: "server.studio.connection.item.automations",
  teamwork: "server.studio.connection.item.teamwork",
  "skill-authoring": "server.studio.connection.item.skill-authoring",
  setup: "server.studio.connection.item.setup",
  credentials: "server.studio.connection.item.credentials",
  images: "server.studio.connection.item.images",
  voice: "server.studio.connection.item.voice",
  email: "server.studio.connection.item.email",
  research: "server.studio.connection.item.research",
  files: "server.studio.connection.item.files",
  web: "server.studio.connection.item.web",
  subagents: "server.studio.connection.item.subagents",
  browser: "server.studio.connection.item.browser",
  computer: "server.studio.connection.item.computer",
  "dmzbot-docs": "server.studio.connection.item.dmzbot-docs",
  "social-posts": "server.studio.connection.item.social-posts",
} as const satisfies Record<ConnectionId, string>;

/** What the two operations write. */
export type ConnectionPatch = Partial<Pick<BotRecord, "connections" | "toolsOff" | "toolsOn" | "browser">>;

export interface ConnectionFamilyDeps {
  bots(): readonly BotRecord[];
  profileOff: ProfileOff;
  /** Whether they answer for the bot through its group. */
  responds(person: string, botId: string): boolean;
  /** `back`: its author puts back a change just made. */
  save(viewer: StudioViewer, bot: BotRecord, patch: ConnectionPatch, back?: boolean): void;
  /** Someone asked for what they may not do. */
  denied(viewer: StudioViewer, bot: BotRecord, items: readonly ConnectionId[]): void;
  language?(person: string): string | undefined;
}

const items = z.array(z.enum(CONNECTION_IDS as [ConnectionId, ...ConnectionId[]])).min(1).refine((list) => new Set(list).size === list.length);
const shape = { bot: z.string().min(1).max(300), items };
/** `opens`: what closes the item in the bot itself goes too, as who edits it could switch it on. */
const connectSchema = z.object({ op: z.literal("connect_bot"), ...shape, opens: z.literal(true).optional() }).strict();
const disconnectSchema = z.object({ op: z.literal("disconnect_bot"), ...shape }).strict();

/** The four fields a change may move, plain, so that what was kept compares equal; null for one that is not there. */
type Kept = { [Field in keyof Required<ConnectionPatch>]: NonNullable<ConnectionPatch[Field]> | null };
/** What undoes, written by this file alone: the schemas above refuse the fields it has more. */
type PutBack = { op: "connect_bot" | "disconnect_bot"; bot: string; items: ConnectionId[]; to: Kept; now: Kept };
type Asked = z.infer<typeof connectSchema> | z.infer<typeof disconnectSchema> | PutBack;
interface Planned { bot: BotRecord; outcome: FamilyOutcome; patch: ConnectionPatch | null }

const missing = () => new StudioRefusal(404, "missing", "server.studio.refused.missing");
const kept = ({ connections, toolsOff, toolsOn, browser }: BotRecord): Kept =>
  structuredClone({ connections: connections ?? null, toolsOff: toolsOff ?? null, toolsOn: toolsOn ?? null, browser: browser ?? null });

/** Whether the switch for `item`, in the bot itself, is off. */
const switchedOff = (bot: BotRecord, item: ConnectionId): boolean => (item === "browser" ? bot.browser === false : (bot.toolsOff as readonly string[] | undefined)?.includes(item) === true);

/** Which limit of the bot closes `item` though it is connected, by its line; null when none does. */
export function stillOff(bot: BotRecord, item: ConnectionId, profileOff: ProfileOff): ServerLineKey | null {
  if (item === "computer" || isConnectableSkill(item)) return null;
  if (switchedOff(bot, item)) return "server.studio.connection.off.switch";
  if (item === "browser") return canUseMcpServer(bot.toolScope, "browser") ? null : "server.studio.connection.off.selection";
  if (item === "research" && bot.xResearch === false) return "server.studio.connection.off.permission";
  if (profileOff(bot).includes(item) && !bot.toolsOn?.includes(item)) return "server.studio.connection.off.profile";
  const { tools, servers = [], natives = [] } = CAPABILITIES[item];
  const some = tools.some((name) => allowsTool(bot.toolScope, { kind: "mcp", server: "agents", name })) || servers.some((server) => canUseMcpServer(bot.toolScope, server))
    || natives.some((name) => allowsTool(bot.toolScope, { kind: "native", name }));
  return some ? null : "server.studio.connection.off.selection";
}

export function connectionFamily({ bots, profileOff, responds, save, denied, language }: ConnectionFamilyDeps): OperationFamily {
  const sayTo = (viewer: StudioViewer) => (key: ServerLineKey, params?: Record<string, string>) => serverLine(language?.(viewer.person), key, params);
  const named = (viewer: StudioViewer, item: ConnectionId) => sayTo(viewer)(ITEM_NAME[item]);
  const seen = (viewer: StudioViewer, id: string): BotRecord => {
    const bot = bots().find((one) => one.id === id);
    if (!bot || !viewer.visible.bot(id)) throw missing();
    return bot;
  };
  const standing = ({ person, auth, visible }: StudioViewer, bot: BotRecord): Connecting =>
    ({ person, holds: (permission) => may(auth, permission), edits: visible.level(bot.id) === "edit", responds: responds(person, bot.id) });

  /** Throws for the first item they may not. */
  function allowed(viewer: StudioViewer, bot: BotRecord, op: Asked["op"], asked: readonly ConnectionId[]): void {
    const who = standing(viewer, bot);
    for (const item of asked) {
      const answer = mayConnect(who, bot, item, profileOff);
      if (answer.ok || (op === "disconnect_bot" && who.edits)) continue;
      denied(viewer, bot, [item]);
      const line: ServerLineKey = op === "disconnect_bot" ? "server.studio.connection.refused.disconnect"
        : answer.because === "manager-limit" ? "server.studio.connection.refused.managerLimit"
          : answer.because === "computer" ? "server.studio.connection.refused.computer" : "server.studio.connection.refused.connect";
      throw new StudioRefusal(403, "denied", line, undefined, { what: named(viewer, item), who: bot.name });
    }
  }

  const told = (viewer: StudioViewer, connects: boolean, bot: BotRecord, changed: readonly ConnectionId[]): Pick<FamilyOutcome, "gains" | "losses"> => {
    const lines = changed.map((item): StudioImpactLine =>
      ({ family: "capability", meaning: "assigned", text: sayTo(viewer)(connects ? "server.studio.impact.gain" : "server.studio.impact.loss", { who: bot.name, what: named(viewer, item) }) }));
    return connects ? { gains: lines, losses: [] } : { gains: [], losses: lines };
  };
  /** Whether the bot's profile leaves `item` out, with no exception made for it. */
  const leftOut = (bot: BotRecord, item: ConnectionId): boolean => isToolGroup(item) && profileOff(bot).includes(item) && !bot.toolsOn?.includes(item);
  /** The limits of `changed` that are there before and not after, each in words. */
  const reopened = (viewer: StudioViewer, bot: BotRecord, after: BotRecord, changed: readonly ConnectionId[]): string[] => changed.flatMap((item) => {
    const params = { who: bot.name, what: named(viewer, item) };
    const say = sayTo(viewer), floor = closedByManager(bot, item, profileOff);
    return [
      ...(switchedOff(bot, item) && !switchedOff(after, item) ? [floor.includes("switch") ? say("server.studio.connection.reopens.switch", params) : say("server.studio.connection.reopens.own", params)] : []),
      ...(leftOut(bot, item) && !leftOut(after, item) ? [floor.includes("profile") ? say("server.studio.connection.reopens.profile", params) : say("server.studio.connection.reopens.ownProfile", params)] : []),
    ];
  });
  const outcomeOf = (viewer: StudioViewer, connects: boolean, bot: BotRecord, changed: readonly ConnectionId[], after: BotRecord): FamilyOutcome => {
    const say = sayTo(viewer), params = { who: bot.name, what: changed.map((item) => named(viewer, item)).join(", ") };
    const off = connects ? changed.flatMap((item) => { const line = stillOff(after, item, profileOff); return line ? [say(line, { who: bot.name, what: named(viewer, item) })] : []; }) : [];
    const opens = connects ? reopened(viewer, bot, after, changed) : [];
    return { ...(opens.length ? { notices: opens } : {}), lines: [say(connects ? "server.studio.connection.connected" : "server.studio.connection.disconnected", params), ...opens, ...off, say("server.studio.connection.applies")], shown: [], ...told(viewer, connects, bot, changed), hidden: false, confirm: connects, undoable: true, undo: [], kept: [] };
  };

  function choosing(viewer: StudioViewer, asked: Exclude<Asked, PutBack>): Planned {
    const bot = seen(viewer, asked.bot), connects = asked.op === "connect_bot", has = connectionsOf(bot), who = standing(viewer, bot);
    allowed(viewer, bot, asked.op, asked.items);
    /** Security: the limit in the floor, only by who the floor moves back for; the bot's own, when that was asked: `allowed`
     * has refused by now whoever would go past the floor. */
    const opens = (item: ConnectionId, by: "switch" | "profile") => asked.op === "connect_bot"
      && ((setsItsFloor(who, bot) && closedByManager(bot, item, profileOff).includes(by)) || (asked.opens === true && (by === "switch" ? switchedOff(bot, item) : leftOut(bot, item))));
    const moved = asked.items.filter((item) => has.includes(item) !== connects || opens(item, "switch") || opens(item, "profile"));
    if (!moved.length) {
      const outcome = outcomeOf(viewer, connects, bot, asked.items, bot);
      return { bot, patch: null, outcome: { ...outcome, lines: outcome.lines.slice(0, -1), gains: [], losses: [], confirm: false } };
    }
    /** A built-in skill is not one of them, so who manages a bot sets no floor on it: it is text, and gives no tool nor access. */
    const groups = moved.filter((item): item is ConnectionId & ToolGroup => isToolGroup(item));
    const patch: ConnectionPatch = { connections: CONNECTION_IDS.filter((id) => (moved.includes(id) ? connects : has.includes(id))) };
    if (connects) {
      // The floor moves back as the limit does (manager-limits.ts).
      const switched = groups.filter((item) => opens(item, "switch") && switchedOff(bot, item)), byProfile = groups.filter((item) => opens(item, "profile") && leftOut(bot, item));
      if (switched.length) patch.toolsOff = bot.toolsOff!.filter((one) => !switched.includes(one as typeof switched[number]));
      if (byProfile.length) patch.toolsOn = [...(bot.toolsOn ?? []), ...byProfile];
      if (moved.includes("browser") && opens("browser", "switch") && switchedOff(bot, "browser")) patch.browser = undefined;
    } else if (setsItsFloor(who, bot) && botOwner(bot) !== viewer.person) {
      // Without the limit, its owner would connect it again right away.
      if (groups.length) patch.toolsOff = [...new Set([...(bot.toolsOff ?? []), ...groups])];
      if (moved.includes("browser")) patch.browser = false;
    }
    const after = { ...bot, ...patch } as BotRecord, back = connects ? "disconnect_bot" as const : "connect_bot" as const;
    const undo: PutBack = { op: back, bot: bot.id, items: moved, to: kept(bot), now: kept(after) };
    return { bot, patch, outcome: { ...outcomeOf(viewer, connects, bot, moved, after), undo: [undo as unknown as StoredOperation], kept: [{ op: asked.op, bot: bot.id, items: moved }] } };
  }

  /** `strict`: the ask of who connects, which its author's own undo, right after, does without. */
  function puttingBack(viewer: StudioViewer, asked: PutBack, strict: boolean): Planned {
    const bot = seen(viewer, asked.bot), connects = asked.op === "connect_bot";
    // The floor holds even its author's own undo.
    allowed(viewer, bot, strict || (connects && !setsItsFloor(standing(viewer, bot), bot) && asked.items.some((item) => closedByManager(bot, item, profileOff).length)) ? asked.op : "disconnect_bot", asked.items);
    if (!isDeepStrictEqual(kept(bot), asked.now)) throw new StudioRefusal(409, "stale", "server.studio.refused.since");
    const { connections, toolsOff, toolsOn, browser } = asked.to;
    const patch: ConnectionPatch = { connections: connections ?? undefined, toolsOff: toolsOff ?? undefined, toolsOn: toolsOn ?? undefined, browser: browser ?? undefined };
    return { bot, patch, outcome: outcomeOf(viewer, connects, bot, asked.items, { ...bot, ...patch } as BotRecord) };
  }
  const plan = (viewer: StudioViewer, one: unknown, strict: boolean): Planned => {
    const asked = one as Asked;
    return "to" in asked ? puttingBack(viewer, asked, strict) : choosing(viewer, asked);
  };

  const rules = { paths: ["screen"], alone: true, touches: ({ bot }: StoredOperation) => [`bot:${bot}.connections`] } as const;
  return {
    name: "connections",
    operations: { connect_bot: { ...rules, input: connectSchema }, disconnect_bot: { ...rules, input: disconnectSchema } },
    valueOf(key) {
      const at = factOf(key), bot = at?.fact === "connections" && bots().find((one) => one.id === at.id);
      return bot ? kept(bot) : null;
    },
    rehearse: (viewer, [one]) => plan(viewer, one, false).outcome,
    run(viewer, [one], { expect, record, back }) {
      const { bot, outcome, patch } = plan(viewer, one, !back);
      expect(outcome);
      if (patch) save(viewer, bot, patch, back);
      record(outcome);
    },
  };
}
