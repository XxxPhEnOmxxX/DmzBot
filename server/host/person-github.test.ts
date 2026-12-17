// Each person's own GitHub in server mode (2026-12-17-21, PR 4): which person's sign-in a conversation's git may use,
// decided at each use from the harness's records.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createActingPeople, HandedPeople, type ActingLine, type DirectRequest } from "./acting-person.ts";
import { createPersonGithub } from "./person-github.ts";

const ANA = `p_${"a".repeat(22)}`, BRUNO = `p_${"b".repeat(22)}`;

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-person-github-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

function setup() {
  const lines: Record<string, ActingLine[]> = {};
  const requests: Record<string, DirectRequest> = {};
  const state = {
    owners: { "ana-chat": ANA, "ana-on-brunos": ANA, "bruno-chat": BRUNO } as Record<string, string>,
    bots: { "ana-chat": { id: "ana-bot" }, "ana-on-brunos": { id: "bruno-bot" }, "bruno-chat": { id: "ana-bot" }, room: { id: "ana-bot" } } as Record<string, { id: string }>,
    /** What teamConnections.serves answers: the lock, the person active and talking to the bot, their own bot or one they released. */
    serves: new Set([`${ANA}:ana-bot`, `${BRUNO}:ana-bot`]),
    available: true,
  };
  const say = (threadId: string, person: string | null, extra: Partial<ActingLine> = {}) => {
    const thread = (lines[threadId] ??= []);
    const line: ActingLine = { id: `${threadId}-${thread.length}`, at: thread.length + 1, role: "user", ...(person ? { sender: { id: person } } : {}), ...extra };
    thread.push(line);
    return line;
  };
  const start = (threadId: string, person: string | null, extra: Partial<DirectRequest> = {}) => {
    const line = say(threadId, person);
    requests[threadId] = { generation: "g1", generations: new Set(["g1"]), messageId: line.id, ...extra };
  };
  const acting = createActingPeople({
    store: { groupByThread: (threadId) => (threadId === "room" ? {} : undefined), messagesFor: (threadId) => lines[threadId] ?? [] },
    direct: (threadId) => requests[threadId], roomRun: () => undefined, handed: new HandedPeople(join(dir, "handed.json")),
  });
  const github = createPersonGithub({
    ownerOf: (threadId) => state.owners[threadId] ?? null,
    requester: (threadId, generation) => acting.requester(threadId, generation),
    botOf: (threadId) => state.bots[threadId],
    serves: (person, botId) => state.serves.has(`${person}:${botId}`),
    available: () => state.available,
  });
  return { github, state, say, start, lines };
}

describe("a person's GitHub in server mode", () => {
  it("serves their own turn in their own conversation with their own bot", () => {
    const { github, start } = setup();
    start("ana-chat", ANA);
    expect(github.actingFor("ana-chat")).toBe(ANA);
    expect(github.actingFor("ana-chat", "g1")).toBe(ANA);
    expect(github.actingFor("ana-chat", "an-older-turn")).toBeNull();
  });

  it("never serves another person's conversation, nor a room, nor a process with no conversation", () => {
    const { github, start } = setup();
    start("bruno-chat", BRUNO);
    start("room", ANA);
    // His conversation is his: never Ana's sign-in.
    expect(github.actingFor("bruno-chat")).toBe(BRUNO);
    expect(github.actingFor("room")).toBeNull();
    expect(github.actingFor("")).toBeNull();
    // Bruno writing as the request of Ana's conversation is not Ana.
    start("ana-chat", BRUNO);
    expect(github.actingFor("ana-chat")).toBeNull();
  });

  it("serves no routine or webhook, even in the person's own conversation", () => {
    const { github, start } = setup();
    start("ana-chat", ANA, { automation: { kind: "schedule" } });
    expect(github.actingFor("ana-chat")).toBeNull();
  });

  it("stops once another person writes into the turn or answers one of its cards", () => {
    const { github, start, say } = setup();
    start("ana-chat", ANA);
    say("ana-chat", BRUNO, { steered: true });
    expect(github.actingFor("ana-chat")).toBeNull();
    start("ana-chat", ANA);
    say("ana-chat", null, { role: "bot", card: { answered: "yes", answeredBy: { kind: "session", person: BRUNO } } });
    expect(github.actingFor("ana-chat")).toBeNull();
  });

  it("asks at each use whether the person's connection serves the bot: active, still talking to it, or released", () => {
    const { github, start, state } = setup();
    start("ana-on-brunos", ANA);
    expect(github.actingFor("ana-on-brunos")).toBeNull();
    state.serves.add(`${ANA}:bruno-bot`);
    expect(github.actingFor("ana-on-brunos")).toBe(ANA);
    state.serves.delete(`${ANA}:bruno-bot`);
    expect(github.actingFor("ana-on-brunos")).toBeNull();
  });

  it("serves nobody where the server cannot hold a personal connection", () => {
    const { github, start, state } = setup();
    start("ana-chat", ANA);
    state.available = false;
    expect(github.actingFor("ana-chat")).toBeNull();
  });
});
