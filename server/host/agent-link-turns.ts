// What the conversation that answers a link (server/agent-links/turn.ts) takes from this server.
import { DEMANDS_TOOL } from "../drivers/agents-demands-tool.ts";
import { LINES_TOOL_NAMES } from "../drivers/agents-lines-tool.ts";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

import { copyPointed } from "../agent-links/files.ts";
import { ATTACHMENTS_DIR } from "../attachments.ts";
import { createLinkTurns, type LinkTurns, type LinkTurnsDeps } from "../agent-links/turn.ts";
import { betweenPersonal, linkStatus } from "../agent-links/policy.ts";
import { appendDecision } from "../decision-log.ts";
import { layerId, memberAudience } from "../audience.ts";
import type { MandateHost } from "./mandate.ts";
import { linkMemory } from "../agent-links/memory.ts";
import { workspaceDir } from "../workspace.ts";
import { serverLine } from "../server-lines.ts";
import { noticeTool } from "../chat-notices.ts";
import { sendsWithoutAsking } from "../outbound-hold.ts";
import type { AgentLinkStore } from "../identity/agent-links.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import type { ProviderRegistry } from "../harness/registry.ts";
import type { BotRecord, Store } from "../store.ts";
import type { SendTurnInput } from "../contracts.ts";
import { linkFacts, type LinkFactsDeps } from "./agent-link-facts.ts";
import { createLinkNotesHost, type LinkNotesHost, type LinkNotesHostDeps } from "./link-notes.ts";
import { createLinkTurnFolders } from "./agent-link-folder.ts";

export interface LinkTurnsHostDeps {
  dataDir: string;
  store: Pick<Store, "bot" | "botByThread" | "taskByThread" | "tasks" | "createTask" | "messagesFor" | "patchMessage" | "appendMessage">;
  links: Pick<AgentLinkStore, "list" | "rounds" | "policy" | "audit" | "transaction">;
  people: Pick<PeopleDirectory, "byId" | "byKey" | "keyOfEmail" | "canManageBots">;
  registry: Pick<ProviderRegistry, "get">;
  starters: { set(threadId: string, person: string): unknown; get(threadId: string): string | undefined };
  language(threadId: string): Parameters<typeof serverLine>[0];
  release(threadId: string): void;
  log: LinkTurnsDeps["log"];
  mandates: Pick<MandateHost, "registerLinkSource" | "originClasses">;
  /** A notice in the person's Inbox. */
  deliver(personKey: string, news: { title: string; text: string; botId: string }): void;
  markOutside?: LinkTurnsDeps["markOutside"];
  appHeld?: LinkFactsDeps["appHeld"];
  manages: LinkFactsDeps["manages"];
  org: LinkFactsDeps["org"];
  /** The other bot of this conversation operates this one (host/line-front.ts). */
  operatingBot(threadId: string): boolean;
  /** Where a note between two people's own bots lands, and what its card opens (link-notes.ts). */
  inbox: LinkNotesHostDeps["inbox"];
  tasks: LinkNotesHostDeps["tasks"];
  personOf: LinkNotesHostDeps["personOf"];
}

export interface LinkTurnsHost extends LinkTurns {
  notes: LinkNotesHost;
  /** The new folder of the attended turn about to start (agent-link-folder.ts), to be filled before the engine starts;
   * null outside a link's conversation. */
  openFolder(threadId: string, workspace: string | undefined): string | null;
  folder(threadId: string): string | null;
  closeFolder(threadId: string): void;
  /** Copies what the link releases of the person's files into the turn's folder; before the engine starts. */
  fillFolder(threadId: string): Promise<void>;
  /** What an attended turn mounts to send files back: the write in its folder and, of DmzBot's tools, attach_file; and
   * lines, line_act and demands for a bot that operates this one.
   * Only Claude Code holds a write to one folder; another engine answers in text. */
  turnMounts(threadId: string, engine: string, integrations: Integrations, agents: () => Agents): { integrations: Integrations; writeFolder?: string };
  /** What goes in the turn's text: the released files and where they are, and where it may write one; "" without them. */
  folderPrompt(threadId: string, engine: string): string;
}

type Integrations = NonNullable<SendTurnInput["integrations"]>;
type Agents = NonNullable<Integrations["agents"]>;

const ATTACH_ROUTE = "/api/internal/attach-file", LINE_ROUTES: ReadonlySet<string> = new Set(["GET /api/internal/lines", "POST /api/internal/line-act", "POST /api/internal/demands"]);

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
    openedFor: (threadId) => deps.starters.get(threadId),
    linkOf: (id) => deps.links.list().find((link) => link.id === id) ?? null,
    standing: (link) => linkStatus(link, facts, deps.links.policy(), Date.now()).status === "active",
    defaultRounds: () => deps.links.rounds(),
    personalPair: (link) => betweenPersonal(facts, link.from, link.to),
    keyOfPerson: facts.keyOfPerson,
    nameOfPerson: (id) => deps.people.byId(id)?.name ?? null,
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
    sayRefused: (threadId, what) => {
      deps.store.appendMessage(threadId, { role: "bot", kind: "activity", tool: noticeTool("chat.notice.linkRefused", { what: what.slice(0, 120) }, { ok: false }) });
    },
    sayWrote: (threadId, { from, cls, app, to, guests, subject }) => {
      const why = subject || "—", tool = cls === "delete" ? noticeTool(app === "gmail" ? "chat.notice.linkTrashedEmail" : "chat.notice.linkDeletedEvent", { from, why }, { ok: true })
        : app === "googlecalendar" ? noticeTool("chat.notice.linkEventMade", { from, why, count: guests }, { ok: true })
        : noticeTool(cls === "send-pay" ? "chat.notice.linkSent" : "chat.notice.linkDrafted", { from, to: to || "—", why }, { ok: true });
      deps.store.appendMessage(threadId, { role: "bot", kind: "activity", tool });
    },
    asksBeforeSending: (botId) => !sendsWithoutAsking(deps.store.bot(botId)?.outbound, true, false),
    audit: (entry) => deps.links.transaction(() => deps.links.audit(entry, Date.now())),
    markDelivered: (threadId, requestId) => {
      const line = deps.store.messagesFor(threadId).find((one) => one.roomRequest?.id === requestId && one.roomRequest.phase === "request");
      if (line) deps.store.patchMessage(threadId, line.id, { deliveredBack: true });
    },
    originClasses: (threadId, generation) => deps.mandates.originClasses(threadId, generation),
    memoryOf: (botId, person) => linkMemory(layerId(botId, memberAudience(person))),
  });
  deps.mandates.registerLinkSource(turns.mandateSource);
  /** Where a file of this agent may have been pointed from; an attached one is allowed by its own path alone. */
  const fileRoots = (botId: string, path: string): string[] => {
    const cwd = deps.store.bot(botId)?.cwd;
    return [workspaceDir(botId), join(deps.dataDir, "task-workspaces", botId), ...(cwd ? [cwd] : []), ...(dirname(path) === ATTACHMENTS_DIR ? [path] : [])];
  };
  const copied = new Map<string, string[]>();
  async function fillFolder(threadId: string): Promise<void> {
    copied.delete(threadId);
    const folder = folders.of(threadId), botId = deps.store.botByThread(threadId)?.id;
    if (!folder || !botId) return;
    const names: string[] = [];
    for (const [at, file] of turns.releasedFiles(threadId).entries()) {
      // One folder each, so that two files of one name both arrive.
      const into = join(folder, String(at + 1));
      mkdirSync(into, { mode: 0o700 });
      names.push(...(await copyPointed([file], into, fileRoots(botId, file.path))).map((name) => `${at + 1}/${name}`));
    }
    if (names.length) copied.set(threadId, names);
  }
  const note = (threadId: string): string => {
    const folder = folders.of(threadId), names = copied.get(threadId);
    return folder && names ? `\n\nFiles your person released for this request, copied to ${folder}: ${names.join(", ")}.` : "";
  };
  const sends = (threadId: string, engine: string) => (engine === "claudeAgent" && turns.inForce(threadId) ? folders.of(threadId) : null);
  const operates = (threadId: string) => turns.inForce(threadId) && deps.operatingBot(threadId);
  const { opensRoute } = turns;
  const notes = createLinkNotesHost({
    dataDir: deps.dataDir, store: deps.store, inbox: deps.inbox, tasks: deps.tasks, personOf: deps.personOf, language: deps.language, facts,
    standing: (link) => linkStatus(link, facts, deps.links.policy(), Date.now()).status === "active",
    hasRound: (link, rootId) => turns.hasRound(link, rootId), spend: (link, rootId) => turns.spend(link, rootId), linkOf: (id) => deps.links.list().find((link) => link.id === id) ?? null, keyOfPerson: facts.keyOfPerson, nameOfPerson: (id) => deps.people.byId(id)?.name ?? null,
    markOutside: (threadId, source) => deps.markOutside?.(threadId, source),
  });
  return Object.assign(turns, {
    notes,
    opensRoute: (threadId: string, method: string, path: string) => opensRoute(threadId, method, path)
      || (method === "POST" && path === ATTACH_ROUTE && folders.of(threadId) !== null && turns.inForce(threadId))
      || (LINE_ROUTES.has(`${method} ${path}`) && operates(threadId)),
    turnMounts: (threadId: string, engine: string, integrations: Integrations, agents: () => Agents) => {
      const writeFolder = sends(threadId, engine), only = [...(writeFolder ? ["attach_file"] : []), ...(operates(threadId) ? [...LINES_TOOL_NAMES, DEMANDS_TOOL] : [])];
      if (!only.length) return { integrations };
      const mounted = agents();
      return { integrations: { ...integrations, agents: { ...mounted, env: { ...mounted.env, DMZ_ONLY_TOOLS: only.join(",") } } }, ...(writeFolder ? { writeFolder } : {}) };
    },
    folderPrompt: (threadId: string, engine: string) => {
      const folder = sends(threadId, engine);
      // Both name the turn's folder, which changes every turn: they go in the turn's own text, never the system prompt.
      return note(threadId) + (folder ? `\n\nTo send a file back with your answer, write it inside ${folder} (the only place you can write) and call attach_file with its path. A file anywhere else is not sent.` : "");
    },
    openFolder: (threadId: string, workspace: string | undefined) => (workspace && turns.confines(threadId) ? folders.open(threadId, workspace) : null),
    folder: folders.of,
    closeFolder: folders.close,
    fillFolder,
  });
}
