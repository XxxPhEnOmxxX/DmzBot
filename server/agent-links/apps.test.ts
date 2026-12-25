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
