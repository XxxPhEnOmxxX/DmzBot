// The mcp_server actions that say which bots may use a resource of the company (ADR 0025) and open an internal address to
// MCP servers (ADR 0012). Giving is class "Give access" (ADR 0021): with a person it waits on their card, with nobody
// watching it takes the mandate, and an address is never opened then. Taking back is at once.
import { createHash } from "node:crypto";

import type { McpChangeRequest } from "../../shared/mcp-request.ts";
import type { StudioAsk } from "../../shared/studio-asks.ts";
import type { MandateAnswer } from "../../shared/mandate.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { mcpResource, type ResourceKey } from "../../shared/resource-grants.ts";
import { canUseMcpServer } from "../../shared/tool-scope.ts";
import type { McpApplied } from "../host/mcp-requests.ts";
import { addressText, parseInternalAddress, type InternalAddress } from "../internal-addresses.ts";
import { botServerTarget } from "../mcp-bot-rules.ts";
import type { ResourceRelease } from "../resource-release.ts";
import { serverLine } from "../server-lines.ts";
import { StudioRefusal, type StudioOperations } from "../studio/apply.ts";
import { leavesOut, type ToolChoice } from "../studio/items.ts";
import type { StudioViewer } from "../studio/structure.ts";
import type { AddressList } from "./internal-addresses.ts";

export const SHARE_ACTIONS = ["release", "withdraw", "release_address", "withdraw_address"] as const;
export type ShareAction = (typeof SHARE_ACTIONS)[number];
export const isShareAction = (action: unknown): action is ShareAction => SHARE_ACTIONS.includes(action as ShareAction);

export type ShareProposal = Pick<McpChangeRequest, "name" | "targetHash" | "bots"> & { action: "release" | "release_address"; subtitle: string };
export type ShareOutcome = { status: number; text: string } | { status: number; error: string };

export interface McpShareDeps {
  release: ResourceRelease;
  /** The bots this conversation may be told about, by name. */
  bots(): readonly { id: string; name: string }[];
  /** Every bot that is not hidden, told or not, with which of what is released to it it uses. */
  everyBot(): readonly (ToolChoice & { id: string; toolScope?: unknown })[];
  /** The groups that are not archived, and those a bot is in: its own and those above it. */
  groups(): readonly { id: string; name: string }[];
  lineOf(botId: string): readonly string[];
  /** Whether a node of the Studio ("bot:<id>", "unit:<id>", "company") is still there to use a resource, seen or not. */
  stands(node: string): boolean;
  /** Null while a person's own words began the turn. */
  unattended(): { responsible?: string } | null;
  /** Asks the automation's mandate for "Give access" on `target`. */
  askMandate(target: string): MandateAnswer;
  may(person: string, permission: Permission): boolean;
  /** server/turn-taint.ts `turnReadOutside`. */
  readOutside(): boolean;
  /** Null where nothing is released, off server mode. */
  addresses(): AddressList | null;
  /** Who the Audit log says did a change applied with no card. */
  actor(): string;
  propose(proposal: ShareProposal): { text: string };
  language(): string | undefined;
  /** The Studio's executor, so a change stays in its history, as who answered the card (their id) or, with null, who asked
   * in this turn. Null where nobody there is a person of the Studio: the resource is then written as before. */
  studio?(person: string | null): { operations: Pick<StudioOperations, "preview" | "apply">; viewer: StudioViewer; botId: string } | null;
}
type Studio = NonNullable<ReturnType<NonNullable<McpShareDeps["studio"]>>>;

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const ipsHash = (entry: InternalAddress) => hash([...entry.addresses].sort().join(","));
const outside = (where: string): ShareOutcome =>
  ({ status: 403, error: `Nothing changed. This conversation read content from outside, so it can take access back but not give it. The person can do it themselves in ${where}.` });
const ALREADY = "Every bot already has it, so nothing changed.";
/** How a whole group is written among `bots`, so the tool's schema needs no field for it. */
const GROUP = "group:";

export function createMcpShare(deps: McpShareDeps) {
  const { release } = deps;
  const nameOf = (id: string) => deps.bots().find((bot) => bot.id === id)?.name ?? "another bot";
  const groupName = (id: string) => deps.groups().find((group) => group.id === id)?.name ?? "another group";
  const nodeSaid = (node: string) => {
    const [kind, id = ""] = node.split(":");
    return kind === "company" ? "every bot" : kind === "unit" ? GROUP + groupName(id) : nameOf(id);
  };
  /** Of the `asked` bots it is released to, those that go without it, so a release is never read as each of them having it. */
  const without = (resource: ResourceKey, asked: (botId: string) => boolean = () => true): { names: string[]; many: boolean } => {
    const { all, bots, groups = [] } = release.state(resource);
    const family = resource.startsWith("app:") ? "app" : "mcp", name = resource.slice(family.length + 1);
    const names: string[] = [];
    let untold = 0;
    for (const bot of deps.everyBot()) {
      if (!asked(bot.id) || (!all && !bots.includes(bot.id) && !deps.lineOf(bot.id).some((id) => groups.includes(id)))) continue;
      if (!leavesOut(bot, family, name) && (family === "app" || canUseMcpServer(bot.toolScope, name))) continue;
      const told = deps.bots().find((one) => one.id === bot.id);
      if (told) names.push(told.name);
      else untold++;
    }
    const many = names.length + untold > 1;
    if (untold) names.push(untold === 1 ? "another bot" : `${untold} other bots`);
    return { names, many };
  };
  type Named = { all: boolean; ids: readonly string[]; groups: readonly string[] };
  /** Said after an answer about a release: who among those asked for is left without it. Empty where nobody is. */
  const leftOut = (resource: ResourceKey, { all, ids, groups }: Named): string => {
    const { names, many } = without(resource, all ? undefined : (bot) => ids.includes(bot) || deps.lineOf(bot).some((id) => groups.includes(id)));
    return names.length ? ` It is left out by ${names.join(", ")}, so its tools don't reach ${many ? "them" : "that bot"}.` : "";
  };
  const releasedSaid = (resource: ResourceKey, name: string, named: Named) => {
    const left = leftOut(resource, named);
    return left ? `Released ${name}. Its tools arrive on the next turn of each bot that uses it.${left}` : `Released ${name}. Its tools arrive on each bot's next turn.`;
  };
  const releasedToKey = (resource: ResourceKey): { releasedTo: string[]; except?: string[] } => {
    const state = release.state(resource), except = without(resource).names;
    const releasedTo = state.all ? ["all"] : [...state.bots.map(nameOf), ...(state.groups ?? []).map((id) => GROUP + groupName(id))];
    return { releasedTo, ...(except.length ? { except } : {}) };
  };

  /** The resource `name` says: "app:<slug>" a connected app of the company, anything else one of its MCP servers. */
  async function resourceOf(name: string): Promise<ResourceKey | null> {
    return name.startsWith("app:") ? release.resourceOf("app", name.slice("app:".length)) : release.resourceOf("mcp", name);
  }
  const serverOf = (resource: ResourceKey) => release.servers().find((each) => mcpResource(each.name) === resource)?.server;
  /** What is being released, in words, for the card: a server's masked address or command, or the app. */
  const whatIs = (resource: ResourceKey) => {
    const server = serverOf(resource);
    return server ? serverLine(deps.language(), "server.mcp.card.server", { target: botServerTarget(server) })
      : serverLine(deps.language(), "server.mcp.card.app", { name: resource.slice(resource.indexOf(":") + 1) });
  };
  /** What a card's answer must still find: a server that reaches elsewhere is another resource. */
  const targetOf = (resource: ResourceKey) => {
    const server = serverOf(resource);
    return hash(server ? botServerTarget(server) : resource);
  };

  function botsNamed(given: unknown): { all: boolean; ids: string[]; groups: string[] } | ShareOutcome {
    if (!Array.isArray(given) || !given.length || !given.every((one): one is string => typeof one === "string")) {
      return { status: 400, error: 'mcp_server needs bots: the bots\' names, or ["all"].' };
    }
    const ids: string[] = [], groups: string[] = [];
    if (given.some((one) => one === "all")) return { all: true, ids, groups };
    for (const wanted of given) {
      const group = wanted.trim().toLowerCase().startsWith(GROUP) ? wanted.trim().slice(GROUP.length).trim() : null;
      const named = group ?? wanted.trim(), kind = group === null ? "bot" : "group";
      const found = (group === null ? deps.bots() : deps.groups()).filter((one) => one.id === named || one.name.toLowerCase() === named.toLowerCase());
      if (!found.length) return { status: 404, error: `No ${kind} here is called ${named}.` };
      if (found.length > 1) return { status: 409, error: `More than one ${kind} is called ${named}. The person can choose in Apps, under “Who can use it”.` };
      (group === null ? ids : groups).push(found[0]!.id);
    }
    return { all: false, ids, groups };
  }

  /** One operation of the Studio for each node, each alone in its call. All are rehearsed before the first is written; what
   * was written stays in the history when a later one fails. With `some`, a node the person does not see or may not change
   * is left alone, unless that leaves none. */
  async function byStudio({ operations, viewer, botId }: Studio, op: "release_resource" | "withdraw_resource", resource: ResourceKey, nodes: readonly string[], some = false): Promise<{ status: number; error: string } | { done: string[]; skipped: boolean }> {
    const family = resource.slice(0, resource.indexOf(":")), name = resource.slice(family.length + 1);
    const asked: { node: string; one: unknown[] }[] = [], done: string[] = [];
    let refusal: StudioRefusal | undefined;
    try {
      for (const node of nodes) {
        const one = [{ op, family, name, node }];
        try {
          await operations.preview(viewer, one, "bot");
          asked.push({ node, one });
        } catch (error) {
          if (!some || !(error instanceof StudioRefusal) || (error.status !== 403 && error.status !== 404)) throw error;
          refusal = error;
        }
      }
      if (refusal && !asked.length) throw refusal;
      for (const { node, one } of asked) {
        // The yes to what is released is the card's; taking back asks none.
        const mark = op === "release_resource" ? (await operations.preview(viewer, one, "bot")).mark : undefined;
        await operations.apply(viewer, one, mark, { via: "bot", botId });
        done.push(node);
      }
    } catch (error) {
      if (!(error instanceof StudioRefusal)) throw error;
      const before = done.length ? `Only ${done.length} of ${asked.length} were done. ` : "Nothing changed. ";
      return { status: error.status, error: before + serverLine("en", error.line, error.params) };
    }
    return { done, skipped: Boolean(refusal) };
  }

  async function withdraw(resource: ResourceKey, name: string, named: { all: boolean; ids: string[]; groups: string[] }): Promise<ShareOutcome> {
    const state = release.state(resource), held = state.groups ?? [];
    if (!named.all && state.all) return { status: 409, error: `${name} is released to every bot, so it can't be taken from one. Withdraw it with bots ["all"], then release it to the ones that keep it.` };
    const bots = named.all ? [] : state.bots.filter((id) => !named.ids.includes(id));
    const groups = named.all ? [] : held.filter((id) => !named.groups.includes(id));
    const removed = named.all || bots.length < state.bots.length || groups.length < held.length;
    const through = named.ids.flatMap((bot) => {
      const goesWithout = without(resource, (one) => one === bot).names.length > 0;
      return deps.lineOf(bot).filter((id) => groups.includes(id)).map((id) => {
        const group = GROUP + groupName(id);
        return goesWithout ? `${name} stays released to ${nameOf(bot)} through ${group}, though that bot leaves it out; withdraw ${group} to take the release from every bot there.`
          : `${nameOf(bot)} has it through ${group}; withdraw ${group} to take it from every bot there.`;
      });
    });
    if (!removed) return { status: 200, text: through.length ? `Nothing changed. ${through.join(" ")}` : `Those bots didn't have ${name}, so nothing changed.` };
    const studio = deps.unattended() ? null : deps.studio?.(null);
    let from = "", unseen: string[] = [];
    if (studio) {
      // A release left over for what is gone is nobody's: it is not asked for, nor spoken of.
      const nodes = named.all
        ? [...(state.all ? ["company"] : []), ...state.bots.map((id) => `bot:${id}`), ...held.map((id) => `unit:${id}`)].filter(deps.stands)
        : [...state.bots.filter((id) => !bots.includes(id)).map((id) => `bot:${id}`), ...held.filter((id) => !groups.includes(id)).map((id) => `unit:${id}`)];
      const out = await byStudio(studio, "withdraw_resource", resource, nodes, named.all);
      if ("error" in out) return out;
      if (named.all && out.done.length) from = ` from ${out.done.map(nodeSaid).join(", ")}`;
      // What stays is neither named nor counted.
      if (out.skipped) unseen = [serverLine("en", "server.studio.resource.unseenKeeps")];
    }
    const takesEffect = studio ? release.takesEffect(resource) : release.set(resource, bots, deps.actor(), groups).takesEffect;
    const when = takesEffect === "next-turn" ? " It takes effect from each bot's next turn." : " It takes effect now.";
    return { status: 200, text: [`Withdrew ${name}${from}.${when}`, ...unseen, ...through].join(" ") };
  }

  /** The bots and groups that have it once `bots` and `groups` are added to who already does. */
  const give = (resource: ResourceKey, all: boolean, bots: readonly string[], groups: readonly string[], actor: string) => {
    const state = release.state(resource);
    release.set(resource, all ? "all" : [...state.bots, ...bots], actor, [...(state.groups ?? []), ...groups]);
  };

  async function changeRelease(action: "release" | "withdraw", body: Record<string, unknown>): Promise<ShareOutcome> {
    const name = typeof body.name === "string" ? body.name : "";
    const resource = name ? await resourceOf(name) : null;
    if (!resource) return { status: 404, error: `${name || "That"} is not a resource of the company. Call mcp_server with action list to see them.` };
    const named = botsNamed(body.bots);
    if (!("ids" in named)) return named;
    if (action === "withdraw") return withdraw(resource, name, named);

    const state = release.state(resource);
    const added = named.ids.filter((id) => !state.bots.includes(id)), addedGroups = named.groups.filter((id) => !state.groups?.includes(id));
    if (state.all || (!named.all && !added.length && !addedGroups.length)) {
      const left = leftOut(resource, named);
      if (left) return { status: 200, text: `Nothing changed: ${name} is already released there.${left}` };
      return { status: 200, text: state.all ? ALREADY : `Those bots already have ${name}, so nothing changed.` };
    }
    if (deps.readOutside()) return outside("Apps, under “Who can use it”");
    const unattended = deps.unattended();
    if (unattended) {
      const answer = deps.askMandate(name);
      if (answer.kind === "refuse") return { status: 403, error: answer.message };
      if (answer.kind === "wait") return { status: 403, error: "This needs its responsible's answer, so it was not done. Go on with what you can." };
      if (answer.kind === "allow") {
        if (!unattended.responsible || !deps.may(unattended.responsible, "connectors.manage")) {
          return { status: 403, error: "Whoever is responsible for this automation may not release resources, so it was not done." };
        }
        give(resource, named.all, added, addedGroups, deps.actor());
        return { status: 200, text: releasedSaid(resource, name, named) };
      }
    }
    const language = deps.language();
    const names = [...added.map(nameOf), ...addedGroups.map((id) => serverLine(language, "server.mcp.card.group", { name: groupName(id) }))];
    const subtitle = named.all ? serverLine(language, "server.mcp.card.releaseAll") : serverLine(language, "server.mcp.card.releaseTo", { names: names.join(", ") });
    const card = deps.propose({ action: "release", name, subtitle: `${whatIs(resource)}\n${subtitle}`, targetHash: targetOf(resource), bots: named.all ? ["all"] : [...added, ...addedGroups.map((id) => GROUP + id)] });
    return { status: 202, text: card.text };
  }

  async function changeAddress(action: "release_address" | "withdraw_address", body: Record<string, unknown>): Promise<ShareOutcome> {
    const list = deps.addresses();
    if (!list) return { status: 409, error: "Internal addresses are only released on a server, so there is nothing to change here." };
    const parsed = typeof body.address === "string" ? parseInternalAddress(body.address) : null;
    if (!parsed) return { status: 400, error: "mcp_server needs address: scheme://host:port." };
    const address = addressText(parsed);
    if (action === "withdraw_address") {
      return list.remove(deps.actor(), "mcp", address)
        ? { status: 200, text: `Closed ${address} to MCP servers.` }
        : { status: 404, error: `${address} is not released to MCP servers.` };
    }
    if (deps.unattended()) return { status: 403, error: "An automation never releases an internal address. Ask the person, or go on with what you can." };
    if (deps.readOutside()) return outside("Settings → Security, under the internal addresses");
    if (list.has("mcp", address)) return { status: 200, text: `${address} is already released to MCP servers.` };
    const checked = await list.check("mcp", address);
    if (!checked.ok) return { status: 400, error: `${address} can't be released: ${checked.reason}.` };
    const subtitle = serverLine(deps.language(), "server.mcp.card.address", { ips: checked.entry.addresses.join(", ") });
    return { status: 202, text: deps.propose({ action: "release_address", name: address, subtitle, targetHash: ipsHash(checked.entry) }).text };
  }

  type Asked = Pick<McpChangeRequest, "name" | "targetHash" | "bots"> & { action: string };

  /** What the yes to a release card would write now; null when what it names changed since it was asked. */
  async function released({ name, targetHash, bots = [] }: Asked) {
    const resource = await resourceOf(name);
    if (!resource || targetOf(resource) !== targetHash) return null;
    const groups = bots.filter((one) => one.startsWith(GROUP)).map((one) => one.slice(GROUP.length));
    if (groups.some((id) => !deps.groups().some((group) => group.id === id))) return null;
    const ids = bots.filter((one) => one !== "all" && !one.startsWith(GROUP));
    const all = bots.includes("all"), nodes = all ? ["company"] : [...ids.map((id) => `bot:${id}`), ...groups.map((id) => `unit:${id}`)];
    return { resource, all, ids, groups, nodes };
  }

  /** The same for an internal address; null when it no longer reaches what the card showed. */
  async function addressed({ name, targetHash }: Asked) {
    const list = deps.addresses();
    const checked = list ? await list.check("mcp", name) : null;
    return list && checked?.ok && ipsHash(checked.entry) === targetHash ? { list, entry: checked.entry } : null;
  }

  /** What the yes of a card that gives access would do, as `person` sees it now; null where it would apply nothing. */
  async function told(request: Asked, person: string): Promise<Pick<StudioAsk, "nodes" | "preview"> | null> {
    const language = deps.language(), empty = { mark: "", confirm: true, shown: [], gains: [], losses: [], hidden: false };
    if (request.action === "release_address") {
      const found = await addressed(request);
      if (!found) return null;
      const lines = [serverLine(language, "server.mcp.card.releaseAddress", { name: request.name }), serverLine(language, "server.mcp.card.address", { ips: found.entry.addresses.join(", ") })];
      // It can be closed again, though not by the Studio's undo: nothing to warn of.
      return { nodes: [], preview: { ...empty, lines, undoable: true } };
    }
    const found = await released(request), studio = found && deps.studio?.(person);
    if (!found || !studio) return null;
    const family = found.resource.slice(0, found.resource.indexOf(":")), name = found.resource.slice(family.length + 1);
    // Each node is an operation alone in its call, as the yes applies them.
    const each = await Promise.all(found.nodes.map((node) => studio.operations.preview(studio.viewer, [{ op: "release_resource", family, name, node }], "bot")));
    const phrases = each.flatMap((one) => one.phrases ?? []);
    return {
      nodes: found.nodes,
      preview: {
        ...empty, lines: [...new Set(each.flatMap((one) => one.lines))], ...(phrases.length ? { phrases } : {}), shown: each.flatMap((one) => one.shown),
        gains: each.flatMap((one) => one.gains), losses: each.flatMap((one) => one.losses), hidden: each.some((one) => one.hidden), undoable: each.every((one) => one.undoable),
      },
    };
  }

  return {
    /** For the map: what the yes of a card that gives access would do, as `person` (their id) sees it now; null where it
     * would apply nothing. */
    async seen(request: Asked, person: string): Promise<Pick<StudioAsk, "nodes" | "preview"> | null> {
      try {
        return await told(request, person);
      } catch (error) {
        // One card's preview never takes the other requests of the map with it.
        if (!(error instanceof StudioRefusal)) console.error(`studio: a release card's preview could not be read (${error instanceof Error ? error.message : "unknown"})`);
        return null;
      }
    },

    act: (action: ShareAction, body: Record<string, unknown>): Promise<ShareOutcome> =>
      action === "release" || action === "withdraw" ? changeRelease(action, body) : changeAddress(action, body),

    /** What the list says where there are groups: how to write one, since the schema does not. */
    groupsHint(): string {
      const names = [...new Set(deps.groups().map((group) => group.name))];
      return names.length ? `\nA whole group is written among bots: bots ["${GROUP}<name>"]. Groups: ${names.join(", ")}` : "";
    },

    /** The names of the bots a company server is released to, a group as "group:<name>"; `["all"]` for every bot. `except`:
     * those among them that go without it. */
    releaseOf: (server: string) => releasedToKey(mcpResource(server)),
    /** The company's connected apps, for the list. */
    async apps(): Promise<{ name: string; releasedTo: string[]; except?: string[] }[]> {
      const slugs = await release.companyApps().catch(() => [] as string[]);
      return slugs.map((slug) => ({ name: `app:${slug}`, ...releasedToKey(`app:${slug}`) }));
    },

    /** A release the person allowed on its card, as `person`, checked against what it is now. */
    async apply(request: Asked, person: string): Promise<McpApplied> {
      const { name } = request;
      const language = deps.language();
      const changed: McpApplied = { state: "failed", text: `${name} changed since you were asked, so nothing was applied.`, note: serverLine(language, "server.mcp.card.changedSince", { name }) };
      if (request.action === "release_address") {
        const found = await addressed(request);
        if (!found) return changed;
        const put = found.list.put(person, found.entry);
        return put === "done" || put === "exists" ? { state: "applied", text: `Released ${name} to MCP servers.` } : changed;
      }
      const found = await released(request);
      if (!found) return changed;
      const { resource, all, ids, groups, nodes } = found;
      const studio = deps.studio?.(person);
      if (studio) {
        const out = await byStudio(studio, "release_resource", resource, nodes);
        if ("error" in out) return { state: "failed", text: out.error };
      } else give(resource, all, ids, groups, person);
      return { state: "applied", text: releasedSaid(resource, name, found) };
    },
  };
}
export type McpShare = ReturnType<typeof createMcpShare>;
