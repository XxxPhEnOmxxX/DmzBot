import { describe, expect, it } from "vitest";

import { appCallsToHold } from "../risk-gate.ts";
import { appsReleased, grantsFor, LINK_APPS, relayRefusal } from "./apps.ts";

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
