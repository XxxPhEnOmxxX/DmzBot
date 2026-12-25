// What the conversation that answers a link (server/agent-links/turn.ts) takes from this server.
import { createLinkTurns, type LinkTurns, type LinkTurnsDeps } from "../agent-links/turn.ts";
import { linkStatus } from "../agent-links/policy.ts";
import { appendDecision } from "../decision-log.ts";
import { layerId, memberAudience } from "../audience.ts";
import type { MandateHost } from "./mandate.ts";
import { loadMemory } from "../workspace.ts";
import { serverLine } from "../server-lines.ts";
import { noticeTool } from "../chat-notices.ts";
import { sendsWithoutAsking } from "../outbound-hold.ts";
import type { AgentLinkStore } from "../identity/agent-links.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import type { ProviderRegistry } from "../harness/registry.ts";
import type { BotRecord, Store } from "../store.ts";
import { linkFacts, type LinkFactsDeps } from "./agent-link-facts.ts";
import { createLinkTurnFolders } from "./agent-link-folder.ts";

export interface LinkTurnsHostDeps {
  dataDir: string;
  store: Pick<Store, "bot" | "botByThread" | "taskByThread" | "tasks" | "createTask" | "messagesFor" | "patchMessage" | "appendMessage">;
  links: Pick<AgentLinkStore, "list" | "rounds" | "policy" | "audit" | "transaction">;
  people: Pick<PeopleDirectory, "everyone" | "canManageBots">;
  registry: Pick<ProviderRegistry, "get">;
  starters: { set(threadId: string, person: string): unknown };
  language(threadId: string): Parameters<typeof serverLine>[0];
  release(threadId: string): void;
  log: LinkTurnsDeps["log"];
  mandates: Pick<MandateHost, "registerLinkSource">;
  /** A notice in the person's Inbox. */
  deliver(personKey: string, news: { title: string; text: string; botId: string }): void;
  markOutside?: LinkTurnsDeps["markOutside"];
  appHeld?: LinkFactsDeps["appHeld"];
  manages: LinkFactsDeps["manages"];
  org: LinkFactsDeps["org"];
}

export interface LinkTurnsHost extends LinkTurns {
  /** The new folder of the attended turn about to start (agent-link-folder.ts), to be filled before the engine starts;
   * null outside a link's conversation. */
  openFolder(threadId: string, workspace: string | undefined): string | null;
  folder(threadId: string): string | null;
  closeFolder(threadId: string): void;
}

export function createLinkTurnsHost(deps: LinkTurnsHostDeps): LinkTurnsHost {
  const folders = createLinkTurnFolders(deps.dataDir);
  const facts = linkFacts({ people: deps.people, bot: (id) => deps.store.bot(id), manages: deps.manages, org: deps.org, appHeld: deps.appHeld });
  const turns = createLinkTurns({
    tasks: (botId) => deps.store.tasks(botId),
    taskOf: (threadId) => {
      const owner: BotRecord | null | undefined = deps.store.botByThread(threadId);
      return owner ? deps.store.taskByThread(owner.id, threadId) ?? undefined : undefined;
    },
    open: (botId, title, openedBy, opener) =>
      deps.store.createTask(botId, title, false, undefined, openedBy, "ask", undefined, undefined,
        (created) => deps.starters.set(created.threadId, opener)) ?? undefined,
    linkOf: (id) => deps.links.list().find((link) => link.id === id) ?? null,
    standing: (link) => linkStatus(link, facts, deps.links.policy(), Date.now()).status === "active",
    defaultRounds: () => deps.links.rounds(),
    keyOfPerson: facts.keyOfPerson,
    nameOfPerson: (id) => deps.people.everyone().find((person) => person.id === id)?.name ?? null,
    personalOwner: facts.personalOwner,
    confinedEngine: (botId) => {
      const bot = deps.store.bot(botId);
      return Boolean(bot && deps.registry.get(bot.modelSelection.instanceId)?.adapter.capabilities.guestTurns === "confined");
    },
    line: (threadId, key, params) => serverLine(deps.language(threadId), key, params),
    respond: async (instanceId, threadId, requestId, decision) =>
      await deps.registry.get(instanceId)?.adapter.respondToRequest(threadId, requestId, decision),
    release: deps.release,
    decide: (row) => appendDecision(deps.dataDir, row),
    log: deps.log,
    tellRefused: (person, { name, botId, what }) => {
      const language = deps.language(person);
      deps.deliver(person, { botId, title: serverLine(language, "server.links.news.title"), text: serverLine(language, "server.links.news.refusedUse", { name, bot: deps.store.bot(botId)?.name ?? "", what }) });
    },
    markOutside: deps.markOutside,
    sayWrote: (threadId, { from, cls, app, to, guests, subject }) => {
      const why = subject || "—", tool = app === "googlecalendar" ? noticeTool("chat.notice.linkEventMade", { from, why, count: guests }, { ok: true })
        : noticeTool(cls === "send-pay" ? "chat.notice.linkSent" : "chat.notice.linkDrafted", { from, to: to || "—", why }, { ok: true });
      deps.store.appendMessage(threadId, { role: "bot", kind: "activity", tool });
    },
    asksBeforeSending: (botId) => !sendsWithoutAsking(deps.store.bot(botId)?.outbound, true, false),
    audit: (entry) => deps.links.transaction(() => deps.links.audit(entry, Date.now())),
    markDelivered: (threadId, requestId) => {
      const line = deps.store.messagesFor(threadId).find((one) => one.roomRequest?.id === requestId && one.roomRequest.phase === "request");
      if (line) deps.store.patchMessage(threadId, line.id, { deliveredBack: true });
    },
    memoryOf: (botId, person) => loadMemory(layerId(botId, memberAudience(person)))?.text ?? null,
  });
  deps.mandates.registerLinkSource(turns.mandateSource);
  return Object.assign(turns, {
    openFolder: (threadId: string, workspace: string | undefined) => (workspace && turns.confines(threadId) ? folders.open(threadId, workspace) : null),
    folder: folders.of,
    closeFolder: folders.close,
  });
}
