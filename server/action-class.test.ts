import { describe, expect, it } from "vitest";

import { EMAIL_TOOL_NAMES } from "../shared/email.ts";
import { WATCHER_OPTIONS_CARD_BOT_ID } from "../shared/options-card.ts";
import { type ClassOfCall, classOf, declaredActions, pickOverride } from "./action-class.ts";
import { DATA_TOOLS } from "./data/tools.ts";
import { availableTools, type CatalogProfile } from "./drivers/agents-catalog.ts";

const of = (tool: string, more: Partial<ClassOfCall> = {}) => classOf({ tool, args: {}, threadId: "t", ...more });
const act = (tool: string, action: string) => of(tool, { server: "agents", args: { action } });

describe("classOf on a tool of an outside server, by its name", () => {
  const mcp = (tool: string, more: Partial<ClassOfCall> = {}) => of(tool, { server: "crm", ...more });

  it("is free when the name starts with a read verb", () => {
    for (const tool of ["get_invoice", "list_orders", "search_contacts", "getCustomer"]) expect(mcp(tool)).toBeNull();
    expect(of("mcp__crm__get_invoice")).toBeNull();
    expect(of("GMAIL_FETCH_EMAILS")).toBeNull();
  });

  it("recognises sending and paying", () => {
    for (const tool of ["send_message", "create_invoice", "publish_post", "charge_card", "share_file", "invoke_api_endpoint"]) expect(mcp(tool)).toBe("send-pay");
    expect(of("GMAIL_SEND_EMAIL")).toBe("send-pay");
  });

  it("recognises deleting, also when what is deleted is something that was posted", () => {
    for (const tool of ["delete_record", "remove_item", "purge_queue", "delete_post", "bulk_delete"]) expect(mcp(tool)).toBe("delete");
    expect(of("GMAIL_DELETE_MESSAGE")).toBe("delete");
  });

  it("recognises giving and taking access", () => {
    for (const tool of ["grant_role", "revoke_token", "add_member", "remove_collaborator", "update_permissions"]) expect(mcp(tool)).toBe("grant-access");
  });

  it("counts whatever it does not recognise as a write", () => {
    for (const tool of ["update_order", "reconcile", "create_task", "run"]) expect(mcp(tool)).toBe("write");
    // A name of DmzBot's own on someone else's server earns nothing.
    expect(mcp("list_bots")).toBeNull();
    expect(mcp("memory_update", { args: { action: "remove" } })).toBe("write");
    expect(mcp("decide")).toBe("write");
  });
});

describe("classOf with what the server declares, and what a person said", () => {
  const mcp = (tool: string, more: Partial<ClassOfCall> = {}) => of(tool, { server: "crm", ...more });

  it("takes a read-only declaration that is not destructive", () => {
    expect(mcp("reconcile", { declared: { readOnlyHint: true } })).toBeNull();
    expect(mcp("reconcile", { declared: { readOnlyHint: true, destructiveHint: true } })).toBe("write");
  });

  it("drops the read verb of a tool declared destructive, without calling it a deletion", () => {
    expect(mcp("get_and_clear", { declared: { destructiveHint: true } })).toBe("write");
  });

  it("lets the override win over the declaration and the name", () => {
    expect(mcp("send_message", { override: "read", declared: { destructiveHint: true } })).toBeNull();
    expect(mcp("get_invoice", { override: "delete", declared: { readOnlyHint: true } })).toBe("delete");
  });

  it("puts the automation's reclassification over the class saved on the server", () => {
    expect(mcp("get_invoice", { override: pickOverride("send-pay", "write"), declared: { readOnlyHint: true } })).toBe("send-pay");
    expect(mcp("get_invoice", { override: pickOverride(undefined, "write"), declared: { readOnlyHint: true } })).toBe("write");
    expect(mcp("get_invoice", { override: pickOverride(undefined, undefined), declared: { readOnlyHint: true } })).toBeNull();
  });
});

describe("classOf on connected apps", () => {
  const items = (...slugs: string[]) => ({ args: { tools: slugs.map((tool_slug) => ({ tool_slug })) } });

  it("is free for the tools that only look for tools", () => {
    expect(of("COMPOSIO_SEARCH_TOOLS", { server: "composio" })).toBeNull();
    expect(of("COMPOSIO_MANAGE_CONNECTIONS", { server: "composio" })).toBeNull();
  });

  it("counts code it cannot read as a send", () => {
    expect(of("COMPOSIO_REMOTE_WORKBENCH", { server: "composio" })).toBe("send-pay");
    expect(of("mcp__composio__COMPOSIO_PROXY_EXECUTE")).toBe("send-pay");
  });

  it("counts a change that invites someone as a send", () => {
    const one = (slug: string, args: Record<string, unknown>) => of(slug, { server: "composio", args });
    for (const invited of [{ attendees: ["a@example.com"] }, { attendees: "a@example.com" }, { attendees_info: [{ email: "a@example.com" }] }, { invitees: ["a@example.com"] }, { guests: ["a@example.com"] }, { optional_attendees: ["a@example.com"] }]) {
      expect(one("GOOGLECALENDAR_CREATE_EVENT", invited), JSON.stringify(invited)).toBe("send-pay");
    }
    for (const alone of [{}, { attendees: [] }, { attendees: "" }, { attendees: null }, { max_attendees: 5 }, { guests_can_modify: true }]) {
      expect(one("GOOGLECALENDAR_CREATE_EVENT", alone), JSON.stringify(alone)).toBe("write");
    }
    expect(of("COMPOSIO_MULTI_EXECUTE_TOOL", { server: "composio", args: { tools: [{ tool_slug: "OUTLOOK_CALENDAR_CREATE_EVENT", arguments: { attendees_info: [{ email: "a@example.com" }] } }] } })).toBe("send-pay");
    expect(one("GOOGLECALENDAR_EVENTS_LIST", { attendees: ["a@example.com"] })).toBeNull();
    expect(one("GOOGLECALENDAR_DELETE_EVENT", { attendees: ["a@example.com"] })).toBe("delete");
  });

  it("gives a tool that reads and then changes the class of a change (2026-12-31-02)", () => {
    expect(of("COMPOSIO_MULTI_EXECUTE_TOOL", { server: "composio", ...items("GOOGLESHEETS_FIND_REPLACE") })).toBe("write");
    expect(of("COMPOSIO_MULTI_EXECUTE_TOOL", { server: "composio", ...items("SLACK_FIND_OR_CREATE_MESSAGE") })).toBe("send-pay");
    for (const [slug, cls] of [["CRM_SEARCH_AND_BULK_DELETE", "delete"], ["CRM_FIND_AND_BATCH_UPDATE", "write"], ["CRM_SEARCH_AND_PURGE", "delete"], ["CRM_FIND_AND_REVOKE", "grant-access"]] as const) {
      expect(of("COMPOSIO_MULTI_EXECUTE_TOOL", { server: "composio", ...items(slug) }), slug).toBe(cls);
    }
    expect(of("COMPOSIO_MULTI_EXECUTE_TOOL", { server: "composio", ...items("DRIVE_LIST_TRASH", "SHOPIFY_GET_TERMS_AND_CONDITIONS") })).toBeNull();
  });

  it("answers a whole batch with its strongest class", () => {
    const batch = (...slugs: string[]) => of("COMPOSIO_MULTI_EXECUTE_TOOL", { server: "composio", ...items(...slugs) });
    expect(batch("GMAIL_FETCH_EMAILS", "GOOGLECALENDAR_EVENTS_LIST")).toBeNull();
    expect(batch("GMAIL_FETCH_EMAILS", "GMAIL_CREATE_LABEL")).toBe("write");
    expect(batch("GMAIL_CREATE_LABEL", "GMAIL_SEND_EMAIL")).toBe("send-pay");
    expect(batch("GMAIL_SEND_EMAIL", "GOOGLEDRIVE_ADD_PERMISSION")).toBe("grant-access");
    expect(batch("GOOGLEDRIVE_ADD_PERMISSION", "GMAIL_DELETE_MESSAGE")).toBe("delete");
  });
});

describe("classOf on DmzBot's own tools", () => {
  it("follows the action", () => {
    expect([act("memory_update", "append"), act("memory_update", "replace"), act("memory_update", "supersede"), act("memory_update", "remove"), act("memory_update", "forget")])
      .toEqual(["write", "write", "write", "delete", "delete"]);
    expect([act("mcp_server", "list"), act("mcp_server", "add"), act("mcp_server", "remove")]).toEqual([null, "write", "delete"]);
    expect([act("manage_room", "rename"), act("manage_room", "add_members")]).toEqual(["write", "grant-access"]);
    expect([act("share", "export"), act("share", "publish"), act("share", "import")]).toEqual([null, "send-pay", "write"]);
    expect([act("publish_app", "publish"), act("publish_app", "delete")]).toEqual(["send-pay", "delete"]);
    expect(act("skill_manage", "teammates")).toBe("grant-access");
    expect(["invite", "accept", "limit", "resume", "settings"].map((action) => act("agent_link", action))).toEqual(Array(5).fill("grant-access"));
    expect(["list", "refuse", "pause", "end"].map((action) => act("agent_link", action))).toEqual(Array(4).fill(null));
    expect(act("agent_link", "ask_removal")).toBe("write");
  });

  it("counts an action it does not know, or none, as a write", () => {
    expect(act("mcp_server", "invented")).toBe("write");
    expect(of("mcp_server", { server: "agents" })).toBe("write");
    expect(of("a_tool_nobody_classified", { server: "agents" })).toBe("write");
  });

  it("knows the tool by every name an engine gives it", () => {
    for (const tool of ["delete_trigger", "mcp__agents__delete_trigger", "mcp_agents_delete_trigger"]) expect(of(tool)).toBe("delete");
  });

  it("treats a room post as a send: only the gate knows whether it is the turn's own room", () => {
    for (const tool of ["post_to_room", "message_person"]) expect(of(tool)).toBe("send-pay");
  });

  it("is free for a post into a conversation, which reaches only the turn's own audience", () => {
    expect(of("post_to_thread")).toBeNull();
  });

  it("classifies mail", () => {
    const mail = (tool: string, args: unknown = {}) => of(tool, { server: "email", args });
    expect(mail("EMAIL_READ_MESSAGE")).toBeNull();
    expect(mail("EMAIL_SEND_MESSAGE")).toBe("send-pay");
    expect(mail("EMAIL_SAVE_DRAFT")).toBe("write");
    expect(mail("EMAIL_MOVE_MESSAGES", { role: "trash" })).toBe("delete");
    expect(mail("EMAIL_MOVE_MESSAGES", { role: "archive" })).toBe("write");
  });

  it("is free for data analysis and for looking at a page, and not for acting on it", () => {
    expect(of("data_sql", { server: "data" })).toBeNull();
    expect(of("agent_browser_snapshot", { server: "browser" })).toBeNull();
    expect(of("screenshot", { server: "computer" })).toBeNull();
    expect(of("agent_browser_click", { server: "browser" })).toBe("write");
    expect(of("click", { server: "computer" })).toBe("write");
  });
});

// Security: a tool added to a catalog without a line here would fall into "write" unseen. Each one is decided on purpose.
describe("every tool DmzBot serves has a class of its own", () => {
  const full: CatalogProfile = {
    botId: "b", skillAuthoring: true, memoryEnabled: true, computerSelection: true, channelEvents: true, lines: true, imageGeneration: true,
    videoGeneration: true, appHosting: true, meetings: true, skillBurger: true, voiceNotes: true, speech: true, xResearch: true,
    research: true, chief: true, dmzbot: true, localVm: true, studio: true,
  } as CatalogProfile;
  const agents = [...availableTools(full), ...availableTools({ ...full, botId: WATCHER_OPTIONS_CARD_BOT_ID })];
  const served: Array<[string, string, { inputSchema: unknown } | undefined]> = [
    ...agents.map((tool): [string, string, { inputSchema: unknown }] => ["agents", tool.name, tool]),
    ...EMAIL_TOOL_NAMES.map((name): [string, string, undefined] => ["email", name, undefined]),
    ...DATA_TOOLS.map((tool): [string, string, undefined] => ["data", tool.name, undefined]),
  ];

  it("lists each tool", () => {
    expect(served.filter(([server, name]) => declaredActions(server, name) === undefined).map(([, name]) => name)).toEqual([]);
  });

  it("lists each action of a tool whose class depends on it", () => {
    const missing = served.flatMap(([server, name, tool]) => {
      const actions = declaredActions(server, name);
      if (!actions) return [];
      const offered = (tool?.inputSchema as { properties?: { action?: { enum?: string[] } } } | undefined)?.properties?.action?.enum ?? [];
      return offered.filter((action) => !actions.includes(action)).map((action) => `${name}:${action}`);
    });
    expect(missing).toEqual([]);
  });
});

it("reads a plan about groups by what it does to people and access, and a call without operations as a read", () => {
  const of = (args: object) => classOf({ tool: "group_setup", server: "agents", args: args as Record<string, unknown>, threadId: "t" });
  expect(of({})).toBeNull();
  expect(of({ operations: [{ op: "get_group_context", group: "Sul" }] })).toBeNull();
  expect(of({ reason: "r", operations: [{ op: "set_group_context", group: "Sul", text: "" }] })).toBe("write");
  expect(of({ reason: "r", operations: [{ op: "create_group", name: "Sul" }] })).toBe("write");
  expect(of({ reason: "r", operations: [{ op: "create_group", name: "Sul" }, { op: "add_person", group: "Sul", person: "a@x.test" }] })).toBe("grant-access");
  expect(of({ reason: "r", operations: [{ op: "remove_person", group: "Sul", person: "a@x.test" }] })).toBe("grant-access");
  expect(of({ reason: "r", operations: [{ op: "change_group", group: "Sul", level: "chat" }] })).toBe("grant-access");
  expect(of({ reason: "r", operations: [{ op: "archive_group", group: "Sul" }] })).toBe("delete");
});

describe("public links", () => {
  const of = (tool: string, args: Record<string, unknown>) => classOf({ tool, server: "agents", args, threadId: "t" });

  it("counts asking for a public link as sending, unlike a page for the person alone", () => {
    expect(of("publish_page", { visibility: "public" })).toBe("send-pay");
    expect(of("publish_page", {})).toBe("write");
    expect(of("publish_page", { visibility: "owner" })).toBe("write");
  });

  it("counts what widens a link as sending, and asks nothing to see or cut one", () => {
    for (const action of ["list", "remove", "switch_off"]) expect(of("page_links", { action }), action).toBeNull();
    for (const action of ["switch_on", "set_validity"]) expect(of("page_links", { action }), action).toBe("send-pay");
    expect(of("page_links", { action: "new_address" })).toBe("write");
  });
});

it("classes the group defaults and the bot made in a group (2026-12-13-11 F6a3b)", () => {
  const of = (operation: object) => classOf({ tool: "group_setup", server: "agents", args: { reason: "r", operations: [operation] }, threadId: "t" });
  expect(of({ op: "get_group_defaults", group: "Sul" })).toBeNull();
  expect(of({ op: "set_group_defaults", group: "Sul", defaults: {} })).toBe("write");
  expect(of({ op: "create_bot", group: "Sul", name: "A", title: "B", instructions: "C" })).toBe("write");
});

it("reads a look at the structure as a read, and a change to it as a write", () => {
  const of = (args: object) => classOf({ tool: "studio", server: "agents", args: args as Record<string, unknown>, threadId: "t" });
  expect([of({}), of({ look: "till" }), of({ look: "", operations: [] })]).toEqual([null, null, null]);
  expect(of({ reason: "r", operations: [{ op: "pause", node: "bot:a", paused: true }] })).toBe("write");
});
