// What a bot's request for a connection (connection-asks.ts) and its notice (connection-notice.ts) read from this server.
import { botOwner } from "../../shared/bot-owner.ts";
import type { ApprovalMode } from "../../shared/approval-mode.ts";
import { isPersonKey } from "../../shared/bot-access.ts";
import { connectionsOf, isConnectionId } from "../../shared/connections.ts";
import type { ResourceKey } from "../../shared/resource-grants.ts";
import { respondsForBot } from "../bot-responsibility.ts";
import { storedVisibility } from "../bot-visibility.ts";
import type { ConnectionRequests } from "../connection-requests.ts";
import type { Org } from "../identity/org.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import type { ResourceGrants } from "../identity/resource-grants.ts";
import { cameByMessenger } from "../messenger-lines.ts";
import { personKeyOf } from "../person-key.ts";
import { may as holds, type RequestAuth } from "../request-auth.ts";
import { createResourceRelease, type ResourceReleaseDeps } from "../resource-release.ts";
import { createConnectionAskRoutes } from "../routes/connection-asks.ts";
import { PASS, type RouteHandler } from "../routes/pass.ts";
import type { BotRecord, Store } from "../store.ts";
import { stillOff } from "../studio/connection-operations.ts";
import { leavesOut } from "../studio/items.ts";
import type { StudioViewer } from "../studio/structure.ts";
import { capabilitiesOff } from "../tool-groups.ts";
import { audienceOf } from "../unit-audience.ts";
import { unitName, unitPeople } from "../unit-access.ts";
import { unitLine } from "../unit-grants.ts";
import { createBotConnections } from "./bot-connections.ts";
import { createConnectFirst } from "./connect-first.ts";
import { createConnectionAsks, mayConnectItem, type AskingTurn, type ConnectionAsksDeps } from "./connection-asks.ts";
import { createAccountGoneNotices, type AccountGoneDeps } from "./account-gone-notices.ts";
import { mayManageBot } from "./bot-manages.ts";
import { audienceLine, createConnectionNotice } from "./connection-notice.ts";
import type { StudioHost } from "./studio-host.ts";

export interface ConnectionAsksHostDeps extends Pick<ConnectionAsksDeps, "from" | "voiceSetUp" | "outside" | "readOutside" | "language" | "threadLanguage"> {
  store: Pick<Store, "bot" | "bots" | "appendMessage" | "activePath" | "profileOff" | "onChange">;
  requests: ConnectionRequests;
  studio: Pick<StudioHost, "operations" | "viewer" | "viewerOf">;
  identity: { org: Pick<Org, "read">; people: Pick<PeopleDirectory, "byKey" | "everyone" | "permissionsOf" | "managersOfBots"> };
  resources: ResourceReleaseDeps & { grants: Pick<ResourceGrants, "list" | "granted" | "subscribe"> };
  /** The accounts behind each of the company's apps. */
  accounts(): Promise<Record<string, readonly { alias?: string; email?: string }[]>>;
  approval(bot: BotRecord): ApprovalMode;
  engineOf(instanceId: string | undefined): string | undefined;
  publicUrl(): string | null;
  inbox: AccountGoneDeps["inbox"];
  /** The company's connected accounts at each complete read of them. */
  companyApps(listener: (services: Record<string, { accounts?: ReadonlyArray<{ id: string }> }>) => void): void;
  /** A row of the admin activity log. */
  record(auth: RequestAuth, row: { category: "bot"; action: string; target: { kind: "bot"; id: string; name: string }; changed: string[] }): void;
}

export function createConnectionAsksHost({ store, requests, studio, identity, resources, accounts, approval, publicUrl, inbox, record, engineOf, companyApps, ...asking }: ConnectionAsksHostDeps) {
  const release = createResourceRelease(resources), profileOff = store.profileOff ?? (() => []), { people } = identity;
  const keyOf = (entry: string) => (isPersonKey(entry) ? entry : people.everyone().find((one) => one.email.toLowerCase() === entry.toLowerCase())?.key ?? entry);
  const ownerOf = (bot: BotRecord) => { const owner = botOwner(bot); return owner ? keyOf(owner) : null; };
  const may = (person: string, bot: BotRecord, item: string): boolean => {
    const viewer = studio.viewerOf(person);
    return viewer !== null && mayConnectItem({ profileOff, responds: respondsForBot }, viewer, bot, item);
  };
  const responsiblesOf = (bot: BotRecord) => {
    const structure = identity.org.read();
    return unitLine(structure.units, bot.unitId).flatMap((id) => [...(structure.people.get(id) ?? [])].flatMap(([person, role]) => (role === "responsible" ? [personKeyOf(person)] : [])));
  };
  const accountNotices = createAccountGoneNotices({
    bots: () => store.bots, inbox, ownerOf, responsiblesOf, managers: () => people.managersOfBots(), personApps: () => resources.personApps(), language: asking.language,
    // Who may save the bot's apps (routes/bot-patch.ts): who manages it, or who may edit it.
    may(person, bot) {
      const viewer = studio.viewerOf(person);
      return viewer !== null && viewer.visible.bot(bot.id) && (holds(viewer.auth, "bots.manage") || mayManageBot(viewer.auth, bot.id) || viewer.visible.level(bot.id) === "edit");
    },
  });
  companyApps(accountNotices.read);
  store.onChange((change) => { if (change.type === "bot" || change.type === "bot.deleted") accountNotices.changed(); });
  const notice = createConnectionNotice({
    bot: (id) => store.bot(id), inbox, ownerOf, may, language: asking.language, responsiblesOf,
    holdersOf: (item) => (isConnectionId(item) ? people.managersOfBots() : people.everyone().filter(({ key }) => people.permissionsOf(key)?.has("connectors.manage")).map(({ key }) => key)),
  });
  /** Never of a person's own bot: what they do with it is not an admin's to read. */
  const recorded = (action: string) => ({ auth }: StudioViewer, bot: BotRecord, item: string): void => {
    if (!bot.defaultBot?.person) record(auth, { category: "bot", action, target: { kind: "bot", id: bot.id, name: bot.name }, changed: [item] });
  };
  const lacksResource = (bot: BotRecord, key: ResourceKey) => (!resources.grants.granted(bot.id, key) ? "connection"
    : leavesOut(bot, key.startsWith("app:") ? "app" : "mcp", key.slice(4)) ? "limit" : null);

  const asks = createConnectionAsks({
    ...asking, store, requests, operations: studio.operations, viewer: studio.viewerOf, profileOff, responds: respondsForBot, approval, link: publicUrl,
    lacks(bot, item) {
      if (!isConnectionId(item)) return (capabilitiesOff(bot) as string[]).includes(item) ? "limit" : null;
      return !connectionsOf(bot).includes(item) ? "connection" : stillOff(bot, item, profileOff) ? "limit" : null;
    },
    resources: {
      find: async (name) => await release.resourceOf("mcp", name) ?? await release.resourceOf("app", name),
      lacks: lacksResource,
      async details(key, bot, say) {
        const name = key.slice(4);
        if (key.startsWith("mcp:")) return [say("server.connection.level.server")];
        const used = (await accounts())[name]?.flatMap(({ alias, email }) => alias ?? email ?? []) ?? [];
        return [bot.connectorScopes?.apps[name] === "read" ? say("server.connection.level.read") : say("server.connection.level.write"), ...(used.length ? [say("server.connection.accounts", { accounts: used.join(", ") })] : [])];
      },
    },
    messenger: (threadId) => cameByMessenger(store.activePath(threadId).findLast((line) => line.role === "user")),
    audience(bot, say) {
      const seen = audienceOf(bot), owner = ownerOf(bot);
      return audienceLine({
        everyone: storedVisibility(bot.visibility) === "everyone", group: bot.unitId ? unitName(bot.unitId) : null, inGroup: [...unitPeople(bot).keys()].map(keyOf),
        people: [...(owner ? [owner] : []), ...(typeof seen === "string" ? [] : seen.people.map(keyOf))], nameOf: (key) => people.byKey(key)?.name ?? "",
      }, say);
    },
    notify: notice.tell, denied: recorded("bot.connect-denied"), refused: recorded("bot.connect-refused"),
  });

  const connections = createBotConnections({
    bot: (id) => store.bot(id), requests, profileOff, responds: respondsForBot, engineOf, language: asking.language,
    may: (viewer, bot, item) => mayConnectItem({ profileOff, responds: respondsForBot }, viewer, bot, item),
  });

  // A server or an app reaches a bot by its group or by everyone's too: whoever has it now waits for it no more.
  resources.grants.subscribe(() => {
    for (const bot of store.bots) {
      const come = (requests.openFor(bot.id) ?? []).flatMap(({ item }) => (!isConnectionId(item) && lacksResource(bot, item as ResourceKey) !== "connection" ? [item] : []));
      if (come.length) requests.close(bot.id, come);
    }
  });

  return {
    ask: asks.ask,
    may,
    connectFirst: createConnectFirst({ bots: () => store.bots, sees: (person, botId) => Boolean(person && studio.viewerOf(person)?.visible.bot(botId)), ask: asks.ask }),
    /** The request was answered or went with its bot. */
    closed: notice.over,
    routes: createConnectionAskRoutes({ asks, connections, viewer: studio.viewer, language: asking.language }),
    /** Only dispatch inside the internal capability gate. */
    internal: ({ readBody, unattended, ...turn }: Omit<AskingTurn, "unattended"> & { unattended(): boolean; readBody(): Promise<unknown> }): RouteHandler => async ({ res, path, method, json }) => {
      if (method !== "POST" || path !== "/api/internal/connection-requests") return PASS;
      const { status, body } = await asks.ask({ ...turn, unattended: unattended() }, await readBody());
      return json(res, status, body);
    },
  };
}
export type ConnectionAsksHost = ReturnType<typeof createConnectionAsksHost>;
