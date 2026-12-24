// The groups, wired into the server (ADR 0014): the screen's routes, the bot's two tools, the answer and Undo of their
// cards, and the notice for a group left with no responsible.

import { botOwner } from "../../shared/bot-owner.ts";
import { isPersonKey } from "../../shared/bot-access.ts";
import { chiefLevel, readPersonOrgWith } from "../chief-level.ts";
import { appendDecision } from "../decision-log.ts";
import type { createManages } from "../identity/manages.ts";
import type { Org } from "../identity/org.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { createOrgSetupRequests } from "../org-setup-requests.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createInternalOrgRoutes, orgCatalog, type OrgTurn } from "../routes/internal-org.ts";
import { createOrgRoutes } from "../routes/org.ts";
import { serverLine } from "../server-lines.ts";
import type { BotRecord, Store } from "../store.ts";
import type { AutomationLog } from "./automation-log.ts";
import type { AgentDenials } from "./agent-denials.ts";
import { readBotResponsibilityWith } from "../bot-responsibility.ts";
import { askerOf } from "./event-channel-view.ts";
import { createOrgHost } from "./org-host.ts";

export interface OrgSetupHostDeps {
  dataDir: string;
  identity: {
    org: Org;
    manages: ReturnType<typeof createManages>;
    people: PeopleDirectory;
    onPersonChanged(listener: (personIds: string[]) => void): () => void;
  };
  store(): Pick<Store, "bot" | "groupByThread" | "messagesFor" | "appendMessage" | "patchMessage">;
  log: AutomationLog;
  denials: Pick<AgentDenials, "deny">;
  unattended(threadId: string, generation: string): boolean;
  inbox(): { deliver(to: string, delivery: { kind: "message"; from: { name: string }; text: string; title: string; notify: "incident" }): unknown };
  language(person: string): string | undefined;
}

/** What the internal block of one call hands in. */
export interface OrgCall {
  capability: { botId: string; threadId: string; generation: string; actor?: string };
  /** Throws once the turn that asks is over. */
  requireActive(): void;
  /** The internal block's shared body reader. */
  readBody(): Promise<unknown>;
  /** Whether the conversation is still this bot's. */
  owns(botId: string, threadId: string): boolean;
}

export function createOrgSetupHost(deps: OrgSetupHostDeps) {
  const host = createOrgHost({
    org: deps.identity.org,
    manages: deps.identity.manages,
    people: deps.identity.people,
    // Bots join groups in 2026-12-13-11 F4: until then no group holds one.
    botsIn: () => 0,
    log: deps.log,
    tell: (person, { name }) => {
      const language = deps.language(person);
      deps.inbox().deliver(person, {
        kind: "message", from: { name: "DmzBot" }, notify: "incident",
        title: serverLine(language, "server.org.orphanTitle"),
        text: serverLine(language, "server.org.orphanNotice", { name }),
      });
    },
  });
  const requests = createOrgSetupRequests({
    org: host,
    language: deps.language,
    store: {
      messagesFor: (threadId) => deps.store().messagesFor(threadId),
      appendMessage: (threadId, message) => deps.store().appendMessage(threadId, message),
      patchMessage: (threadId, id, patch) => deps.store().patchMessage(threadId, id, patch),
    },
  });
  readBotResponsibilityWith((id) => deps.store().bot(id) ?? undefined, (person, unitId) => deps.identity.manages.respondsFor(person, unitId));
  readPersonOrgWith((person) => {
    try {
      return host.managesAny(person);
    } catch {
      return false;
    }
  });
  deps.identity.onPersonChanged(() => host.noticeOrphans());

  const ownerKey = (bot: BotRecord): string | null => {
    const owner = botOwner(bot);
    return owner && isPersonKey(owner) ? owner : null;
  };

  return {
    routes: createOrgRoutes({ org: host, changed: () => {} }),
    /** The team setup routes of one internal call; mount them before the Chief's. */
    internal(call: OrgCall) {
      const turn = (): OrgTurn => {
        call.requireActive();
        const { botId, threadId, generation, actor } = call.capability;
        const store = deps.store(), bot = store.bot(botId)!;
        const active = actor && deps.identity.people.isActive(actor) ? actor : undefined;
        return {
          botId, thread: threadId, ...(active ? { actor: active } : {}), owner: ownerKey(bot),
          unattended: deps.unattended(threadId, generation) || !call.owns(botId, threadId),
          chief: Boolean(chiefLevel(bot)),
          ...(store.groupByThread(threadId) ? { from: { botId, name: bot.name, color: bot.color } } : {}),
        };
      };
      return createInternalOrgRoutes({
        org: host, requests, turn, changed: () => {}, readBody: call.readBody,
        deny: () => deps.denials.deny(call.capability, "org.manage", "actor-lacks", "POST /api/internal/team-setup-requests"),
        decided: ({ botId, thread }, { requestId, detail, applied }) => appendDecision(deps.dataDir, {
          threadId: thread, requestId, botId, tool: "set_up_org", summary: detail, decision: applied ? "auto-approved" : "card-shown", source: applied ? "profile" : "no-grant",
        }),
      });
    },
    /** The `groups` of a Chief's catalog, when its person manages any. */
    catalog(actor: string | undefined) {
      return actor && deps.identity.people.isActive(actor) && host.managesAny(actor) ? orgCatalog(host, actor) : undefined;
    },
    answer: (args: { threadId: string; requestId: string; behavior: string; auth: RequestAuth }) =>
      requests.respond({ ...args, person: askerOf(args.auth) }),
    undo: (threadId: string, requestId: string, person: string | null | undefined) => requests.undo({ threadId, requestId, person: person ?? undefined }),
  };
}
