import { describe, expect, it } from "vitest";

import { appCallsToHold } from "../risk-gate.ts";
import { classOf } from "../action-class.ts";
import { appsReleased, grantsFor, LINK_APPS, relayRefusal, writesIn } from "./apps.ts";

const call = (name: string, args: unknown = {}) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
const many = (...slugs: string[]) => call("COMPOSIO_MULTI_EXECUTE_TOOL", { tools: slugs.map((tool_slug) => ({ tool_slug, arguments: {} })) });

describe("what a link's turn may ask of the connected apps", () => {
  it("lets through the protocol and the reads of a released app", () => {
    for (const method of ["initialize", "notifications/initialized", "ping", "tools/list"]) expect(relayRefusal({ method }, ["googlecalendar"])).toBeNull();
    expect(relayRefusal(many("GOOGLECALENDAR_EVENTS_LIST", "GOOGLECALENDAR_LIST_CALENDARS"), ["googlecalendar"])).toBeNull();
    expect(relayRefusal(call("GOOGLECALENDAR_EVENTS_LIST"), ["googlecalendar"])).toBeNull();
    expect(relayRefusal(many("GMAIL_FETCH_EMAILS"), ["gmail", "googlecalendar"])).toBeNull();
  });

  it.each([
    ["an app that was not released", many("GMAIL_FETCH_EMAILS")],
    ["a write of a released app", many("GOOGLECALENDAR_CREATE_EVENT")],
    ["one write among reads", many("GOOGLECALENDAR_EVENTS_LIST", "GOOGLECALENDAR_DELETE_EVENT")],
    ["a read nobody listed", many("GOOGLECALENDAR_ACL_LIST")],
    ["code in the apps' sandbox", call("COMPOSIO_REMOTE_WORKBENCH", { code_to_execute: "1" })],
    ["connecting an account", call("COMPOSIO_MANAGE_CONNECTIONS", { toolkits: ["googlecalendar"] })],
    ["searching for tools", call("COMPOSIO_SEARCH_TOOLS")],
    ["a batch with no tools", call("COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [] })],
    ["a call with no name", { method: "tools/call", params: {} }],
    ["another method", { method: "resources/read", params: {} }],
    ["a batch of frames", [many("GOOGLECALENDAR_EVENTS_LIST")]],
    ["nothing", null],
  ])("refuses %s", (_what, frame) => {
    expect(relayRefusal(frame, ["googlecalendar"])).toEqual(expect.any(String));
  });

  it("releases nothing for no app", () => {
    expect(relayRefusal(many("GOOGLECALENDAR_EVENTS_LIST"), [])).toEqual(expect.any(String));
  });

  it("reads which apps a link releases, and nothing it does not know", () => {
    expect(appsReleased({ sources: ["app:gmail", "app:googlecalendar", "app:slack", "gmail"] })).toEqual(["googlecalendar", "gmail"]);
    expect(appsReleased({})).toEqual([]);
  });

  it("offers only the reads of the released apps, within what the bot may use", () => {
    expect(grantsFor(undefined, ["googlecalendar"])).toEqual({ googlecalendar: { tools: ["GOOGLECALENDAR_EVENTS_LIST", "GOOGLECALENDAR_LIST_CALENDARS"] } });
    expect(grantsFor({ googlecalendar: { tools: ["GOOGLECALENDAR_EVENTS_LIST", "GOOGLECALENDAR_CREATE_EVENT"] } }, ["googlecalendar", "gmail"]))
      .toEqual({ googlecalendar: { tools: ["GOOGLECALENDAR_EVENTS_LIST"] } });
  });

  // A link's turn reads outside content and can answer no confirmation: a read the door held would be a read refused.
  it("lists no read that a conversation holding changes would hold", () => {
    const listed = Object.values(grantsFor(undefined, LINK_APPS)).flatMap((grant) => grant.tools as string[]);
    expect(listed.length).toBeGreaterThan(2);
    expect(appCallsToHold(listed.map((slug) => ({ slug })), "t")).toBeNull();
  });
});

// Writing on a link (L6b, Q896): a Gmail draft or a sent message, to addresses the owner listed and to nobody else.
describe("what a link's turn may write", () => {
  const one = (tool_slug: string, args: Record<string, unknown>) => call("COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug, arguments: args }] });
  const to = (address: string, over: Record<string, unknown> = {}) => ({ user_id: "me", recipient_email: address, subject: "s", body: "b", ...over });
  const released = (...classes: Array<"write" | "send-pay">) => ({ classes, recipients: ["carla@example.com", "dani@example.com"] });
  const refusal = (frame: unknown, write = released("write", "send-pay")) => relayRefusal(frame, ["gmail"], write);
  const DRAFT = "GMAIL_CREATE_EMAIL_DRAFT", SEND = "GMAIL_SEND_EMAIL";

  it("writes a draft or sends, each only with its own class", () => {
    expect(refusal(one(DRAFT, to("carla@example.com")), released("write"))).toBeNull();
    expect(refusal(one(SEND, to("carla@example.com")), released("write"))).toEqual(expect.any(String));
    expect(refusal(one(SEND, to("carla@example.com")), released("send-pay"))).toBeNull();
    expect(refusal(one(DRAFT, to("carla@example.com")), released("send-pay"))).toEqual(expect.any(String));
    expect(refusal(call(SEND, to("carla@example.com")))).toBeNull();
  });

  it("writes only to the listed addresses, in every field that addresses", () => {
    expect(refusal(one(SEND, to("Carla <CARLA@example.com.>", { cc: ["dani@example.com"], bcc: ["carla@example.com"], extra_recipients: ["dani@example.com"] })))).toBeNull();
    for (const over of [
      { recipient_email: "evil@example.com" }, { cc: ["evil@example.com"] }, { bcc: ["evil@example.com"] }, { extra_recipients: ["evil@example.com"] },
      { cc: "carla@example.com, evil@example.com" }, { extra_recipients: "evil@example.com" }, { recipient_email: "carla@example.com, evil@example.com" },
      { recipient_email: ["evil@example.com"] }, { cc: [{ address: "evil@example.com" }] },
    ]) {
      expect(refusal(one(SEND, to("carla@example.com", over))), JSON.stringify(over)).toEqual(expect.any(String));
    }
    expect(refusal(one(SEND, to(""))), "a send with no recipient").toEqual(expect.any(String));
  });

  it("says why an address outside ASCII or under xn-- is refused", () => {
    expect(refusal(one(SEND, to("carla@xn--exmple-cua.com")))).toMatch(/ASCII|xn--/);
    expect(refusal(one(DRAFT, to("carla@exаmple.com")))).toMatch(/ASCII|xn--/);
  });

  it("lets a draft have no recipient yet", () => {
    expect(refusal(one(DRAFT, { user_id: "me", recipient_email: "", body: "b" }))).toBeNull();
  });

  it.each([
    ["an argument nobody listed", one(SEND, to("carla@example.com", { attachment: { s3key: "x" } }))],
    ["another mailbox", one(SEND, to("carla@example.com", { user_id: "evil@example.com" }))],
    ["a revision of a draft", one("GMAIL_UPDATE_DRAFT", to("carla@example.com", { draft_id: "d" }))],
    ["deleting", one("GMAIL_DELETE_MESSAGE", { message_id: "m" })],
    ["a payment", one("STRIPE_CREATE_PAYMENT_INTENT", { amount: 1 })],
    ["one send among reads that goes elsewhere", call("COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: {} }, { tool_slug: SEND, arguments: to("evil@example.com") }] })],
    ["the old single shape", call("COMPOSIO_MULTI_EXECUTE_TOOL", { tool_slug: SEND, arguments: to("carla@example.com") })],
    ["more beside the batch", call("COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: SEND, arguments: to("carla@example.com") }], sync_response_to_workbench: true })],
    ["more beside a tool", call("COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: SEND, arguments: to("carla@example.com"), also: 1 }] })],
  ])("refuses %s", (_what, frame) => {
    expect(refusal(frame)).toEqual(expect.any(String));
  });

  it("writes nothing without a list, or with Gmail not released", () => {
    expect(refusal(one(SEND, to("carla@example.com")), { classes: ["send-pay"], recipients: [] })).toEqual(expect.any(String));
    expect(relayRefusal(one(SEND, to("carla@example.com")), ["googlecalendar"], released("send-pay"))).toEqual(expect.any(String));
  });

  it("offers the released writes beside the reads, within what the bot may use", () => {
    const offered = (own: Parameters<typeof grantsFor>[0], ...classes: Array<"write" | "send-pay">) => grantsFor(own, ["gmail"], classes).gmail?.tools as string[];
    expect(offered(undefined)).not.toContain(DRAFT);
    expect(offered(undefined, "write")).toContain(DRAFT);
    expect(offered(undefined, "write")).not.toContain(SEND);
    expect(offered(undefined, "send-pay")).toContain(SEND);
    expect(offered({ gmail: { tools: ["GMAIL_FETCH_EMAILS"] } }, "write", "send-pay")).toEqual(["GMAIL_FETCH_EMAILS"]);
  });
});

// An event on the owner's calendar (L6b, write); inviting someone sends them email, so it takes send-pay and a listed address.
describe("what a link's turn may put on the calendar", () => {
  const CREATE = "GOOGLECALENDAR_CREATE_EVENT";
  const one = (args: Record<string, unknown>, slug = CREATE) => call("COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: slug, arguments: args }] });
  const event = (over: Record<string, unknown> = {}) => ({ calendar_id: "primary", summary: "Call", start_datetime: "2026-12-30T10:00:00", event_duration_hour: 0, event_duration_minutes: 30, create_meeting_room: false, send_updates: false, ...over });
  const invite = (over: Record<string, unknown> = {}) => event({ attendees: ["carla@example.com"], send_updates: true, ...over });
  const released = (over: { classes?: Array<"write" | "send-pay">; recipients?: string[]; asksBeforeSending?: boolean } = {}) => ({ classes: ["write"] as Array<"write" | "send-pay">, recipients: [] as string[], ...over });
  const refusal = (frame: unknown, writes = released()) => relayRefusal(frame, ["googlecalendar"], writes);
  const inviting = released({ classes: ["write", "send-pay"], recipients: ["carla@example.com"] });

  it("creates an event on the main calendar with write, and without write it does not", () => {
    expect(refusal(one(event()))).toBeNull();
    expect(relayRefusal(one(event()), ["googlecalendar"])).toEqual(expect.any(String));
    expect(refusal(one(event()), released({ classes: ["send-pay"], recipients: ["carla@example.com"] }))).toEqual(expect.any(String));
    expect(relayRefusal(one(event()), ["gmail"], released())).toEqual(expect.any(String));
  });

  it("invites only listed addresses and only with send-pay, saying why not", () => {
    expect(refusal(one(invite()), inviting)).toBeNull();
    expect(refusal(one(invite({ attendees: ["Carla <CARLA@example.com>"] })), inviting)).toBeNull();
    expect(refusal(one(invite()))).toMatch(/invit.*email/i);
    expect(refusal(one(invite({ attendees: ["evil@example.com"] })), inviting)).toMatch(/listed/);
    expect(refusal(one(invite({ attendees: "carla@example.com, evil@example.com" })), inviting)).toEqual(expect.any(String));
    expect(refusal(one(invite({ attendees: ["carla@xn--exmple-cua.com"] })), inviting)).toMatch(/ASCII|xn--/);
    expect(refusal(one(invite()), { ...inviting, asksBeforeSending: true })).toMatch(/asks before sending/);
    expect(refusal(one(event()), { ...inviting, asksBeforeSending: true })).toBeNull();
  });

  it.each([
    ["another calendar", one(event({ calendar_id: "team@example.com" }))],
    ["a meeting room", one(event({ create_meeting_room: true }))],
    ["no word on the meeting room", one((({ create_meeting_room: _room, ...rest }) => rest)(event()))],
    ["updates sent with nobody invited", one(event({ send_updates: true }))],
    ["an argument nobody listed", one(event({ recurrence: ["RRULE:FREQ=DAILY"] }))],
    ["changing an event", one({ event_id: "e", summary: "x" }, "GOOGLECALENDAR_UPDATE_EVENT")],
    ["deleting an event", one({ calendar_id: "primary", event_id: "e" }, "GOOGLECALENDAR_DELETE_EVENT")],
    ["a quick add", one({ text: "lunch with evil@example.com" }, "GOOGLECALENDAR_QUICK_ADD")],
  ])("refuses %s", (_what, frame) => {
    expect(refusal(frame, inviting)).toEqual(expect.any(String));
  });

  it("offers the creation beside the reads only when released, within what the bot may use", () => {
    const offered = (...classes: Array<"write" | "send-pay">) => grantsFor(undefined, ["googlecalendar"], classes).googlecalendar?.tools as string[];
    expect(offered()).not.toContain(CREATE);
    expect(offered("write")).toContain(CREATE);
    expect(offered("send-pay")).not.toContain(CREATE);
    expect(grantsFor({ googlecalendar: { tools: ["GOOGLECALENDAR_EVENTS_LIST"] } }, ["googlecalendar"], ["write"]).googlecalendar!.tools).toEqual(["GOOGLECALENDAR_EVENTS_LIST"]);
  });

  it("says, of each event created, its title, when and who was invited", () => {
    expect(writesIn(one(invite()))).toEqual([{ cls: "write", app: "googlecalendar", to: ["carla@example.com"], subject: "Call (2026-12-30T10:00:00)" }]);
    expect(writesIn(one(event()))).toMatchObject([{ to: [] }]);
  });
});

// Deleting through a link (class `delete`): only what can be undone, one thing per call, and only when named.
describe("what a link's turn may delete", () => {
  const EVENT = "GOOGLECALENDAR_DELETE_EVENT", TRASH = "GMAIL_MOVE_TO_TRASH";
  const run = (...tools: Array<[string, Record<string, unknown>]>) => call("COMPOSIO_MULTI_EXECUTE_TOOL", { tools: tools.map(([tool_slug, args]) => ({ tool_slug, arguments: args })) });
  const event = { calendar_id: "primary", event_id: "ev1", send_updates: false }, mail = { message_id: "m1" };
  const deleting = { classes: ["delete"] as Array<"delete">, recipients: [] as string[] };
  const refusal = (frame: unknown, writes: Parameters<typeof relayRefusal>[2] = deleting) => relayRefusal(frame, ["googlecalendar", "gmail"], writes);

  it("removes one event from the main calendar or trashes one message, only with delete", () => {
    expect(refusal(run([EVENT, event]))).toBeNull();
    expect(refusal(run([TRASH, mail]))).toBeNull();
    expect(relayRefusal(run([TRASH, mail]), ["gmail"])).toEqual(expect.any(String));
    for (const writes of [{ classes: ["write", "send-pay"] as Array<"write" | "send-pay">, recipients: ["carla@example.com"] }]) {
      expect(refusal(run([EVENT, event]), writes)).toEqual(expect.any(String));
      expect(refusal(run([TRASH, mail]), writes)).toEqual(expect.any(String));
    }
    expect(relayRefusal(run([TRASH, mail]), ["googlecalendar"], deleting)).toEqual(expect.any(String));
    expect(refusal(run(["GOOGLECALENDAR_CREATE_EVENT", { summary: "x", create_meeting_room: false }]))).toEqual(expect.any(String));
  });

  it.each([
    ["two things at once", run([TRASH, mail], [TRASH, { message_id: "m2" }])],
    ["another calendar", run([EVENT, { ...event, calendar_id: "team@example.com" }])],
    ["an event deletion that emails guests", run([EVENT, { ...event, send_updates: true }])],
    ["no event named", run([EVENT, { calendar_id: "primary" }])],
    ["a list of messages", run([TRASH, { message_id: ["m1", "m2"] }])],
    ["another person's mailbox", run([TRASH, { ...mail, user_id: "carla@example.com" }])],
    ["an argument nobody listed", run([TRASH, { ...mail, permanently: true }])],
    ["deleting for good", run(["GMAIL_DELETE_MESSAGE", mail])],
    ["deleting in batch", run(["GMAIL_BATCH_DELETE_MESSAGES", { messageIds: ["m1"] }])],
    ["a whole thread", run(["GMAIL_MOVE_THREAD_TO_TRASH", { thread_id: "t" }])],
    ["a draft", run(["GMAIL_DELETE_DRAFT", { draft_id: "d" }])],
    ["a whole calendar", run(["GOOGLECALENDAR_CLEAR_CALENDAR", { calendar_id: "primary" }])],
    ["the calendar itself", run(["GOOGLECALENDAR_CALENDARS_DELETE", { calendar_id: "primary" }])],
  ])("refuses %s", (_what, frame) => {
    expect(refusal(frame)).toEqual(expect.any(String));
  });

  it("is classed as deleting at the mandate's door too", () => {
    for (const tool of [EVENT, TRASH]) expect(classOf({ threadId: "t", tool: "COMPOSIO_MULTI_EXECUTE_TOOL", args: { tools: [{ tool_slug: tool }] } })).toBe("delete");
  });

  it("is offered only when named, within what the bot may use, and says which thing went", () => {
    const offered = (classes: Array<"write" | "delete">) => { const given = grantsFor(undefined, ["googlecalendar", "gmail"], classes); return [...given.googlecalendar!.tools, ...given.gmail!.tools]; };
    expect(offered(["delete"])).toEqual(expect.arrayContaining([EVENT, TRASH]));
    expect(offered(["write"])).not.toContain(EVENT);
    expect(offered(["write"])).not.toContain(TRASH);
    expect(writesIn(run([EVENT, event]))).toEqual([{ cls: "delete", app: "googlecalendar", to: [], subject: "ev1" }]);
    expect(writesIn(run([TRASH, mail]))).toEqual([{ cls: "delete", app: "gmail", to: [], subject: "m1" }]);
  });
});
