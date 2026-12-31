// MCP servers from the chat: the mcp_server route for one bot in one conversation, the card a change waits on below Full
// access, the Sign in card, and the servers as Settings lists them.
import { existsSync } from "node:fs";
import type { ServerResponse } from "node:http";

import { canUseMcpServer } from "../../shared/tool-scope.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import { appendDecision } from "../decision-log.ts";
import { json } from "../harness/http.ts";
import { mcpOAuthRedirectUri, type McpOAuthManager } from "../mcp-oauth.ts";
import { listMcpServers } from "../mcp-registry.ts";
import type { RequestAuth } from "../request-auth.ts";
import { applyMcpChange, otherBotsGiven, showMcpActivity, type InternalMcpDeps } from "../routes/internal-mcp.ts";
import type { BotRecord, Store } from "../store.ts";
import { serveReleaseAsks } from "../studio/asks.ts";
import { workspaceDir } from "../workspace.ts";
import type { McpConfig } from "./mcp-config.ts";
import { createMcpShareHost, type McpShareHostDeps } from "./mcp-share-host.ts";
import { McpRequestService, type McpCardAnswer } from "./mcp-requests.ts";
import type { McpServersHost } from "./mcp-servers-host.ts";
import { createMcpSignInCards } from "./mcp-sign-in-cards.ts";
import type { SecretCards } from "./secret-cards.ts";
import type { TeamConnectionsHost } from "./team-connections-host.ts";

export interface McpChatDeps extends Pick<McpShareHostDeps, "identity" | "mandates" | "readOutside" | "turns" | "studio"> {
  store: Store;
  cfg: AppConfig;
  mcpOAuth: McpOAuthManager;
  teamConnections: TeamConnectionsHost;
  mcpServersHost: McpServersHost;
  /** Built after this module, so read when used. */
  secretCards(): SecretCards;
  /** Built after this module, so read when used. */
  mcpConfig(): McpConfig;
  threadLanguage(threadId: string): string | undefined;
  answerCardNode(threadId: string, messageId: string, text: string): boolean;
  followCard(threadId: string, from: string, to: string): void;
  fullAccessForSource(botId: string, threadId: string): boolean;
  liveTurnByThread: ReadonlyMap<string, string>;
  broadcast(payload: Record<string, unknown>): void;
  publicOrigins(): ReadonlyArray<string | null | undefined>;
  threadVisible(auth: RequestAuth, threadId: string): boolean;
}

export function createMcpChat(deps: McpChatDeps) {
  const { store, cfg, mcpOAuth, teamConnections, mcpServersHost, threadLanguage, answerCardNode, fullAccessForSource, liveTurnByThread, broadcast } = deps;
  const shareFor = createMcpShareHost(deps);
  const mcpRequests = new McpRequestService({
    store, language: threadLanguage,
    needsManager: () => true,
    apply: async (request, fields, person) => {
      const bot = store.bot(request.botId);
      return bot ? applyMcpChange(mcpServerDeps(bot, request.threadId), request, fields, person) : { state: "failed", text: "This bot no longer exists." };
    },
    answer: answerCardNode,
    decide: (row) => appendDecision(DATA_DIR, { ...row, botName: store.bot(row.botId)?.name, tool: "mcp_server", source: row.decision === "card-shown" ? "no-grant" : "user" }),
  });

  // The map's view of a card that gives access (studio/asks.ts): only for who reads the conversation and could say yes.
  serveReleaseAsks(async ({ threadId, requestId, person }) => {
    const { people } = deps.identity;
    const request = mcpRequests.waiting(threadId, requestId, (permission) => people.isActive(person) && people.permissionsOf(person)?.has(permission) === true);
    if (request === "closed" || !request) return request;
    const bot = store.bot(request.botId), id = people.byKey(person)?.id;
    if (!bot || !id || !deps.studio().viewer(person)?.visible.thread(threadId)) return null;
    const share = shareFor(bot, threadId, undefined, { language: () => threadLanguage(threadId), propose: () => ({ text: "" }) });
    return { threadId, requestId, reason: "", ...((await share.seen(request, id)) ?? { nodes: [], preview: null }) };
  });

  const mcpSignInCards = createMcpSignInCards({
    store, cfg: () => cfg, mcpOAuth,
    personal: () => teamConnections.personMcp(),
    // A private chat's card doesn't name its bot; the chat is that bot's.
    turnPerson: (threadId, botId) => teamConnections.turnPerson(threadId, undefined, botId ?? store.botByThread(threadId)?.id),
    ownSignInUrl: (name, url) => teamConnections.ownTargets(name, url).signIn,
    ownPlace: () => (teamConnections.rules ? "in the Apps screen, under My connections" : undefined),
    oauthFor: (person) => teamConnections.people.oauth(person),
    personName: (person) => teamConnections.nameOf(person),
    publicOrigins: deps.publicOrigins,
    language: threadLanguage,
    answer: answerCardNode,
    followCard: deps.followCard,
    threadVisible: deps.threadVisible,
    changed: () => broadcast({ kind: "mcp.changed" }),
  });

  async function resolveAndSendMcp(res: ServerResponse, args: McpCardAnswer): Promise<boolean> {
    const outcome = await mcpRequests.respond(args);
    if (!outcome) return false;
    json(res, outcome.status, outcome.body);
    return true;
  }

  /** The mcp_server route for one bot in one conversation. `generation` is the live turn's; absent when the person's answer
   * to a card applies the change. */
  function mcpServerDeps(sender: BotRecord, threadId: string, generation?: string): Omit<InternalMcpDeps, "readBody"> {
    const from = store.groupByThread(threadId) ? { botId: sender.id, name: sender.name, color: sender.color } : undefined;
    return {
      sender, threadId,
      fullAccess: () => fullAccessForSource(sender.id, threadId),
      teamAdmin: () => teamConnections.actsForAdmin(threadId, generation),
      // With no generation a card's answer is applying: a person is there.
      unattended: () => generation !== undefined && deps.mandates().unattended({ botId: sender.id, threadId, generation }) !== null,
      canUse: (name) => canUseMcpServer(sender.toolScope, name),
      released: (name) => mcpServersHost.released(sender.id, name),
      share: shareFor(sender, threadId, generation, {
        language: () => threadLanguage(threadId),
        propose: ({ subtitle, ...proposal }) => mcpRequests.propose({ ...proposal, botId: sender.id, threadId }, subtitle, undefined, from),
      }),
      config: deps.mcpConfig(), cfg: () => cfg, personal: () => teamConnections.personMcp(),
      authState: (name, url) => mcpOAuth.authState(name, url),
      signOut: async (name, url) => { await mcpOAuth.signOut(name, url); broadcast({ kind: "mcp.changed" }); },
      testAs: (name, url) => {
        const person = teamConnections.turnPerson(threadId, generation, sender.id);
        return person ? teamConnections.people.connection(person, name, url) : null;
      },
      redeem: (body, server, own) => deps.secretCards().redeemMcpServer(body, sender.id, threadId, server, own),
      ownKey: (name, { person, item, header }) => {
        // Security: theirs only while this turn is theirs, in their chat, with a bot they let use their connections.
        if (teamConnections.turnPerson(threadId, generation, sender.id) !== person) return null;
        return (url) => {
          teamConnections.scopes.set("mcp", name, "person");
          teamConnections.people.putKey(person, teamConnections.people.emailOf(person) ?? "", name, { url: teamConnections.ownTargets(name, url).key, header, value: "", vaultItem: item });
        };
      },
      addToBotList: (name) => { const bot = store.bot(sender.id); if (bot?.mcpServers) store.patchBot(bot.id, { mcpServers: [...new Set([...bot.mcpServers, name])] }); },
      botAdd: (current, body) => mcpServersHost.botAdd(current, body, sender.id),
      botKeep: (server) => mcpServersHost.botKeep(server, sender.id),
      ownCwd: () => (existsSync(workspaceDir(sender.id)) ? workspaceDir(sender.id) : DATA_DIR),
      decide: (summary, applied) => appendDecision(DATA_DIR, { threadId, botId: sender.id, botName: sender.name, tool: "mcp_server", summary, decision: "auto-approved", source: applied }),
      activity: (label, call) => showMcpActivity(store, { threadId, turnId: liveTurnByThread.get(threadId), ...(from ? { from } : {}) }, call, label),
      language: () => threadLanguage(threadId),
      usedBy: (name) => otherBotsGiven(store.bots, sender, (bot) => mcpServersHost.given(bot).includes(name) && canUseMcpServer(bot.toolScope, name)),
      requestApproval: ({ action, name, subtitle, targetHash, fields }) => mcpRequests.propose({ action, name, botId: sender.id, threadId, targetHash }, subtitle, fields, from),
      requestSignIn: (name, server) => mcpSignInCards.request({ bot: sender, threadId, ...(from ? { from } : {}) }, name, server),
    };
  }

  function mcpServerResponse() {
    const servers = listMcpServers(cfg.mcpServers).map((server) => {
      if (!("url" in server)) return server;
      const auth = mcpOAuth.authState(server.name, server.url);
      const listed = server.oauth ? { ...server, oauth: { ...server.oauth, redirectUri: server.oauth.redirectUri ?? mcpOAuthRedirectUri(server.url), redirectUriDefault: !server.oauth.redirectUri } } : server;
      return auth === "none" ? listed : { ...listed, auth };
    }).map(mcpServersHost.listing);
    return { servers };
  }
  return { mcpRequests, mcpSignInCards, mcpServerDeps, resolveAndSendMcp, mcpServerResponse };
}
