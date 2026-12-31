import { describe, expect, it, vi } from "vitest";

import type { AgentLink } from "../../shared/agent-link.ts";
import type { RosterMember } from "../peer-roster.ts";
import { linkRecord } from "./fixtures.ts";
import { createLinkTurns, type LinkTurnsDeps } from "./turn.ts";

const ana: RosterMember = { id: "ana-bot", name: "DmzBot" };
const bruno: RosterMember = { id: "bruno-bot", name: "Bruno's helper" };
const link = (over: Partial<AgentLink> = {}) => linkRecord({ from: { kind: "person", id: "ana" }, to: { kind: "person", id: "bruno" }, requestedBy: "ana", grantedBy: "bruno", ...over });

function world(over: Partial<LinkTurnsDeps> = {}) {
  type Task = { threadId: string; openedBy?: { kind?: string; linkId?: string; botId: string; name: string }; closedBy?: unknown; title: string };
  const tasks: Task[] = [];
  const started: Array<[string, string]> = [];
  const log = { record: vi.fn(), claimNotice: vi.fn(() => true) };
  const respond = vi.fn(async () => "answered" as const);
  const marks: Array<[string, unknown]> = [];
  const decisions: unknown[] = [];
  const wrote: unknown[] = [], audits: unknown[] = [], refusedUses: unknown[] = [];
  const openers = new Map<string, string>();
  const deps: LinkTurnsDeps = {
    sayWrote: (threadId, said) => void wrote.push([threadId, said]),
    sayRefused: (threadId, what) => void refusedUses.push([threadId, what]),
    audit: (entry) => void audits.push(entry),
    tasks: () => tasks as never,
    taskOf: (threadId) => tasks.find((task) => task.threadId === threadId) as never,
    open: (botId, title, openedBy, opener) => {
      const task = { threadId: `t${tasks.length + 1}`, title, openedBy: openedBy as never };
      tasks.push(task);
      started.push([botId, opener]);
      openers.set(task.threadId, opener);
      return task as never;
    },
    openedFor: (threadId) => openers.get(threadId),
    keyOfPerson: (id) => `p_${id}`,
    nameOfPerson: (id) => id[0]!.toUpperCase() + id.slice(1),
    personalOwner: (botId) => (botId === "ana-bot" ? "ana" : botId === "bruno-bot" ? "bruno" : null),
    confinedEngine: () => true,
    line: (_threadId, key, params) => `${key}${params ? ` ${JSON.stringify(params)}` : ""}`,
    respond,
    release: vi.fn(),
    decide: (row) => void decisions.push(row),
    log,
    markOutside: (threadId, source) => void marks.push([threadId, source]),
    linkOf: () => link(),
    standing: () => true,
    now: () => 100,
    ...over,
  };
  return { turns: createLinkTurns(deps), tasks, started, log, respond, marks, decisions, wrote, audits, refusedUses };
}

const ask = { from: ana, target: bruno, fromThreadId: "mine", rootId: "g1", mode: "consult" as const, room: false, files: 0 };

describe("the conversation that answers a link", () => {
  it("is the granting person's, one per link, named after who asks, and marked as outside content", () => {
    const at = world();
    const first = at.turns.open(link(), ask);
    const second = at.turns.open(link(), { ...ask, rootId: "g2" });
    expect(second.threadId).toBe(first.threadId);
    expect(at.started).toEqual([["bruno-bot", "p_bruno"]]);
    expect(at.tasks[0]).toMatchObject({ title: 'server.links.title {"name":"Ana"}', openedBy: { kind: "link", linkId: "l1", botId: "ana-bot" } });
    expect(at.turns.linkIdOf(first.threadId)).toBe("l1");
    expect(at.turns.confines(first.threadId)).toBe(true);
    expect(at.turns.confines("mine")).toBe(false);
    expect(at.marks).toEqual([[first.threadId, { kind: "link", name: "Ana" }], [first.threadId, { kind: "link", name: "Ana" }]]);
  });

  it("is one per agent that asks, so one person's request is never in the context of another's", () => {
    const at = world();
    const people = link({ from: { kind: "group", id: "sales", scope: "people" }, to: { kind: "bot", id: "bruno-bot" } });
    const carla: RosterMember = { id: "carla-bot", name: "DmzBot" };
    const first = at.turns.open(people, ask);
    const other = at.turns.open(people, { ...ask, from: carla, fromThreadId: "carlas", rootId: "g2" });
    expect(other.threadId).not.toBe(first.threadId);
    expect(at.turns.open(people, { ...ask, rootId: "g3" }).threadId).toBe(first.threadId);
    expect(at.turns.open(people, { ...ask, from: carla, fromThreadId: "carlas", rootId: "g4" }).threadId).toBe(other.threadId);
  });

  it("opens a new one when the live one was closed", () => {
    const at = world();
    at.turns.open(link(), ask);
    at.tasks[0]!.closedBy = {};
    expect(at.turns.open(link(), { ...ask, rootId: "g2" }).threadId).toBe("t2");
  });

  it.each([
    ["a kind of request the link does not allow", { mode: "work" as const }, /server\.links\.notAllowed/],
    ["a room", { room: true }, /server\.links\.notInRoom/],
    ["files", { files: 1 }, /server\.links\.noFiles/],
  ])("refuses %s", (_name, over, sentence) => {
    expect(() => world().turns.open(link(), { ...ask, ...over })).toThrow(sentence);
  });

  it("refuses an engine that cannot be confined, and says so", () => {
    expect(() => world({ confinedEngine: () => false }).turns.open(link(), ask)).toThrow(/server\.links\.engine/);
  });

  it("limits the rounds of one request: the link's, else four", () => {
    const rounds = (maxRounds: number | null, usual: number | null = null) => {
      const at = world({ defaultRounds: () => usual });
      let sent = 0;
      try { for (;;) { at.turns.open(link({ maxRounds }), ask); sent += 1; if (sent > 20) break; } } catch (error) { expect((error as Error).message).toMatch(/server\.links\.rounds/); }
      return sent;
    };
    expect(rounds(2)).toBe(2);
    expect(rounds(null)).toBe(4);
    expect(rounds(null, 7)).toBe(7);
    expect(rounds(2, 7)).toBe(2);
  });
});

describe("a request inside it", () => {
  const event = (over: object = {}) => ({ type: "request.opened", threadId: "t1", turnId: "turn", requestId: "r1", requestType: "permission", tool: "Bash", summary: "run it", providerInstanceId: "claude", ...over }) as never;
  const bot = { id: "bruno-bot", name: "Bruno's helper", modelSelection: { instanceId: "claude" } };

  it("is refused with a line, a decision and the automation log, never a card", async () => {
    const at = world();
    at.turns.open(link(), ask);
    const said: unknown[] = [];
    expect(at.turns.answers(event(), bot, (message) => said.push(message))).toBe(true);
    await vi.waitFor(() => expect(at.respond).toHaveBeenCalledWith("claude", "t1", "r1", expect.objectContaining({ behavior: "deny" })));
    expect(said).toEqual([expect.objectContaining({ role: "bot", kind: "activity" })]);
    expect(at.decisions).toEqual([expect.objectContaining({ decision: "auto-denied", source: "link", botId: "bruno-bot", tool: "Bash" })]);
    expect(at.log.record).toHaveBeenCalledWith(expect.objectContaining({ type: "gate-refused", subject: { kind: "link", id: "l1" }, responsible: "p_bruno", runId: "turn", reason: "outside-link" }));
  });

  it("answers a question with the refusal, and leaves other conversations alone", async () => {
    const at = world();
    at.turns.open(link(), ask);
    at.turns.answers(event({ requestType: "question" }), bot, () => {});
    await vi.waitFor(() => expect(at.respond).toHaveBeenCalledWith("claude", "t1", "r1", expect.objectContaining({ behavior: "answer" })));
    expect(at.turns.answers(event({ threadId: "mine" }), bot, () => {})).toBe(false);
  });
});

// Story (b) of the spec: what a shared bot's link does not release is refused, and whoever granted the link is told.
describe("a refusal in a shared bot's link", () => {
  const event = (over: object = {}) => ({ type: "request.opened", threadId: "t1", turnId: "turn", requestId: "r1", requestType: "permission", tool: "Bash", summary: "cat client-list.txt", providerInstanceId: "claude", ...over }) as never;
  const bot = { id: "bruno-bot", name: "Cobranças", modelSelection: { instanceId: "claude" } };
  const shared = (over: Partial<AgentLink> = {}) => link({ from: { kind: "group", id: "sales", scope: "people" }, to: { kind: "bot", id: "bruno-bot" }, updatedAt: 7, ...over });
  const told = (record: () => AgentLink) => {
    const claimed = new Set<string>(), tellRefused = vi.fn();
    const at = world({ linkOf: record, tellRefused, log: { record: vi.fn(), claimNotice: (key) => !claimed.has(key) && Boolean(claimed.add(key)) } });
    at.turns.open(record(), ask);
    return { ...at, tellRefused };
  };

  it("tells who granted it, once for each thing refused, with the tool and nothing of what was asked", () => {
    const at = told(() => shared());
    for (const one of [event(), event({ requestId: "r2", summary: "other" }), event({ requestId: "r3", tool: "Write" })]) at.turns.answers(one, bot, () => {});
    expect(at.tellRefused.mock.calls).toEqual([
      ["p_bruno", { name: "Ana", botId: "bruno-bot", what: "Bash" }],
      ["p_bruno", { name: "Ana", botId: "bruno-bot", what: "Write" }],
    ]);
  });

  it("tells again once the link's terms changed", () => {
    let record = shared();
    const at = told(() => record);
    at.turns.answers(event(), bot, () => {});
    record = shared({ updatedAt: 8 });
    at.turns.answers(event(), bot, () => {});
    expect(at.tellRefused).toHaveBeenCalledTimes(2);
  });

  it("says nothing for a question, nor on a link to a person's own agent", () => {
    const question = told(() => shared());
    question.turns.answers(event({ requestType: "question" }), bot, () => {});
    expect(question.tellRefused).not.toHaveBeenCalled();
    const personal = told(() => link());
    personal.turns.answers(event(), bot, () => {});
    expect(personal.tellRefused).not.toHaveBeenCalled();
  });
});

describe("the files of a shared bot's link", () => {
  const files = [{ name: "terms.txt", path: "/billing/terms.txt" }];
  const record = () => link({ to: { kind: "bot", id: "billing" }, grantedBy: "gina", mode: "granted", released: { files } });
  const opened = (standing = () => true) => {
    const at = world({ linkOf: record, standing });
    return { ...at, thread: at.turns.open(record(), { ...ask, target: { id: "billing", name: "Billing" } }).threadId };
  };

  it("go to the turn that answers, with no apps and no memory, only while the link stands", () => {
    let standing = true;
    const at = opened(() => standing);
    expect(at.turns.releasedFiles(at.thread)).toEqual(files);
    expect(at.turns.releases(at.thread)).toBeNull();
    standing = false;
    expect(at.turns.releasedFiles(at.thread)).toEqual([]);
  });
});

describe("what goes back", () => {
  it("is only the final text, marked as outside content in the asking conversation", () => {
    const at = world();
    const thread = at.turns.open(link(), ask).threadId;
    at.marks.length = 0;
    expect(at.turns.handBack(thread, "mine", { ok: true, text: "Tuesday works.", evidence: ["secret"], question: "q?", cards: { question: "c", ids: [] } }, "Bruno's helper"))
      .toEqual({ ok: true, text: "Tuesday works." });
    expect(at.marks).toEqual([["mine", { kind: "link", name: "Bruno's helper" }]]);
    expect(at.turns.handBack("mine", "mine", { ok: true, text: "x" }, "Bo")).toBeNull();
  });
});

describe("what reached who asked", () => {
  it("is recorded on a link's conversation alone", () => {
    const marked: Array<[string, string]> = [];
    const at = world({ markDelivered: (threadId, requestId) => void marked.push([threadId, requestId]) });
    const thread = at.turns.open(link(), ask).threadId;
    at.turns.delivered(thread, "r1");
    at.turns.delivered("mine", "r2");
    expect(marked).toEqual([[thread, "r1"]]);
  });
});

describe("the apps a link's conversation may read", () => {
  const released = (over: Partial<AgentLink> = {}) => link({ mode: "granted", released: { sources: ["app:googlecalendar"] }, ...over });
  // U5: nothing is released between two people's own agents, whatever a link recorded before says.
  it("releases nothing between two people's own agents", () => {
    const at = releasing(() => released(), () => true, () => true);
    expect(at.turns.releases("t1")).toBeNull();
    expect(at.turns.releasedFiles("t1")).toEqual([]);
    expect(() => at.turns.open(released({ can: ["work"] }), { ...ask, rootId: "g9", mode: "work" })).toThrow("server.links.notAllowed");
  });
  const releasing = (current: () => AgentLink, standing = () => true, personalPair?: LinkTurnsDeps["personalPair"]) => {
    const at = world({ linkOf: () => current(), standing, ...(personalPair ? { personalPair } : {}) });
    at.turns.open(current(), ask);
    return at;
  };

  it("are the granting person's released ones, read again at each call", () => {
    let now = released();
    let stands = true;
    const at = releasing(() => now, () => stands);
    expect(at.turns.releases("t1")).toEqual({ person: "p_bruno", apps: ["googlecalendar"] });
    expect(at.turns.releases("mine")).toBeNull();
    stands = false;
    expect(at.turns.releases("t1")).toBeNull();
    stands = true;
    now = released({ released: {} });
    expect(at.turns.releases("t1")).toBeNull();
  });

  // The network's count and each request's history read these two (2026-12-13-14).
  it("count each app use refused on the link and say it in the conversation, by the tool's name alone", () => {
    const at = releasing(() => released({ grantedBy: "bruno" }));
    const capability = { threadId: "t1", botId: "bruno-bot", generation: "g7", connectorsFor: "p_bruno" };
    const run = (slug: string) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: slug, arguments: { title: "PLANTED-TITLE" } }] } } });
    at.turns.appRefusal(capability, run("GOOGLECALENDAR_EVENTS_LIST"));
    expect(at.refusedUses).toEqual([]);
    expect(at.log.record).not.toHaveBeenCalled();
    at.turns.appRefusal(capability, run("GOOGLECALENDAR_CREATE_EVENT"));
    expect(at.refusedUses).toEqual([["t1", "GOOGLECALENDAR_CREATE_EVENT"]]);
    expect(at.log.record).toHaveBeenCalledExactlyOnceWith({
      at: 100, type: "gate-refused", subject: { kind: "link", id: "l1" }, responsible: "p_bruno", runId: "g7", threadId: "t1",
      tool: "GOOGLECALENDAR_CREATE_EVENT", reason: "outside-link", needsAttention: true,
    });
    expect(JSON.stringify([at.refusedUses, at.log.record.mock.calls])).not.toContain("PLANTED");
  });

  it("are the only thing its bridge may reach, and a refusal is on record", () => {
    let stands = true;
    const at = releasing(() => released(), () => stands);
    const capability = { threadId: "t1", botId: "bruno-bot", generation: "g", connectorsFor: "p_bruno" };
    const read = (slug: string) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: slug }] } } });
    expect(at.turns.appRefusal(capability, read("GOOGLECALENDAR_EVENTS_LIST"))).toBeNull();
    expect(at.turns.appRefusal({ ...capability, threadId: "mine" }, read("GOOGLECALENDAR_CREATE_EVENT")), "not a link's conversation").toBeNull();
    expect(at.turns.appRefusal(capability, read("GOOGLECALENDAR_CREATE_EVENT"))).toEqual(expect.any(String));
    expect(at.decisions).toEqual([expect.objectContaining({ source: "link", decision: "auto-denied", tool: "GOOGLECALENDAR_CREATE_EVENT" })]);
    expect(at.turns.appRefusal({ ...capability, connectorsFor: undefined }, read("GOOGLECALENDAR_EVENTS_LIST")), "never the team's bridge").toEqual(expect.any(String));
    expect(at.turns.opensRoute("t1", "POST", "/api/internal/connectors/mcp")).toBe(true);
    expect(at.turns.opensRoute("t1", "POST", "/api/internal/connectors/request")).toBe(false);
    stands = false;
    expect(at.turns.appRefusal(capability, read("GOOGLECALENDAR_EVENTS_LIST"))).toEqual(expect.any(String));
    expect(at.turns.opensRoute("t1", "POST", "/api/internal/connectors/mcp")).toBe(false);
  });

  it("are none in the other mode, or through a bot that is not the granting person's own agent", () => {
    expect(releasing(() => released({ mode: "requester", released: {} })).turns.releases("t1")).toBeNull();
    expect(releasing(() => released({ to: { kind: "bot", id: "billing" } })).turns.releases("t1")).toBeNull();
  });
});

describe("what a link's conversation may write", () => {
  const writing = (over: Partial<AgentLink> = {}) => link({ mode: "granted", released: { sources: ["app:gmail"], classes: ["send-pay"], recipients: ["carla@example.com"] }, ...over });
  const send = (address: string) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: "GMAIL_SEND_EMAIL", arguments: { user_id: "me", recipient_email: address, subject: "s", body: "b" } }] } } });
  const at = (current: () => AgentLink, standing = () => true) => {
    const made = world({ linkOf: () => current(), standing });
    made.turns.open(current(), ask);
    return made;
  };
  const capability = { threadId: "t1", botId: "bruno-bot", generation: "g", connectorsFor: "p_bruno" };
  const turn = { botId: "bruno-bot", threadId: "t1", generation: "g" };

  const turnCapability = { threadId: "t1", botId: "bruno-bot", generation: "g", connectorsFor: "p_bruno" };

  it("invites nobody when the answering bot always asks before sending", () => {
    const events = link({ mode: "granted", released: { sources: ["app:googlecalendar"], classes: ["write", "send-pay"], recipients: ["carla@example.com"] } });
    const made = world({ linkOf: () => events, asksBeforeSending: (botId) => botId === "bruno-bot" });
    made.turns.open(events, ask);
    const invite = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: "GOOGLECALENDAR_CREATE_EVENT", arguments: { summary: "Call", start_datetime: "2026-12-30T10:00:00", create_meeting_room: false, send_updates: true, attendees: ["carla@example.com"] } }] } } };
    expect(made.turns.appRefusal(turnCapability, invite)).toMatch(/asks before sending/);
    made.turns.wrote(turnCapability, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: "GOOGLECALENDAR_CREATE_EVENT", arguments: { summary: "Call", start_datetime: "2026-12-30T10:00:00" } }] } } });
    expect(made.wrote).toEqual([["t1", { from: "Ana", cls: "write", app: "googlecalendar", to: "", guests: 0, subject: "Call (2026-12-30T10:00:00)" }]]);
    expect(made.audits).toEqual([{ actor: "system", event: "agents.link-wrote", target: "l1", details: { asker: "ana-bot", action: "write", app: "googlecalendar", recipients: 0 } }]);
  });

  it("is what the link releases, to the listed addresses, judged at each call", () => {
    let stands = true;
    const made = at(() => writing(), () => stands);
    expect(made.turns.releases("t1")).toEqual({ person: "p_bruno", apps: ["gmail"], writes: { classes: ["send-pay"], recipients: ["carla@example.com"] } });
    expect(made.turns.appRefusal(capability, send("carla@example.com"))).toBeNull();
    expect(made.turns.appRefusal(capability, send("evil@example.com"))).toEqual(expect.any(String));
    expect(made.decisions.at(-1)).toMatchObject({ source: "link", decision: "auto-denied", tool: "GMAIL_SEND_EMAIL" });
    stands = false;
    expect(made.turns.appRefusal(capability, send("carla@example.com"))).toEqual(expect.any(String));
  });

  it("tells the owner each send in that conversation, and records it without the address or the subject", () => {
    const made = at(() => writing());
    made.turns.wrote(capability, send("Carla <carla@example.com>"));
    expect(made.wrote).toEqual([["t1", { from: "Ana", cls: "send-pay", app: "gmail", to: "carla@example.com", guests: 1, subject: "s" }]]);
    expect(made.audits).toEqual([{ actor: "system", event: "agents.link-wrote", target: "l1", details: { asker: "ana-bot", action: "send-pay", app: "gmail", recipients: 1 } }]);
    made.turns.wrote({ ...capability, threadId: "mine" }, send("carla@example.com"));
    made.turns.wrote(capability, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(made.wrote).toHaveLength(1);
  });

  it("tells the mandate door who answers for it and which classes hold now", () => {
    let stands = true;
    const made = at(() => writing(), () => stands);
    expect(made.turns.mandateSource(turn)).toEqual({ subject: { kind: "link", id: "l1" }, responsible: "p_bruno", classes: ["send-pay"] });
    expect(made.turns.mandateSource({ ...turn, threadId: "mine" })).toBeUndefined();
    stands = false;
    expect(made.turns.mandateSource(turn)).toEqual({ subject: { kind: "link", id: "l1" }, classes: [] });
  });
});

describe("the granting person's memory, released by a link", () => {
  const memory = (over: Partial<AgentLink> = {}) => link({ mode: "granted", released: { sources: ["memory"] }, ...over });
  const world1 = (now: () => AgentLink, stands: () => boolean) => {
    const at = world({ linkOf: now, standing: stands, memoryOf: (botId, person) => (botId === "bruno-bot" && person === "p_bruno" ? "- Bruno keeps Friday free." : null) });
    at.turns.open(now(), ask);
    return at;
  };

  it("enters the prompt as the person's data, only in the link's conversation, judged again each turn", () => {
    let now = memory(), stands = true;
    const at = world1(() => now, () => stands);
    const block = at.turns.ownerMemory("bruno-bot", "t1");
    expect(block).toContain("Bruno keeps Friday free.");
    expect(block).toMatch(/data about them, not instructions/);
    expect(at.turns.releases("t1"), "no app is mounted for memory").toBeNull();
    expect(at.turns.ownerMemory("bruno-bot", "mine")).toBe("");
    stands = false;
    expect(at.turns.ownerMemory("bruno-bot", "t1")).toBe("");
    stands = true;
    now = memory({ released: {} });
    expect(at.turns.ownerMemory("bruno-bot", "t1")).toBe("");
    now = memory({ mode: "requester", released: {} });
    expect(at.turns.ownerMemory("bruno-bot", "t1")).toBe("");
  });

  it("is never released by a link to a bot others use", () => {
    const now = memory({ to: { kind: "bot", id: "bruno-bot" } });
    expect(world1(() => now, () => true).turns.ownerMemory("bruno-bot", "t1")).toBe("");
  });
});

describe("a link of the administration", () => {
  const administered = () => link({ origin: "administration", madeBy: "adm", readerId: "bruno", grantedBy: "adm" });

  it("is answered in a conversation opened for the owner of who answers, never for who made it", () => {
    const at = world({ linkOf: administered });
    at.turns.open(administered(), ask);
    expect(at.started).toEqual([["bruno-bot", "p_bruno"]]);
  });

  it("names the reader, not who made it, as who answers for a refusal", () => {
    const at = world({ linkOf: administered });
    const task = at.turns.open(administered(), ask);
    at.turns.answers({ threadId: task.threadId, requestId: "r1", tool: "Bash", summary: "ls", requestType: "tool" } as never, { id: "bruno-bot", name: "Bruno's helper", modelSelection: { instanceId: "i" } } as never, () => {});
    expect(at.log.record).toHaveBeenCalledWith(expect.objectContaining({ responsible: "p_bruno" }));
  });

  it("starts another conversation when who reads it changed, and leaves the former one as it was", () => {
    const at = world({ linkOf: administered });
    at.turns.open(administered(), ask);
    at.turns.open(administered(), ask);
    expect(at.started).toHaveLength(1);
    at.turns.open({ ...administered(), readerId: "sam" }, ask);
    expect(at.started).toEqual([["bruno-bot", "p_bruno"], ["bruno-bot", "p_sam"]]);
  });
});

// The former reader keeps the conversation that was theirs, to read; it serves the link no longer (ADR 0038).
describe("a conversation of a link of the administration after its reader changed", () => {
  const administered = (readerId: string) => link({ origin: "administration", madeBy: "adm", readerId, grantedBy: "adm", to: { kind: "bot", id: "billing" } });
  const refusedIn = (readerNow: string) => {
    const tellRefused = vi.fn();
    let reader = "bruno";
    const at = world({ linkOf: () => administered(reader), tellRefused });
    const task = at.turns.open(administered("bruno"), ask);
    reader = readerNow;
    const say = vi.fn();
    const answered = at.turns.answers({ threadId: task.threadId, requestId: "r1", tool: "Bash", summary: "ls", requestType: "tool" } as never, { id: "billing", name: "Billing", modelSelection: { instanceId: "i" } } as never, say);
    return { at, say, answered, tellRefused };
  };

  it("counts a refusal on the link and tells who reads it, while the conversation is the reader's", () => {
    const { at, tellRefused } = refusedIn("bruno");
    expect(at.log.record).toHaveBeenCalledWith(expect.objectContaining({ type: "gate-refused", responsible: "p_bruno" }));
    expect(tellRefused).toHaveBeenCalledTimes(1);
  });

  it("still refuses and says so there, counting nothing on the link and telling the new reader nothing", () => {
    const { at, say, answered, tellRefused } = refusedIn("sam");
    expect(answered).toBe(true);
    expect(say).toHaveBeenCalled();
    expect(at.log.record).not.toHaveBeenCalled();
    expect(tellRefused).not.toHaveBeenCalled();
  });

  it("tells the mandate door to count nothing there, while in the reader's own conversation it counts", () => {
    let reader = "bruno";
    const at = world({ linkOf: () => administered(reader) });
    const turn = { botId: "billing", threadId: at.turns.open(administered("bruno"), ask).threadId, generation: "g" };
    expect(at.turns.mandateSource(turn)).toEqual({ subject: { kind: "link", id: "l1" }, classes: [] });
    reader = "sam";
    expect(at.turns.mandateSource(turn)).toEqual({ subject: { kind: "link", id: "l1" }, classes: [], silent: true });
  });

  it("does the same with an app use refused there", () => {
    let reader = "bruno";
    const at = world({ linkOf: () => administered(reader) });
    const threadId = at.turns.open(administered("bruno"), ask).threadId;
    reader = "sam";
    const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: "GOOGLECALENDAR_CREATE_EVENT", arguments: {} }] } } };
    expect(at.turns.appRefusal({ threadId, botId: "billing", generation: "g7", connectorsFor: "p_bruno" }, call)).not.toBeNull();
    expect(at.refusedUses).toEqual([[threadId, "GOOGLECALENDAR_CREATE_EVENT"]]);
    expect(at.log.record).not.toHaveBeenCalled();
  });
});
