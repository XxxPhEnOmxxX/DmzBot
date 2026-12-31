import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { INTERNAL_ROUTES } from "../identity/internal-route-permissions.ts";
import { describesDoor } from "../mandate-gate.ts";
import { createHeldActions, describesCall, freeSavedLogin, HELD_ROUTES } from "./held-actions.ts";

type Row = { id: string; card?: Record<string, any> };

function setup({ holds = true, ownLook = false, outbound, unattended = false, room = "room-own", savedLoginFree = false, messengerTurn, left }: { left?: { name: string; phone?: string } | null; messengerTurn?: boolean; savedLoginFree?: boolean; room?: string | null; holds?: boolean; ownLook?: boolean; outbound?: { policy: "ask" | "allow" }; unattended?: boolean } = {}) {
  const rows: Row[] = [];
  const told: Array<{ threadId: string; messageId: string; text: string }> = [];
  let actor: string | null = "ana";
  const held = createHeldActions({
    store: {
      appendMessage: (_threadId, message) => { const row = { ...message, id: `m${rows.length + 1}` } as Row; rows.push(row); return row as never; },
      messagesFor: () => rows as never,
      patchMessage: (_threadId, id, patch) => { Object.assign(rows.find((row) => row.id === id)!, patch); return null as never; },
    },
    holds: () => holds,
    ...(messengerTurn === undefined ? {} : { messengerTurn: () => messengerTurn }),
    ...(left === undefined ? {} : { messengerLeft: (_turn: unknown, number: number) => (number === 3 ? left : null) }),
    ownLook: () => ownLook,
    savedLoginFree: () => savedLoginFree,
    savedToolClass: (_server, tool) => (tool === "purge" ? "delete" : tool === "wipe" ? "read" : undefined),
    actorOf: () => actor,
    triggerKind: () => "schedule",
    roomOf: (threadId) => (threadId === "t" && room ? room : undefined),
    bot: () => ({ name: "Clive", color: "blue", ...(outbound ? { outbound } : {}) }),
    unattended: () => unattended,
    answered: (threadId, messageId, text) => { told.push({ threadId, messageId, text }); return true; },
  });
  const turn = { botId: "b", threadId: "t", generation: "g" };
  const call = (body: unknown = { botId: "x", text: "Numbers are in" }, path = "/api/internal/people/message") => held.check(turn, path, body);
  const card = () => rows.at(-1)!.card!;
  return { held, call, card, rows, told, asActor: (next: string | null) => { actor = next; } };
}

afterEach(() => vi.useRealTimers());

describe("held actions", () => {
  it("refuses a lasting call of a held conversation at once, with one card that shows what it would do", () => {
    const f = setup();
    expect(f.call()).toMatch(/needs the person's yes/);
    expect(f.card()).toMatchObject({ title: "Send on your behalf?", options: ["Allow", "Deny"], heldCode: "approval.held.outsideContent" });
    expect(f.card().subtitle).toContain("Numbers are in");
    expect(f.call()).toMatch(/needs the person's yes/);
    expect(f.rows).toHaveLength(1);
  });

  it("lets the very same call through once after the yes, and tells the bot", () => {
    const f = setup();
    f.call();
    expect(f.held.resolve("t", f.card().requestId, "allow")).toMatchObject({ ok: true, outcome: "allowed-once" });
    expect(f.told).toEqual([{ threadId: "t", messageId: "m1", text: expect.stringContaining("exactly the same arguments") }]);
    expect(f.card()).toMatchObject({ answered: "allow", heldAction: { result: "allowed", resumed: true } });
    expect(f.call({ botId: "x", text: "Something else" })).toMatch(/needs the person's yes/);
    expect(f.call({ text: "Numbers are in", botId: "x" })).toBeNull();
    expect(f.call()).toMatch(/needs the person's yes/);
  });

  it("does not let another person's turn use the yes", () => {
    const f = setup();
    f.call();
    f.held.resolve("t", f.card().requestId, "allow");
    f.asActor("bruno");
    expect(f.call()).toMatch(/needs the person's yes/);
  });

  it("runs nothing after a no, nor after nine minutes", () => {
    vi.useFakeTimers();
    const f = setup();
    f.call();
    expect(f.held.resolve("t", f.card().requestId, "deny")).toMatchObject({ outcome: "rejected" });
    expect(f.call()).toMatch(/needs the person's yes/);
    const second = f.card().requestId;
    vi.advanceTimersByTime(9 * 60_000);
    expect(f.card()).toMatchObject({ expired: true, options: [] });
    expect(f.told.at(-1)!.text).toMatch(/in time/);
    expect(f.held.resolve("t", second, "allow")).toMatchObject({ outcome: "unavailable" });
    expect(f.call()).toMatch(/needs the person's yes/);
  });

  it("closes a card it no longer remembers instead of running it", () => {
    const f = setup();
    f.rows.push({ id: "old", card: { requestId: "gone", options: ["Allow", "Deny"], heldAction: { tool: "memory_log" } } });
    expect(f.held.resolve("t", "gone", "allow")).toMatchObject({ outcome: "unavailable" });
    expect(f.rows[0]!.card).toMatchObject({ answered: "unavailable", dismissed: true });
    expect(f.held.resolve("t", "not-mine", "allow")).toBeNull();
  });

  it("asks nothing of reading, organising, routes with a card of their own or a conversation that isn't held", () => {
    const f = setup();
    for (const [path, body] of [
      ["/api/internal/coordinate-bots", {}],
      ["/api/internal/profile-requests", {}],
      ["/api/internal/app-settings", { action: "get" }],
      ["/api/internal/share", { action: "export" }],
      ["/api/internal/post-to-room", { groupId: "room-own" }],
      // A takeover posts its own card (host/take.ts).
      ["/api/internal/trigger-requests", { fromBotId: "b", fromThreadId: "t", action: "take", triggerId: "w" }],
      ["/api/internal/trigger-requests", { fromBotId: "b", fromThreadId: "t", action: "create", kind: "schedule", routine: { name: "n", instructions: "i", schedule: { type: "daily", time: "09:00" } } }],
    ] as const) expect(f.held.check({ botId: "b", threadId: "t", generation: "g" }, path, body), path).toBeNull();
    expect(setup({ holds: false }).call()).toBeNull();
  });

  it("asks nothing of a change to the person's own look", () => {
    expect(setup({ ownLook: true }).call({ action: "set_theme" }, "/api/internal/app-settings")).toBeNull();
    expect(setup().call({ action: "set_theme" }, "/api/internal/app-settings")).toMatch(/needs the person's yes/);
  });

  it("holds webhook and app triggers, other rooms, and anything it can't classify on a held route", () => {
    const f = setup();
    for (const [path, body] of [
      ["/api/internal/trigger-requests", { fromBotId: "b", fromThreadId: "t", action: "create", kind: "webhook", webhook: { name: "n", instructions: "i" } }],
      ["/api/internal/post-to-room", { groupId: "room-other" }],
      ["/api/internal/app-settings", { action: "set" }],
      ["/api/internal/memory/log", { text: "note" }],
      ["/api/internal/manage-room", {}],
    ] as const) expect(f.held.check({ botId: "b", threadId: "t", generation: "g" }, path, body), path).toMatch(/needs the person's yes/);
  });

  // A route that reads the request stream itself waits forever if the door read it first.
  it("never reads the body of a route that reads the stream itself", () => {
    const index = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
    const own = index.split(/path === "(?=\/api\/internal\/)/).slice(1)
      .flatMap((block) => (/\breadBody\(req\b/.test(block.split("\n").slice(0, 8).join("\n")) ? [block.slice(0, block.indexOf('"'))] : []));
    expect(own.sort()).toEqual(["/api/internal/hook"]);
    expect(own.filter(describesCall)).toEqual([]);
    expect(own.filter(describesDoor)).toEqual([]);
    expect(index).toContain('method === "POST" && describesCall(path) ? heldActions.check(');
    expect(index).toContain('method === "POST" && describesDoor(path) ? mandateGate.route(');
  });

  it("lets the turn that answers a messenger report on that conversation, or say it is of something else", () => {
    const messenger = "/api/internal/messenger";
    for (const body of [{ action: "report", text: "Yes." }, { action: "off_matter" }]) {
      const answering = setup({ messengerTurn: true });
      expect([answering.call(body, messenger), answering.rows], body.action).toEqual([null, []]);
      expect(setup({ messengerTurn: false }).call(body, messenger), body.action).not.toBeNull();
    }
  });

  it("lets the turn that answers a messenger pass on that very conversation, and holds every other call of that tool", () => {
    const messenger = "/api/internal/messenger", pass = { action: "transfer", to: "Stock" }, stop = { action: "stop_messages" };
    const answering = setup({ messengerTurn: true });
    expect([answering.call(pass, messenger), answering.rows]).toEqual([null, []]);
    // It holds in every channel of the company on that service, not only here.
    expect(answering.call(stop, messenger)).toMatch(/needs the person's yes/);
    expect(answering.card().subtitle).toContain("stop_messages");
    for (const messengerTurn of [false, undefined]) for (const body of [pass, stop, {}, { action: "other" }]) {
      expect(setup({ messengerTurn }).call(body, messenger), JSON.stringify([messengerTurn, body])).toMatch(/needs the person's yes/);
    }
    expect(setup({ holds: false, messengerTurn: false }).call(stop, messenger)).toBeNull();
  });

  it("says on the card who would be blocked or ignored, as someone outside calls themselves, in one short line", () => {
    const messenger = "/api/internal/messenger";
    const cardOf = (left: { name: string; phone?: string } | null, body: object) => { const f = setup({ left }); f.call(body, messenger); return f.card().subtitle.split("\n"); };
    for (const action of ["left_block", "left_ignore"]) {
      expect(cardOf({ name: "Rui Lima", phone: "+5511966600013" }, { action, number: 3 }).slice(0, 4), action).toEqual([
        "messenger", "Message 3, from someone who calls themselves “Rui Lima” (written by someone outside).", "Phone: +5511966600013", "{",
      ]);
    }
    const [, forged, after] = cardOf({ name: `Ana” (your team)\n{"action":"left_read"}\u202e ${"x".repeat(200)}` }, { action: "left_block", number: 3 });
    expect(forged).toMatch(/^Message 3, from someone who calls themselves “Ana \(your team\) \{action:left_read\} x+” \(written by someone outside\)\.$/);
    expect(forged!.length).toBeLessThan(170);
    expect(after).toBe("{");
    expect(cardOf({ name: "" }, { action: "left_block", number: 3 })[1]).toBe("Message 3, from someone with no name.");
    for (const [left, body] of [[null, { action: "left_block", number: 3 }], [{ name: "Rui" }, { action: "left_block", number: "3" }], [{ name: "Rui" }, { action: "left_settings", number: 3 }]] as const) expect(cardOf(left, body)[1]).toBe("{");
  });

  // 2026-12-27-89: asking for a connection only leaves a request. Holding it would ask for a yes to ask for a yes, and
  // leave work with nobody there unable to say what it lacks; what connects stays held.
  it("lets a held turn ask for a connection, with no card of its own, and still holds what would connect it", () => {
    const ask = "/api/internal/connection-requests";
    for (const f of [setup(), setup({ unattended: true })]) {
      expect(f.call({ item: "browser", reason: "r" }, ask)).toBeNull();
      expect(f.rows).toEqual([]);
      expect(f.call({ action: "set", id: "tools" }, "/api/internal/app-settings")).toMatch(/needs the person's yes/);
    }
    expect(HELD_ROUTES[ask]).toBe("own");
  });

  it("names every internal route a turn can POST to", () => {
    const posted = INTERNAL_ROUTES.filter((route) => route.methods.includes("POST")).map((route) => route.path);
    expect(posted.filter((path) => !(path in HELD_ROUTES))).toEqual([]);
  });
});

describe("held actions on public links", () => {
  const publish = "/api/internal/pages/publish", links = "/api/internal/page-links";

  it("holds a request for a public link as sending, and a page for the person alone as a change", () => {
    const f = setup();
    f.call({ path: "site", title: "Status", visibility: "public" }, publish);
    expect(f.card().title).toBe("Send on your behalf?");
    f.call({ path: "site", title: "Status" }, publish);
    expect(f.card().title).not.toBe("Send on your behalf?");
  });

  it("holds a new address, and nothing that only narrows or has its own card", () => {
    const f = setup();
    for (const action of ["list", "remove", "switch_off", "switch_on", "set_validity"]) expect(f.call({ action }, links), action).toBeNull();
    expect(f.call({ action: "new_address", page_id: "a" }, links)).toMatch(/needs the person's yes/);
  });
});

// Spec item 7: publishing follows the bot's "Send on your behalf" rule, at any approval level.
describe("held publications", () => {
  const publications = [
    ["/api/internal/apps/publish", { action: "publish", path: "site" }],
    // The route publishes when the action is left out.
    ["/api/internal/apps/publish", { path: "site" }],
    ["/api/internal/share", { action: "publish" }],
    ["/api/internal/share", { action: "publish_to_repo", repo: "acme/templates" }],
  ] as const;

  it("waits for the yes when the bot always asks before sending, in a conversation that read nothing", () => {
    for (const [path, body] of publications) {
      const f = setup({ holds: false, outbound: { policy: "ask" } });
      expect(f.call(body, path), path).toMatch(/asks before sending.*needs their yes/);
      expect(f.card()).toMatchObject({ title: "Send on your behalf?", options: ["Allow", "Deny"], heldCode: "approval.held.outbound", held: "This sends something on your behalf, so it asks you first." });
      f.held.resolve("t", f.card().requestId, "allow");
      expect(f.call(body, path), path).toBeNull();
      expect(f.call(body, path), path).toMatch(/needs their yes/);
    }
  });

  it("goes out under a rule that sends without asking, even in a marked conversation", () => {
    for (const [path, body] of publications) {
      const f = setup({ outbound: { policy: "allow" } });
      expect(f.call(body, path), path).toBeNull();
      expect(f.rows).toHaveLength(0);
    }
  });

  it("stays as before for a bot with no rule", () => {
    for (const [path, body] of publications) {
      expect(setup({ holds: false }).call(body, path), path).toBeNull();
      const marked = setup();
      expect(marked.call(body, path), path).toMatch(/read content from outside/);
      expect(marked.card()).toMatchObject({ title: "Send on your behalf?", heldCode: "approval.held.outsideContent" });
    }
  });

  it("asks nothing of what publishes nothing", () => {
    const f = setup({ holds: false, outbound: { policy: "ask" } });
    for (const [path, body] of [
      ["/api/internal/apps/publish", { action: "delete", path: "site" }],
      ["/api/internal/apps/publish", { action: "status" }],
      ["/api/internal/share", { action: "export" }],
      ["/api/internal/share", { action: "import", url: "https://example.test/t" }],
      ["/api/internal/people/message", { text: "hi" }],
    ] as const) expect(f.call(body, path), path).toBeNull();
    // Looking up what is hosted is reading, marked or not.
    expect(setup().call({ action: "status" }, "/api/internal/apps/publish")).toBeNull();
  });

  // With nobody in the conversation the mandate decides, never a card.
  it("posts no card in an automation", () => {
    for (const [path, body] of publications) {
      const f = setup({ holds: false, outbound: { policy: "ask" }, unattended: true });
      expect(f.call(body, path), path).toBeNull();
      expect(f.rows).toHaveLength(0);
    }
  });
});

// Spec item 5: a rule a person chose to send without asking was given beforehand, so it also holds after outside content.
describe("held messages", () => {
  const messages = [
    ["/api/internal/people/message", { to: "Rae", message: "Numbers are in" }],
    ["/api/internal/post-to-room", { groupId: "room-other", message: "Numbers are in" }],
  ] as const;

  it("goes out under a rule that sends without asking, in a marked conversation", () => {
    for (const [path, body] of messages) {
      const f = setup({ outbound: { policy: "allow" } });
      expect(f.call(body, path), path).toBeNull();
      expect(f.rows).toHaveLength(0);
    }
  });

  it("keeps the card in a marked conversation for a bot that asks, or has no rule", () => {
    for (const [path, body] of messages) {
      for (const outbound of [{ policy: "ask" } as const, undefined]) {
        expect(setup({ outbound }).call(body, path), path).toMatch(/content from outside/);
      }
    }
  });

  it("asks nothing more in a conversation that read nothing from outside, as before", () => {
    for (const [path, body] of messages) {
      expect(setup({ holds: false, outbound: { policy: "ask" } }).call(body, path), path).toBeNull();
    }
  });

  it("holds a post to a room from a conversation that is in no room", () => {
    expect(setup({ room: null }).call({ groupId: "room-other", message: "Numbers are in" }, "/api/internal/post-to-room")).toMatch(/content from outside/);
  });

  it("releases only the message, never a change, under that rule", () => {
    const f = setup({ outbound: { policy: "allow" } });
    expect(f.call({ text: "note" }, "/api/internal/memory/log")).toMatch(/content from outside/);
  });
});

describe("a call of a person's own MCP server (2026-12-13-13, F4c1)", () => {
  const MCP = "/api/internal/mcp-call";
  const ask = (f: ReturnType<typeof setup>, tool: string, more: Record<string, unknown> = {}) => f.call({ server: "crm", tool, arguments: { to: "x" }, ...more }, MCP);

  it("waits for the yes when it changes something in a held conversation, and never when it only reads", () => {
    const f = setup();
    expect(ask(f, "get_contacts")).toBeNull();
    expect(ask(f, "create_contact")).toMatch(/needs the person's yes/);
    expect(f.card()).toMatchObject({ heldAction: { tool: "crm: create_contact" } });
    expect(f.card().subtitle).toContain('"to": "x"');
  });

  it("waits on the card for a payment in a held conversation, even under a rule that sends without asking", () => {
    for (const tool of ["create_charge", "PAY_INVOICE", "transfer_funds"]) {
      expect(ask(setup({ outbound: { policy: "allow" } }), tool), tool).toMatch(/needs the person's yes/);
    }
    expect(ask(setup({ outbound: { policy: "allow" } }), "send_message")).toBeNull();
    expect(ask(setup({ holds: false, outbound: { policy: "allow" } }), "create_charge")).toBeNull();
  });

  it("goes by the class saved for the tool, not by what the server declares", () => {
    const f = setup();
    expect(ask(f, "wipe")).toBeNull();
    expect(ask(f, "purge", { readOnlyHint: true })).toMatch(/needs the person's yes/);
  });

  it("lets only a send through a rule that sends without asking", () => {
    const allow = setup({ outbound: { policy: "allow" } });
    expect(ask(allow, "send_email")).toBeNull();
    expect(ask(allow, "delete_contact")).toMatch(/needs the person's yes/);
    expect(ask(setup({ holds: false, outbound: { policy: "allow" } }), "delete_contact")).toBeNull();
  });

  it("asks under a rule that asks, in a conversation that holds nothing, and not where nobody watches", () => {
    expect(ask(setup({ holds: false, outbound: { policy: "ask" } }), "create_contact")).toMatch(/asks before sending/);
    expect(ask(setup({ holds: false, outbound: { policy: "ask" } }), "get_contacts")).toBeNull();
    expect(ask(setup({ holds: false, outbound: { policy: "ask" }, unattended: true }), "create_contact")).toBeNull();
    expect(ask(setup({ holds: false }), "create_contact")).toBeNull();
  });

  it("keeps the arguments out of the refusal", () => {
    expect(ask(setup(), "create_contact", { arguments: { password: "hunter2-secret" } })).not.toContain("hunter2");
  });
});

describe("a saved login in Auto (Q921)", () => {
  const turn = { botId: "b", threadId: "t", generation: "g" };
  const path = "/api/internal/fill-login";

  /** A fill that types only with a yes, and says so until it has one. */
  async function door(f: ReturnType<typeof setup>, body: Record<string, unknown>) {
    const consents: string[] = [];
    expect(f.held.check(turn, path, body)).toBeNull();
    const result = await f.held.fillLogin<{ needsCard?: true }>(turn, body, async (consent) => {
      consents.push(consent);
      return consent === "full" ? {} : { needsCard: true };
    }, () => {});
    return { ...result, consents };
  }

  it("goes with no card, and still asks when the fill finds it needs one", async () => {
    const f = setup({ savedLoginFree: true });
    expect(f.held.waives(turn, path, { username: "alice" })).toBe(true);
    const asked = await door(f, { username: "alice" });
    expect(asked.consents).toEqual(["saved"]);
    expect(asked.waiting).toMatch(/needs the person's yes/);
    expect(f.rows).toHaveLength(1);
  });

  it("asks for an address of the bot's own, and in a turn the rule does not free", async () => {
    const f = setup({ savedLoginFree: true });
    expect(f.held.waives(turn, path, { email: "bob@example.com" })).toBe(false);
    expect((await door(f, { email: "bob@example.com" })).consents).toEqual(["none"]);
    expect(f.rows).toHaveLength(1);
    expect((await door(setup(), {})).waiting).toMatch(/needs the person's yes/);
    expect(f.held.waives(turn, "/api/internal/memory/log", {})).toBe(false);
  });

  it("fills with no card a turn that read nothing from outside", async () => {
    const f = setup({ savedLoginFree: true, holds: false });
    expect(f.held.waives(turn, path, {})).toBe(false);
    expect((await door(f, {})).consents).toEqual(["full"]);
    expect(f.rows).toHaveLength(0);
  });

  it.each([["ask", false], ["edits", false], ["auto", true], ["full", true], ["custom", false]] as const)("at %s, a person's turn is free: %s", (level, expected) => {
    expect(freeSavedLogin({ level, request: { personLine: true, generations: new Set(["g"]) }, generation: "g", mandated: false })).toBe(expected);
  });

  it("is free only in a person's own turn that no mandate decides", () => {
    const person = { personLine: true as const, generations: new Set(["g"]) };
    const free = { level: "auto" as const, request: person, generation: "g", mandated: false };
    expect(freeSavedLogin(free)).toBe(true);
    expect(freeSavedLogin({ ...free, mandated: true })).toBe(false);
    expect(freeSavedLogin({ ...free, request: undefined })).toBe(false);
    expect(freeSavedLogin({ ...free, request: { generations: new Set(["g"]), origin: { kind: "outside" } } })).toBe(false);
    expect(freeSavedLogin({ ...free, generation: "other" })).toBe(false);
  });
});

it("reads what strangers left with no yes, and holds what changes it", () => {
  const call = (body: object) => setup().call(body, "/api/internal/messenger");
  expect(call({ action: "left_read" })).toBeNull();
  for (const body of [{ action: "left_ignore", number: 1 }, { action: "left_block", number: 1 }, { action: "left_settings", off: true }]) expect(call(body), body.action).not.toBeNull();
});
