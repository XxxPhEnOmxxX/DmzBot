// A person's permissions reach work they did not ask for here (another bot's handed-on work, a routine once it records
// its author), so server.manage alone never passes (2026-12-17-01). Composed with the real turn records and gate.
import { describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { readBotResponsibilityWith } from "../bot-responsibility.ts";
import { createActingPeople, HandedPeople, type ActingLine } from "./acting-person.ts";
import { createInternalTurnGate } from "./internal-turn-gate.ts";
import { createServerTurn } from "./server-turn.ts";

const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa", BRUNO = "p_bbbbbbbbbbbbbbbbbbbbbb";
const THREAD = "t-ana", GENERATION = "g1";
const turn = { botId: "nova", threadId: THREAD, generation: GENERATION };

type Request = { generation: string; generations: Set<string>; messageId?: string; automation?: unknown; automationRunId?: string; origin?: { kind: "user"; request: string; person?: string } | { kind: "outside" } };

function fixture(options: { request?: Partial<Request>; lines?: ActingLine[]; privateTo?: string | null; room?: boolean; actor?: string | null; owner?: string | null; active?: boolean } = {}) {
  const held = new Set<Permission>(["server.manage"]);
  const request: Request = { generation: GENERATION, generations: new Set([GENERATION]), messageId: "m1", origin: { kind: "user", request: "check" }, ...options.request };
  const lines: ActingLine[] = options.lines ?? [{ id: "m1", at: 1, role: "user", sender: { id: ANA } }];
  const actor = options.actor === undefined ? ANA : options.actor;
  const acting = createActingPeople({ store: { groupByThread: () => (options.room ? {} : undefined), messagesFor: () => lines }, direct: () => request, roomRun: () => undefined, handed: new HandedPeople("/nonexistent/handed.json") });
  const gate = createInternalTurnGate({ limits: () => ({ off: [], scope: undefined, computer: true }), people: { permissionsOf: () => held }, bot: () => ({ createdBy: "owner@example.test" }) as never, body: {} as never });
  const server = createServerTurn({ actorOf: () => actor, holds: gate.holds, privateTo: () => (options.privateTo === undefined ? ANA : options.privateTo), inRoom: () => Boolean(options.room),
    requester: acting.requester, direct: () => request, lines: () => lines, nameOf: () => "Ana",
    ownerOf: () => (options.owner === undefined ? ANA : options.owner), active: () => options.active !== false });
  return { server, held, lines };
}

describe("a turn that may act on the server", () => {
  it("is the person's own request in their own conversation", () => {
    expect(fixture().server.refusal(turn)).toBeNull();
  });

  it.each<[string, Parameters<typeof fixture>[0]]>([
    ["another bot's handed-on work", { request: { origin: { kind: "user", request: "check", person: ANA } }, lines: [{ id: "m1", at: 1, role: "user", peerAsk: {} }] }],
    ["handed-on work that names nobody", { lines: [{ id: "m1", at: 1, role: "user", peerAsk: {} }] }],
    ["a routine", { request: { automation: "schedule" } }],
    ["a routine's run", { request: { automationRunId: "run-1" } }],
    ["a webhook or an outside event", { request: { origin: { kind: "outside" } } }],
    ["another person's line joining the running turn", { lines: [{ id: "m1", at: 1, role: "user", sender: { id: ANA } }, { id: "m2", at: 2, role: "user", sender: { id: BRUNO }, steered: true }] }],
    ["a line sent into the turn by nobody the server can name", { lines: [{ id: "m1", at: 1, role: "user", sender: { id: ANA } }, { id: "m2", at: 2, role: "user", steered: true }] }],
    ["a turn of an earlier request", { request: { generations: new Set(["g0"]) } }],
  ])("is not %s, even when the resolved asker holds server.manage", (_name, options) => {
    const { server } = fixture(options);
    expect(server.refusal(turn)).toBe("server-request");
  });

  it("is not a handed-on room turn", () => {
    expect(fixture().server.may({ ...turn, roomHandoffId: "node-1" })).toBe(false);
  });

  it("says and shows nothing where others read", () => {
    for (const options of [{ room: true, privateTo: null }, { privateTo: null }, { privateTo: BRUNO }]) {
      const { server } = fixture(options);
      expect([server.refusal(turn), server.shows(turn)]).toEqual(["server-conversation", false]);
    }
  });

  it("asks for the permission as it is at each call", () => {
    const { server, held } = fixture();
    expect(server.may(turn)).toBe(true);
    held.delete("server.manage");
    expect(server.refusal(turn)).toBe("server-permission");
  });

  it("is refused to a turn nobody asked for", () => {
    expect(fixture({ actor: null }).server.refusal(turn)).toBe("server-request");
  });
});

describe("a turn in which an owner asks their own bot", () => {
  it("is the owner's own request in their own conversation, with no permission", () => {
    const { server, held } = fixture();
    held.clear();
    expect(server.ownBot(turn)).toBe(ANA);
  });

  it.each<[string, Parameters<typeof fixture>[0]]>([
    ["a colleague on the owner's bot", { owner: BRUNO }],
    ["a bot nobody owns", { owner: null }],
    ["a room", { room: true, privateTo: null }],
    ["a conversation others read", { privateTo: null }],
    ["a routine", { request: { automation: "schedule" } }],
    ["a webhook", { request: { origin: { kind: "outside" } } }],
    ["another bot's handed-on work", { lines: [{ id: "m1", at: 1, role: "user", peerAsk: {} }] }],
    ["an owner who was deactivated", { active: false }],
    ["a turn nobody asked for", { actor: null }],
  ])("is not %s", (_name, options) => {
    expect(fixture(options).server.ownBot(turn)).toBeNull();
  });
});

describe("a turn in which a person asks for themselves", () => {
  it("is the person's own request in their own conversation, with no permission and not owning the bot", () => {
    const { server, held } = fixture({ owner: BRUNO });
    held.clear();
    expect(server.asker(turn)).toBe(ANA);
  });

  it.each<[string, Parameters<typeof fixture>[0]]>([
    ["a room", { room: true, privateTo: null }],
    ["a conversation others read", { privateTo: null }],
    ["a routine", { request: { automation: "schedule" } }],
    ["a webhook", { request: { origin: { kind: "outside" } } }],
    ["another bot's handed-on work", { lines: [{ id: "m1", at: 1, role: "user", peerAsk: {} }] }],
    ["another person's line", { lines: [{ id: "m1", at: 1, role: "user", sender: { id: BRUNO } }] }],
    ["a turn nobody asked for", { actor: null }],
  ])("is not %s", (_name, options) => {
    expect(fixture(options).server.asker(turn)).toBeNull();
  });
});

describe("the responsible of the running bot's group", () => {
  it("asks as its owner would, and only in their own conversation", () => {
    readBotResponsibilityWith((id) => (id === "nova" ? { unitId: "u1" } : undefined), (person, unit) => person === ANA && unit === "u1");
    expect(fixture({ owner: BRUNO }).server.ownBot(turn)).toBe(ANA);
    for (const options of [{ owner: BRUNO, room: true, privateTo: null }, { owner: BRUNO, request: { automation: "schedule" } }, { owner: BRUNO, active: false }]) expect(fixture(options).server.ownBot(turn)).toBeNull();
    readBotResponsibilityWith(() => undefined, () => false);
    expect(fixture({ owner: BRUNO }).server.ownBot(turn)).toBeNull();
  });
});
