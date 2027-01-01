// The Studio's operations outside the structure (2026-12-27-85): who has a resource of the company, which tools a bot
// leaves out, and the pauses. Each is kept in a place of its own, so each goes alone in its call.
// Security invariant: leaving a tool out only restricts, and taking it back gives nothing that was not released (Q11);
// what is undone is put back only while everything is as the change left it, and after a yes when that gives something.
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { z } from "zod";

import type { ResourceKey } from "../../shared/resource-grants.ts";
import { parseNodeId, STUDIO_ROOT, type StudioImpactLine, type StudioMeaning } from "../../shared/studio.ts";
import { botServerTarget } from "../mcp-bot-rules.ts";
import { mcpServerServes } from "../mcp-registry.ts";
import { may } from "../request-auth.ts";
import type { ReleaseState, ResourceRelease } from "../resource-release.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { unitLine } from "../unit-grants.ts";
import { StudioRefusal, type FamilyOutcome, type OperationFamily } from "./apply.ts";
import type { StoredOperation } from "./changes.ts";
import type { OperationPath } from "./operations.ts";
import { namesOf } from "./impact.ts";
import { leavesOut, type ToolChoice } from "./items.ts";
import type { StudioViewer } from "./structure.ts";
import { factOf } from "./touched.ts";

export type ResourceBot = ToolChoice & { id: string; name: string; unitId?: string; hidden?: boolean };
type Pause = { kind: "bot" | "unit"; id: string; name: string; paused: boolean };

export interface ResourceFamilyDeps {
  release: Pick<ResourceRelease, "servers" | "resourceOf" | "state" | "set">;
  bots(): readonly ResourceBot[];
  units(): ReadonlyMap<string, { name: string; parentId: string | null; archived: boolean }>;
  cutTakesEffect(server: string): "now" | "next-turn";
  /** Whether who asks may leave the bot with what `patch` gives back: its floor and managing connections (host/bot-floor.ts).
   * The screen is told as it saves; a change by a bot is asked while it is planned, so that the bot's owner is asked too. */
  opens(viewer: StudioViewer, bot: ResourceBot, patch: { mcpServers: string[] | undefined }): boolean;
  /** Saves and records which servers the bot uses; undefined is every one. `back`: its author puts back a change just made. */
  saveServers(viewer: StudioViewer, bot: ResourceBot, servers: string[] | undefined, back?: boolean): void;
  pauses: {
    /** By its own name, whatever is above it. */
    paused(kind: Pause["kind"], id: string): boolean;
    manages(person: string, unitId: string): boolean;
    /** Pauses or resumes before it returns; what it answers settles once the running work stopped. */
    set(viewer: StudioViewer, pause: Pause): Promise<unknown>;
  };
  language?(person: string): string | undefined;
}

const text = z.string().min(1).max(300);
const resource = { family: z.enum(["mcp", "app"]), name: text, node: text };
const releaseSchema = z.object({ op: z.literal("release_resource"), ...resource }).strict();
const withdrawSchema = z.object({ op: z.literal("withdraw_resource"), ...resource }).strict();
const serversSchema = z.object({ op: z.literal("set_bot_servers"), bot: text, server: text, blocked: z.boolean() }).strict();
const pauseSchema = z.object({ op: z.literal("pause"), node: text, paused: z.boolean() }).strict();

type Targets = Required<ReleaseState>;
/** What undoes: written by this file alone, since the schemas above refuse the fields it has more. `now` is what the
 * change left, and `is` what the resource was. */
type PutBack =
  | { op: "release_resource" | "withdraw_resource"; family: "mcp" | "app"; name: string; to: Targets; now: Targets; is: string }
  | { op: "set_bot_servers" | "set_bot_server_list"; bot: string; to: string[] | null; now: string[] | null };
type Asked = z.infer<typeof releaseSchema> | z.infer<typeof withdrawSchema> | z.infer<typeof serversSchema> | z.infer<typeof pauseSchema> | PutBack;

/** What an operation would do, and the doing of it. */
interface Planned { outcome: FamilyOutcome; write(by: string, back?: boolean): void | Promise<unknown> }

const missing = () => new StudioRefusal(404, "missing", "server.studio.refused.missing");
const denied = () => new StudioRefusal(403, "denied", "server.org.failed.denied");
const stale = () => new StudioRefusal(409, "stale", "server.studio.refused.since");
const gone = () => new StudioRefusal(409, "gone", "server.studio.refused.gone");

/** What the History keeps of a bot's whole server list written elsewhere ("set up a team"); null is every server. */
export function serverListChange(bot: string, before: string[] | null, after: string[] | null) {
  return {
    operations: [{ op: "set_bot_server_list", bot, servers: after }],
    undo: [{ op: "set_bot_server_list", bot, to: before, now: after }],
    touched: [{ key: `bot:${bot}.servers`, after: { list: after } }],
  };
}

export function resourceFamily(deps: ResourceFamilyDeps): OperationFamily {
  const { release, pauses } = deps;
  const sayTo = (viewer: StudioViewer) => {
    const language = deps.language?.(viewer.person);
    return (key: ServerLineKey, params?: Record<string, string | number>) => serverLine(language, key, params);
  };
  const plan = (outcome: Partial<FamilyOutcome> & Pick<FamilyOutcome, "lines">, write: Planned["write"]): Planned =>
    ({ outcome: { shown: [], gains: [], losses: [], hidden: false, confirm: false, undoable: true, undo: [], kept: [], ...outcome }, write });
  const botSeen = (viewer: StudioViewer, id: string) => {
    const bot = deps.bots().find((one) => one.id === id);
    if (!bot || !viewer.visible.bot(id)) throw missing();
    return bot;
  };
  const groupOf = (id: string) => {
    const unit = deps.units().get(id);
    if (!unit || unit.archived) throw missing();
    return unit;
  };

  const targetsOf = (key: ResourceKey): Targets => {
    const { all, bots, groups = [] } = release.state(key);
    return { all, bots: [...bots].sort(), groups: [...groups].sort() };
  };
  const has = (targets: Targets, bot: ResourceBot) =>
    targets.all || targets.bots.includes(bot.id) || unitLine(deps.units(), bot.unitId).some((id) => targets.groups.includes(id));
  const serverOf = (key: ResourceKey) => release.servers().find((one) => `mcp:${one.name}` === key)?.server;
  /** A server that reaches elsewhere is another resource, whatever its name. */
  const identityOf = (key: ResourceKey) => {
    const server = serverOf(key);
    return createHash("sha256").update(server ? botServerTarget(server) : key).digest("hex").slice(0, 16);
  };
  const phrase = (viewer: StudioViewer, family: string, name: string) =>
    (family === "app" ? sayTo(viewer)("server.studio.impact.app", { name }) : sayTo(viewer)("server.studio.impact.mcp", { name }));
  const impact = (viewer: StudioViewer, gain: boolean, family: string, name: string, who: string, meaning: StudioMeaning = "granted"): StudioImpactLine =>
    ({ family, meaning, text: sayTo(viewer)(gain ? "server.studio.impact.gain" : "server.studio.impact.loss", { who, what: phrase(viewer, family, name) }) });

  /** Which bots get it and lose it when its targets go from `now` to `to`; `without` would have it, and leave it out. */
  function reach(viewer: StudioViewer, { family, name }: { family: "mcp" | "app"; name: string }, now: Targets, to: Targets) {
    const gained: string[] = [], lost: string[] = [], without: string[] = [];
    let hidden = false;
    for (const bot of deps.bots()) {
      if (bot.hidden || has(now, bot) === has(to, bot)) continue;
      if (!viewer.visible.bot(bot.id)) hidden = true;
      else (leavesOut(bot, family, name) ? without : has(to, bot) ? gained : lost).push(bot.name);
    }
    return { gained, lost, without, hidden };
  }

  function targeting(viewer: StudioViewer, asked: z.infer<typeof releaseSchema> | z.infer<typeof withdrawSchema>, key: ResourceKey, via: OperationPath): Planned {
    const say = sayTo(viewer), { family, name } = asked, gives = asked.op === "release_resource";
    const node = parseNodeId(asked.node), what = phrase(viewer, family, name), now = targetsOf(key);
    if (node?.kind !== STUDIO_ROOT && node?.kind !== "unit" && node?.kind !== "bot") throw missing();
    const change = (ids: readonly string[]) => (gives ? [...new Set([...ids, node.id])] : ids.filter((id) => id !== node.id)).sort();
    let to: Targets, line: string;
    if (node.kind === STUDIO_ROOT) {
      to = gives ? { all: true, bots: [], groups: [] } : { ...now, all: false };
      line = gives ? say("server.studio.resource.releaseAll", { what }) : say("server.studio.resource.withdrawAll", { what });
    } else if (node.kind === "unit") {
      const group = groupOf(node.id).name;
      to = now.all ? now : { ...now, groups: change(now.groups) };
      line = gives ? say("server.studio.resource.releaseGroup", { what, group }) : say("server.studio.resource.withdrawGroup", { what, group });
    } else {
      const who = botSeen(viewer, node.id).name;
      to = now.all ? now : { ...now, bots: change(now.bots) };
      line = gives ? say("server.studio.resource.releaseBot", { what, who }) : say("server.studio.resource.withdrawBot", { what, who });
    }
    if (isDeepStrictEqual(to, now)) return plan({ lines: [line] }, () => {});

    const { hidden, gained, lost, without } = reach(viewer, asked, now, to), reached = gives ? gained : lost;
    const server = serverOf(key), lines = [line];
    if (gives && server) lines.push(say("server.mcp.card.server", { target: botServerTarget(server) }));
    if (gives && without.length) lines.push(say("server.studio.resource.leftOut", { who: namesOf(without, say) }));
    if (!gives) lines.push(family === "mcp" && deps.cutTakesEffect(name) === "next-turn" ? say("server.studio.resource.nextTurn") : say("server.studio.resource.atOnce"));
    const told = reached.length ? [impact(viewer, gives, family, name, namesOf(reached, say), node.kind === "bot" ? "assigned" : "granted")] : [];
    // By the name it is kept under, so that the fact it touches is found by it.
    const kept = { ...asked, name: key.slice(family.length + 1) };
    const undo: PutBack = { op: asked.op, family, name, to: now, now: to, is: identityOf(key) };
    // Taking back by a bot is at once, as mcp_server always did; on the screen it waits for the yes.
    return plan({ lines, hidden, confirm: gives || via === "screen", ...(gives ? { gains: told } : { losses: told }), undo: [undo as unknown as StoredOperation], kept: [kept] },
      (by) => void put(key, to, by));
  }
  const put = (key: ResourceKey, { all, bots, groups }: Targets, by: string) => release.set(key, all ? "all" : bots, by, groups);

  function choosing(viewer: StudioViewer, { bot: id, server: name, blocked }: z.infer<typeof serversSchema>, via: OperationPath): Planned {
    const say = sayTo(viewer), bot = botSeen(viewer, id);
    if (viewer.visible.level(id) !== "edit") throw denied();
    const servers = release.servers().filter(({ server }) => mcpServerServes(server, id)), server = servers.find((one) => one.name === name)?.server;
    if (!server || (!server.bot && !has(targetsOf(`mcp:${name}`), bot))) throw missing();
    const now = bot.mcpServers ?? null, what = phrase(viewer, "mcp", name);
    const line = blocked ? say("server.studio.servers.blocked", { who: bot.name, what }) : say("server.studio.servers.unblocked", { who: bot.name, what });
    if (leavesOut(bot, "mcp", name) === blocked) return plan({ lines: [line] }, () => {});
    // No list is every server. The first one left out makes it a list, and one that is off now stays as it is.
    const to = blocked ? (now ?? servers.map((one) => one.name)).filter((one) => one !== name) : [...(now ?? []), name];
    if (!blocked && via === "bot" && !deps.opens(viewer, bot, { mcpServers: to })) throw denied();
    const told = [impact(viewer, !blocked, "mcp", name, bot.name)];
    const undo: PutBack = { op: "set_bot_servers", bot: id, to: now && [...now], now: to };
    return plan({
      lines: [line, ...(now === null ? [say("server.studio.servers.listed", { who: bot.name })] : [])], confirm: !blocked, ...(blocked ? { losses: told } : { gains: told }),
      undo: [undo as unknown as StoredOperation], kept: [{ op: "set_bot_servers", bot: id, server: name, blocked }],
    }, () => deps.saveServers(viewer, bot, to));
  }

  function pausing(viewer: StudioViewer, { node: asked, paused }: z.infer<typeof pauseSchema>): Planned {
    const node = parseNodeId(asked);
    if (node?.kind !== "bot" && node?.kind !== "unit") throw missing();
    const { kind, id } = node, { name } = kind === "bot" ? botSeen(viewer, id) : groupOf(id);
    if (kind === "bot" ? !may(viewer.auth, "server.manage") : !pauses.manages(viewer.person, id)) throw denied();
    const say = sayTo(viewer), lines = [paused ? say("server.studio.paused", { name }) : say("server.studio.resumed", { name })];
    if (pauses.paused(kind, id) === paused) return plan({ lines }, () => {});
    return plan({ lines, undo: [{ op: "pause", node: asked, paused: !paused }], kept: [{ op: "pause", node: asked, paused }] },
      () => pauses.set(viewer, { kind, id, name, paused }));
  }

  /** Puts back what a change replaced, for who may make that change. */
  function puttingBack(viewer: StudioViewer, asked: PutBack, key: ResourceKey | null): Planned {
    if ("bot" in asked) {
      const bot = botSeen(viewer, asked.bot);
      if (viewer.visible.level(bot.id) !== "edit") throw denied();
      if (!isDeepStrictEqual(bot.mcpServers ?? null, asked.now)) throw stale();
      const say = sayTo(viewer), who = bot.name, now = asked.now ?? [], to = asked.to ?? release.servers().filter(({ server }) => mcpServerServes(server, bot.id)).map((one) => one.name);
      const gives = to.filter((one) => !now.includes(one)), takes = now.filter((one) => !to.includes(one));
      const told = (gain: boolean) => (name: string) => impact(viewer, gain, "mcp", name, who);
      // Security: a list written whole is given back only by who may give it, its author included, and is told so before
      // any yes; the floor lets anyone narrow.
      const list = asked.op === "set_bot_server_list";
      if (list && !deps.opens(viewer, bot, { mcpServers: asked.to ?? undefined })) throw denied();
      return plan({
        lines: [
          ...gives.map((name) => say("server.studio.servers.unblocked", { who, what: phrase(viewer, "mcp", name) })), ...takes.map((name) => say("server.studio.servers.blocked", { who, what: phrase(viewer, "mcp", name) })),
          ...(asked.to === null ? [say("server.studio.servers.unlisted", { who })] : []),
        ],
        gains: gives.map(told(true)), losses: takes.map(told(false)), confirm: gives.length > 0 || asked.to === null,
      }, (_by, back) => deps.saveServers(viewer, bot, asked.to ?? undefined, list ? false : back));
    }
    if (!isDeepStrictEqual(targetsOf(key!), asked.now) || identityOf(key!) !== asked.is) throw stale();
    // As releasing to it is refused: an archived group gets nothing back.
    if (asked.to.groups.some((id) => deps.units().get(id)?.archived !== false)) throw gone();
    const living = new Set(deps.bots().map((bot) => bot.id)), to = { ...asked.to, bots: asked.to.bots.filter((id) => living.has(id)) };
    const say = sayTo(viewer), { family, name } = asked, { gained, lost, without, hidden } = reach(viewer, asked, asked.now, to), server = serverOf(key!);
    const ofBots = asked.to.all === asked.now.all && isDeepStrictEqual(asked.to.groups, asked.now.groups);
    const told = (gain: boolean, names: string[]) => (names.length ? [impact(viewer, gain, family, name, namesOf(names, say), ofBots ? "assigned" : "granted")] : []);
    return plan({
      lines: [say("server.studio.resource.back", { what: phrase(viewer, family, name) }), ...(server ? [say("server.mcp.card.server", { target: botServerTarget(server) })] : []), ...(without.length ? [say("server.studio.resource.leftOut", { who: namesOf(without, say) })] : [])],
      gains: told(true, gained), losses: told(false, lost), hidden, confirm: true,
    }, (by) => void put(key!, to, by));
  }

  /** The resource each asked operation names, found while it was rehearsed: the run then waits for nothing, so that
   * nothing changes between the yes being checked and the writing. */
  const found = new WeakMap<object, ResourceKey>();
  async function resourceOf(viewer: StudioViewer, asked: { family: string; name: string }): Promise<ResourceKey> {
    if (!may(viewer.auth, "connectors.manage")) throw denied();
    const key = await release.resourceOf(asked.family, asked.name).catch((error: unknown) => {
      console.error("the company's connected apps could not be read:", error);
      throw new StudioRefusal(502, "unreachable", "server.studio.refused.unreachable");
    });
    // They may: what was released is no longer here.
    if (!key) throw "to" in asked ? gone() : missing();
    found.set(asked, key);
    return key;
  }
  function planned(viewer: StudioViewer, asked: Asked, key: ResourceKey | null, via: OperationPath): Planned {
    if ("to" in asked) return puttingBack(viewer, asked, key);
    if (asked.op === "set_bot_servers") return choosing(viewer, asked, via);
    return asked.op === "pause" ? pausing(viewer, asked) : targeting(viewer, asked, key!, via);
  }

  const targetsTouched = ({ family, name }: StoredOperation) => [`resource:${family}:${name}`];
  return {
    name: "resources",
    operations: {
      release_resource: { paths: ["screen", "bot"], input: releaseSchema, alone: true, touches: targetsTouched },
      withdraw_resource: { paths: ["screen", "bot"], input: withdrawSchema, alone: true, touches: targetsTouched },
      set_bot_servers: { paths: ["screen", "bot"], input: serversSchema, alone: true, touches: ({ bot }) => [`bot:${bot}.servers`], givenBackBy: ({ blocked }) => (blocked === true ? "connectors.manage" : null) },
      // Never asked for: it is only the way back of a list "set up a team" wrote.
      set_bot_server_list: { paths: ["bot"], input: z.never(), alone: true, touches: ({ bot }) => [`bot:${bot}.servers`] },
      pause: { paths: ["screen", "bot"], input: pauseSchema, alone: true, touches: ({ node }) => [`${node}.paused`] },
    },
    valueOf(key) {
      if (key.startsWith("resource:")) {
        const resource = key.slice("resource:".length) as ResourceKey;
        return { ...targetsOf(resource), is: identityOf(resource) };
      }
      const at = factOf(key);
      if (at?.fact === "paused") return pauses.paused(at.kind, at.id);
      const bot = at?.fact === "servers" && deps.bots().find((one) => one.id === at.id);
      // Apart from a bot that is gone.
      return bot ? { list: bot.mcpServers ?? null } : null;
    },
    async rehearse(viewer, [one], via) {
      const asked = one as Asked;
      return planned(viewer, asked, "family" in asked ? await resourceOf(viewer, asked) : null, via).outcome;
    },
    async run(viewer, [one], { expect, record, back }, via, by) {
      const asked = one as Asked;
      const { outcome, write } = planned(viewer, asked, "family" in asked ? found.get(asked) ?? await resourceOf(viewer, asked) : null, via);
      // It was found by who asked first, and is given by who asks now.
      if ("family" in asked && !may(viewer.auth, "connectors.manage")) throw denied();
      expect(outcome);
      const settled = write(by, back);
      try {
        record(outcome);
      } finally {
        await settled;
      }
    },
  };
}
