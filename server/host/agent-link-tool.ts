// The server's side of the agent_link tool: who is behind the turn, the words each side reads and the internal route.
import type { LinkAbility, LinkEnd, LinkPolicy } from "../../shared/agent-link.ts";
import { defaultBotPerson } from "../../shared/default-bot.ts";
import { pointFile } from "../agent-links/files.ts";
import { newlyPaused } from "../agent-links/pauses.ts";
import { createLinkTool, type LinkName, type LinkNews, type LinkSaid, type LinkToolDeps, type LinkTurn } from "../agent-links/tool.ts";
import { noticeTool, type ChatNoticeKey } from "../chat-notices.ts";
import type { AgentLinkStore } from "../identity/agent-links.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { seesPerson } from "../identity/person-sight.ts";
import { PASS } from "../routes/table.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { BotRecord, Message } from "../store.ts";
import type { AutomationEvent } from "./automation-notices.ts";
import { linkFacts, type LinkFactsDeps } from "./agent-link-facts.ts";

export const AGENT_LINKS_PATH = "/api/internal/agent-links";

export interface AgentLinkToolHostDeps {
  store: AgentLinkStore;
  people: PeopleDirectory;
  manages: LinkFactsDeps["manages"];
  org: LinkFactsDeps["org"];
  appHeld?: LinkFactsDeps["appHeld"];
  /** Reads the person's connected apps before a release is judged. */
  readApps?(personKey: string): Promise<void>;
  bots(): readonly BotRecord[];
  tasks(botId: string): readonly { threadId: string; createdAt: number }[];
  appendMessage(threadId: string, message: Pick<Message, "role" | "kind" | "tool">): unknown;
  /** The person key whose request the turn serves. */
  requester(threadId: string, generation: string): string | null | undefined;
  personBehind(botId: string, threadId: string): boolean;
  privateTo(threadId: string): string | null;
  inRoom(threadId: string): boolean;
  answersLink(threadId: string): boolean;
  readOutside?(threadId: string): boolean;
  sees(personKey: string, bot: BotRecord): boolean;
  /** The folders, and attached files, a file may be released from in this conversation. */
  fileRoots?(botId: string, threadId: string): string[];
  /** A line in the person's Inbox. */
  deliver(personKey: string, news: { title: string; text: string; botId: string }): void;
  /** True the first time a key is asked for. */
  claimNotice(key: string): boolean;
  language(personKey: string): string | undefined;
}

const PARTS: Record<string, ChatNoticeKey> = {
  ask: "chat.notice.part.linkAsk", work: "chat.notice.part.linkWork", notify: "chat.notice.part.linkNotify",
  "ask,work": "chat.notice.part.linkAskWork", "ask,notify": "chat.notice.part.linkAskNotify",
  "work,notify": "chat.notice.part.linkWorkNotify", "ask,work,notify": "chat.notice.part.linkAll",
};
// Keyed by the apps in LINK_APPS order.
const READS: Record<string, ChatNoticeKey> = {
  googlecalendar: "chat.notice.part.linkReadsCalendar", gmail: "chat.notice.part.linkReadsMail", "googlecalendar,gmail": "chat.notice.part.linkReadsBoth",
};
// Keyed by the classes in LINK_CLASSES order.
const WRITES: Record<string, ChatNoticeKey> = {
  write: "chat.notice.part.linkWritesDraft", "send-pay": "chat.notice.part.linkWritesSend", "write,send-pay": "chat.notice.part.linkWritesBoth",
};
const POLICY: Record<LinkPolicy, ChatNoticeKey> = {
  owners: "chat.notice.part.linkPolicyOwners", admin: "chat.notice.part.linkPolicyAdmin", nobody: "chat.notice.part.linkPolicyNobody",
};
const ABILITY_ORDER: LinkAbility[] = ["ask", "work", "notify"];
const part = (can: readonly LinkAbility[]) => PARTS[ABILITY_ORDER.filter((one) => can.includes(one)).join()]!;
const SAID: Record<LinkSaid, ChatNoticeKey> = {
  invite: "chat.notice.linkInvited", accept: "chat.notice.linkAccepted", approve: "chat.notice.linkApproved", refuse: "chat.notice.linkDeclined",
  limit: "chat.notice.linkChanged", pause: "chat.notice.linkPaused", resume: "chat.notice.linkResumed", end: "chat.notice.linkEnded",
};
const UNSEEN: Record<Extract<LinkName, object>["unseen"], ServerLineKey> = {
  administration: "server.links.someAdministration", person: "server.links.somePerson",
};
const CAN: Record<LinkAbility, ServerLineKey> = { ask: "server.links.can.ask", work: "server.links.can.work", notify: "server.links.can.notify" };
/** The same news where who administers goes unnamed: the sentence opens with "the administration" and does not repeat it. */
const UNNAMED: Partial<Record<LinkNews, ServerLineKey>> = {
  administered: "server.links.news.administeredUnnamed", administeredOwn: "server.links.news.administeredOwnUnnamed", administeredGroup: "server.links.news.administeredGroupUnnamed",
  administeredGroups: "server.links.news.administeredGroupsUnnamed", administeredFromGroup: "server.links.news.administeredFromGroupUnnamed",
};

const NEWS: Record<LinkNews, ServerLineKey> = {
  invited: "server.links.news.invited", accepted: "server.links.news.accepted", awaitingAdmin: "server.links.news.awaitingAdmin", added: "server.links.news.added",
  refused: "server.links.news.refused", changed: "server.links.news.changed", paused: "server.links.news.paused",
  resumed: "server.links.news.resumed", ended: "server.links.news.ended",
  administered: "server.links.news.administered", administeredOwn: "server.links.news.administeredOwn", administeredGroup: "server.links.news.administeredGroup",
  administeredGroups: "server.links.news.administeredGroups", administeredFromGroup: "server.links.news.administeredFromGroup", removalAsked: "server.links.news.removalAsked",
};

export function createAgentLinkToolHost(deps: AgentLinkToolHostDeps) {
  const bot = (id: string) => deps.bots().find((one) => one.id === id && !one.hidden) ?? null;
  const facts = linkFacts({ people: deps.people, bot: (id) => deps.bots().find((one) => one.id === id), manages: deps.manages, org: deps.org, appHeld: deps.appHeld });
  const person = (id: string) => deps.people.byId(id);
  const idOf = (key: string | null | undefined) => (key ? deps.people.byKey(key)?.id ?? null : null);
  /** The person's own agent: where its news also lands, as a line in that conversation. */
  const ownAgent = (key: string, email: string) => deps.bots().find((one) => {
    const ref = !one.hidden && defaultBotPerson(one);
    return ref === key || ref === email;
  });

  const toolDeps: LinkToolDeps = {
    store: deps.store,
    facts,
    requester: ({ threadId, generation }) => idOf(deps.requester(threadId, generation)),
    personBehind: ({ botId, threadId }) => deps.personBehind(botId, threadId),
    privateTo: (threadId) => idOf(deps.privateTo(threadId)),
    inRoom: deps.inRoom,
    answersLink: deps.answersLink,
    pointFile: ({ botId, threadId }, path) => pointFile(path, deps.fileRoots?.(botId, threadId) ?? []),
    readOutside: deps.readOutside,
    people: () => deps.people.active(),
    bot,
    groups: () => [...(deps.org?.read().units.values() ?? [])].filter((unit) => !unit.archived),
    sees: (personId, botId) => {
      const who = person(personId), one = bot(botId);
      return Boolean(who && one && deps.sees(who.key, one));
    },
    say: (threadId, said, { from, to, can }) => {
      deps.appendMessage(threadId, { role: "bot", kind: "activity", tool: noticeTool(SAID[said], { from, to, why: part(can) }, { ok: true }) });
    },
    sayReads: (threadId, { from, apps, memory, writes, files, shared }) => {
      if (files) deps.appendMessage(threadId, { role: "bot", kind: "activity", tool: noticeTool(shared ? "chat.notice.linkBotFiles" : "chat.notice.linkFiles", { from, why: files.join(", ") }, { ok: true }) });
      if (apps.length) deps.appendMessage(threadId, { role: "bot", kind: "activity", tool: noticeTool(writes ? "chat.notice.linkReadsToo" : "chat.notice.linkReads", { from, why: READS[apps.join()]! }, { ok: true }) });
      if (memory) deps.appendMessage(threadId, { role: "bot", kind: "activity", tool: noticeTool("chat.notice.linkMemory", { from }, { ok: true }) });
      if (!writes) return;
      // One line per app written: the classes count for every app the link releases.
      const to = writes.recipients.join(", ");
      const gives = writes.classes.filter((cls) => cls !== "delete").join();
      if (writes.classes.includes("delete")) for (const app of apps) deps.appendMessage(threadId, { role: "bot", kind: "activity",
        tool: noticeTool(app === "gmail" ? "chat.notice.linkDeletesMail" : "chat.notice.linkDeletesEvents", { from }, { ok: true }) });
      if (gives && apps.includes("gmail")) deps.appendMessage(threadId, { role: "bot", kind: "activity", tool: noticeTool("chat.notice.linkWrites", { from, why: WRITES[gives]!, to }, { ok: true }) });
      if (apps.includes("googlecalendar") && writes.classes.includes("write")) deps.appendMessage(threadId, { role: "bot", kind: "activity", tool: writes.classes.includes("send-pay")
        ? noticeTool("chat.notice.linkWritesInvites", { from, to }, { ok: true }) : noticeTool("chat.notice.linkWritesEvents", { from }, { ok: true }) });
    },
    saySettings: (threadId, { rounds, policy }) => {
      deps.appendMessage(threadId, { role: "bot", kind: "activity", tool: noticeTool("chat.notice.linkSettings", { rounds, why: POLICY[policy] }, { ok: true }) });
    },
    claim: (key) => deps.claimNotice(key),
    seesPerson: (viewerId, personId) => {
      const who = person(viewerId), snapshot = deps.org?.read();
      if (!who) return false;
      // As the map (identity/person-sight.ts), for who is not the one asking: their permission is read here.
      if (viewerId === personId || deps.people.permissionsOf(who.key)?.has("people.manage")) return true;
      return Boolean(snapshot && seesPerson(snapshot, { kind: "turn" }, viewerId, personId));
    },
    tell: (personId, news, { name, can, from, to }) => {
      const who = person(personId);
      if (!who) return;
      const language = deps.language(who.key);
      const allowed = can ? ABILITY_ORDER.filter((one) => can.includes(one)).map((one) => serverLine(language, CAN[one])).join(", ") : "";
      const own = ownAgent(who.key, who.email);
      const mine = own?.name ?? "DmzBot";
      // An unnamed one stands as a mark first, so that it is written with a capital where it opens a sentence.
      const unseen: ServerLineKey[] = [];
      const word = (one: LinkName) => (typeof one === "string" ? one : `\u0001${unseen.push(UNSEEN[one.unseen]) - 1}\u0001`);
      const said = (at: string) => serverLine(language, unseen[Number(at)]!);
      const text = serverLine(language, typeof name !== "string" && name.unseen === "administration" ? UNNAMED[news] ?? NEWS[news] : NEWS[news], { name: word(name), can: allowed, from: word(from ?? mine), to: word(to ?? mine) })
        // oxlint-disable-next-line no-control-regex -- \u0001 marks where an unnamed party goes
        .replace(/(?<=^|\. )\u0001(\d)\u0001/g, (_, at: string) => said(at)[0]!.toUpperCase() + said(at).slice(1))
        // oxlint-disable-next-line no-control-regex -- \u0001 marks where an unnamed party goes
        .replace(/\u0001(\d)\u0001/g, (_, at: string) => said(at));
      deps.deliver(who.key, { title: serverLine(language, "server.links.news.title"), text, botId: own?.id ?? "" });
      // A personal DmzBot's main conversation is its first one, whichever is open now.
      const main = own && [...deps.tasks(own.id)].sort((a, b) => a.createdAt - b.createdAt)[0]?.threadId;
      if (main) deps.appendMessage(main, { role: "bot", kind: "activity", tool: noticeTool("chat.notice.linkNews", { text }, { ok: true }) });
    },
  };
  const tool = createLinkTool(toolDeps);
  const endName = (end: LinkEnd) => (end.kind === "person" ? person(end.id)?.name
    : end.kind === "bot" ? bot(end.id)?.name : deps.org?.read().units.get(end.id)?.name) ?? end.id;

  /** The links that just lost who granted them, as the paused automations are told (automation-notices.ts). */
  const paused = (): AutomationEvent["items"] => newlyPaused(deps.store, facts, Date.now()).map(({ link, grantor }) => {
    const author = facts.keyOfPerson(grantor);
    return {
      kind: "agent-link", id: link.id, name: `${endName(link.from)} → ${endName(link.to)}`,
      botId: link.to.kind === "bot" ? link.to.id : "", ...(author ? { author } : {}),
      reason: facts.personActive(grantor) ? "author-lacks-access" : "author-inactive",
    };
  });

  return {
    announce: tool.announce,
    botGone: tool.botGone,
    paused,
    /** Inside index.ts's /api/internal/ block: the bot, the conversation and the turn are the capability's. */
    async internal(ctx: {
      method: string; path: string; res: Parameters<Json>[0]; json: Json; turn: LinkTurn; readBody(): Promise<unknown>;
    }): Promise<typeof PASS | void> {
      if (ctx.path !== AGENT_LINKS_PATH) return PASS;
      if (ctx.method !== "POST") return ctx.json(ctx.res, 405, { error: "method not allowed" });
      const body = await ctx.readBody(), key = deps.requester(ctx.turn.threadId, ctx.turn.generation);
      if (key && body && typeof body === "object" && "use" in body) await deps.readApps?.(key);
      const answer = tool.run(ctx.turn, body);
      return ctx.json(ctx.res, answer.ok ? 200 : 409, answer.ok ? { text: answer.text } : { error: answer.text });
    },
  };
}

type Json = (res: import("node:http").ServerResponse, status: number, body: unknown) => void;
