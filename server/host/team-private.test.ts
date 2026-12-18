import { mkdtempSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";

import { readBody } from "../harness/http.ts";
import { personKey } from "../person-key.ts";
import { createCloudTeamHost } from "./cloud-team-host.ts";
import { hiddenThreadRefusal, NO_SUCH_CONVERSATION } from "./team-private.ts";
import { createVisibilityHost } from "./visibility-host.ts";

const session = (userId: string) => ({ kind: "session", via: "cookie", scopes: ["client"], session: { id: userId, userId, identityPerson: true, email: `${userId}@acme.test` }, principal: { permissions: new Set() } }) as never;
const key = (userId: string) => personKey({ id: "", userId, identityPerson: true });

/** What Diego's request is refused with, when the bot's selected conversation is Ana's private one. */
async function diegoAsks(perPerson: boolean, path: string, query = "", body?: unknown): Promise<string | null> {
  const bot = { id: "helper", name: "Helper", threadId: "ana-chat", tasks: [{ threadId: "ana-chat" }, { threadId: "diego-chat" }] };
  const store = {
    bots: [bot], groups: [],
    bot: (id: string) => (id === bot.id ? bot : undefined), group: () => undefined,
    botByThread: (id: string) => (bot.tasks.some((task) => task.threadId === id) ? bot : undefined), groupByThread: () => undefined,
  };
  const team = createCloudTeamHost({ perPerson, dataDir: mkdtempSync(join(tmpdir(), "dmz-private-")), store, starters: new Map([["ana-chat", key("ana")], ["diego-chat", key("diego")]]), markers: new Set<string>() });
  const visibility = createVisibilityHost({ store: () => store as never, routines: () => null, perPerson, audiencesFor: (viewer) => team.audiencesFor(viewer), threadsReferencing: () => [] });
  const req = new PassThrough() as PassThrough & IncomingMessage;
  req.headers = { "content-type": "application/json" };
  const refused = hiddenThreadRefusal(req, path, new URLSearchParams(query), visibility.visibleTo(visibility.viewerFor(session("diego"))), () => bot.threadId);
  if (refused || body === undefined) return refused;
  const read = readBody(req);
  req.end(JSON.stringify(body));
  return read.then(() => null, (error: Error) => error.message);
}

describe("someone else's private chat", () => {
  it("is refused by path, by query, by body and as the selected conversation, like one that does not exist", async () => {
    expect(await diegoAsks(true, "/api/bots/helper/tasks/ana-chat")).toBe(NO_SUCH_CONVERSATION);
    expect(await diegoAsks(true, "/api/usage", "threadId=ana-chat")).toBe(NO_SUCH_CONVERSATION);
    expect(await diegoAsks(true, "/api/routines", "", { sourceThreadId: "ana-chat" })).toBe(NO_SUCH_CONVERSATION);
    // 2026-12-17-51: a plain message opens the sender's own conversation in its route; a widget's tap or an app's words do not.
    expect(await diegoAsks(true, "/api/bots/helper/messages", "", { text: "hello" })).toBeNull();
    expect(await diegoAsks(true, "/api/bots/helper/messages", "", { widgetAction: {} })).toBe(NO_SUCH_CONVERSATION);
    expect(await diegoAsks(true, "/api/bots/helper/messages", "", { appMessage: {} })).toBe(NO_SUCH_CONVERSATION);
  });

  it("is refused by every route that falls back to the selected conversation", async () => {
    for (const route of ["messages/guarded", "messages/m1/edit", "queue/q1", "queue/q1/steer", "compact", "start-fresh", "skill-review", "context", "active-branch", "respond", "always-allow", "interrupt", "read", "cards/m1"]) {
      expect(await diegoAsks(true, `/api/bots/helper/${route}`, "", {}), route).toBe(NO_SUCH_CONVERSATION);
    }
    expect(await diegoAsks(true, "/api/live/session", "", { botId: "helper" })).toBe(NO_SUCH_CONVERSATION);
  });

  it("leaves a person's own chat alone", async () => {
    expect(await diegoAsks(true, "/api/bots/helper/messages", "", { text: "hello", threadId: "diego-chat" })).toBeNull();
    expect(await diegoAsks(true, "/api/bots/helper/tasks/diego-chat")).toBeNull();
  });

  it("changes nothing in local mode", async () => {
    expect(await diegoAsks(false, "/api/bots/helper/tasks/ana-chat")).toBeNull();
    expect(await diegoAsks(false, "/api/usage", "threadId=ana-chat")).toBeNull();
    expect(await diegoAsks(false, "/api/routines", "", { sourceThreadId: "ana-chat" })).toBeNull();
    expect(await diegoAsks(false, "/api/bots/helper/messages", "", { text: "hello" })).toBeNull();
  });
});
