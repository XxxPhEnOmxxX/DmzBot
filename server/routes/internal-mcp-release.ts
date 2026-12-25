// The mcp_server actions that say which bots may use a resource of the company (ADR 0025) and open an internal address to
// MCP servers (ADR 0012). Giving is class "Give access" (ADR 0021): with a person it waits on their card, with nobody
// watching it takes the mandate, and an address is never opened then. Taking back is at once.
import { createHash } from "node:crypto";

import type { McpChangeRequest } from "../../shared/mcp-request.ts";
import type { MandateAnswer } from "../../shared/mandate.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { mcpResource, type ResourceKey } from "../../shared/resource-grants.ts";
import type { McpApplied } from "../host/mcp-requests.ts";
import { addressText, parseInternalAddress, type InternalAddress } from "../internal-addresses.ts";
import { botServerTarget } from "../mcp-bot-rules.ts";
import type { ResourceRelease } from "../resource-release.ts";
import { serverLine } from "../server-lines.ts";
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
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const ipsHash = (entry: InternalAddress) => hash([...entry.addresses].sort().join(","));
const outside = (where: string): ShareOutcome =>
  ({ status: 403, error: `Nothing changed. This conversation read content from outside, so it can take access back but not give it. The person can do it themselves in ${where}.` });
const ALREADY = "Every bot already has it, so nothing changed.";

export function createMcpShare(deps: McpShareDeps) {
  const { release } = deps;
  const nameOf = (id: string) => deps.bots().find((bot) => bot.id === id)?.name ?? "another bot";
  const releasedToKey = (resource: ResourceKey) => {
    const state = release.state(resource);
    return state.all ? ["all"] : state.bots.map(nameOf);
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

  function botsNamed(given: unknown): { ids: "all" | string[] } | ShareOutcome {
    if (!Array.isArray(given) || !given.length || !given.every((one): one is string => typeof one === "string")) {
      return { status: 400, error: 'mcp_server needs bots: the bots\' names, or ["all"].' };
    }
    if (given.some((one) => one === "all")) return { ids: "all" };
    const ids: string[] = [];
    for (const wanted of given) {
      const found = deps.bots().filter((bot) => bot.id === wanted || bot.name.toLowerCase() === wanted.trim().toLowerCase());
      if (!found.length) return { status: 404, error: `No bot here is called ${wanted}.` };
      if (found.length > 1) return { status: 409, error: `More than one bot is called ${wanted}. The person can choose in Apps, under “Who can use it”.` };
      ids.push(found[0]!.id);
    }
    return { ids };
  }

  async function changeRelease(action: "release" | "withdraw", body: Record<string, unknown>): Promise<ShareOutcome> {
    const name = typeof body.name === "string" ? body.name : "";
    const resource = name ? await resourceOf(name) : null;
    if (!resource) return { status: 404, error: `${name || "That"} is not a resource of the company. Call mcp_server with action list to see them.` };
    const named = botsNamed(body.bots);
    if (!("ids" in named)) return named;
    const { ids } = named;
    const state = release.state(resource);

    if (action === "withdraw") {
      if (ids !== "all" && state.all) return { status: 409, error: `${name} is released to every bot, so it can't be taken from one. Withdraw it with bots ["all"], then release it to the ones that keep it.` };
      const rest = ids === "all" ? [] : state.bots.filter((id) => !ids.includes(id));
      if (ids !== "all" && rest.length === state.bots.length) return { status: 200, text: `Those bots didn't have ${name}, so nothing changed.` };
      const { takesEffect } = release.set(resource, rest, deps.actor(), ids === "all" ? [] : undefined);
      return { status: 200, text: `Withdrew ${name}.${takesEffect === "next-turn" ? " It takes effect from each bot's next turn." : " It takes effect now."}` };
    }

    const added = ids === "all" ? [] : ids.filter((id) => !state.bots.includes(id));
    if (state.all) return { status: 200, text: ALREADY };
    if (ids !== "all" && !added.length) return { status: 200, text: `Those bots already have ${name}, so nothing changed.` };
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
        release.set(resource, ids === "all" ? "all" : [...state.bots, ...added], deps.actor());
        return { status: 200, text: `Released ${name}. Its tools arrive on each bot's next turn.` };
      }
    }
    const language = deps.language();
    const subtitle = ids === "all" ? serverLine(language, "server.mcp.card.releaseAll") : serverLine(language, "server.mcp.card.releaseTo", { names: added.map(nameOf).join(", ") });
    const card = deps.propose({ action: "release", name, subtitle: `${whatIs(resource)}\n${subtitle}`, targetHash: targetOf(resource), bots: ids === "all" ? ["all"] : added });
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

  return {
    act: (action: ShareAction, body: Record<string, unknown>): Promise<ShareOutcome> =>
      action === "release" || action === "withdraw" ? changeRelease(action, body) : changeAddress(action, body),

    /** The names of the bots a company server is released to; `["all"]` for every bot. */
    releasedTo: (server: string): string[] => releasedToKey(mcpResource(server)),
    /** The company's connected apps, for the list. */
    async apps(): Promise<{ name: string; releasedTo: string[] }[]> {
      const slugs = await release.companyApps().catch(() => [] as string[]);
      return slugs.map((slug) => ({ name: `app:${slug}`, releasedTo: releasedToKey(`app:${slug}`) }));
    },

    /** A release the person allowed on its card, as `person`, checked against what it is now. */
    async apply(request: Pick<McpChangeRequest, "name" | "targetHash" | "bots"> & { action: string }, person: string): Promise<McpApplied> {
      const { name } = request;
      const language = deps.language();
      const changed: McpApplied = { state: "failed", text: `${name} changed since you were asked, so nothing was applied.`, note: serverLine(language, "server.mcp.card.changedSince", { name }) };
      if (request.action === "release_address") {
        const list = deps.addresses();
        const checked = list ? await list.check("mcp", name) : null;
        if (!list || !checked?.ok || ipsHash(checked.entry) !== request.targetHash) return changed;
        const put = list.put(person, checked.entry);
        return put === "done" || put === "exists" ? { state: "applied", text: `Released ${name} to MCP servers.` } : changed;
      }
      const resource = await resourceOf(name);
      if (!resource || targetOf(resource) !== request.targetHash) return changed;
      const bots = request.bots ?? [];
      release.set(resource, bots.includes("all") ? "all" : [...release.state(resource).bots, ...bots], person);
      return { state: "applied", text: `Released ${name}. Its tools arrive on each bot's next turn.` };
    },
  };
}
export type McpShare = ReturnType<typeof createMcpShare>;
