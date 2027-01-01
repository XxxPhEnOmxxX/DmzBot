import { describe, expect, it } from "vitest";

import { accountsGone } from "../../shared/connector-scopes";
import { accountsFor, accountsGoneText, appSwitchPatch, botAppScope } from "./bot-app-access";

describe("what one bot may do with a connected app", () => {
  it("is everything while nobody has scoped the bot", () => {
    expect(botAppScope({}, "gmail")).toBe("write");
    expect(botAppScope({ composio: true }, "slack")).toBe("write");
  });

  it("is off for every app while the bot's connected apps are off", () => {
    expect(botAppScope({ composio: false }, "gmail")).toBeNull();
    expect(botAppScope({ composio: false, connectorScopes: { apps: { gmail: "write" } } }, "gmail")).toBeNull();
  });

  it("reads a scoped bot's list: listed apps keep their scope, the rest are off", () => {
    const bot = { connectorScopes: { apps: { gmail: "read" as const, slack: "write" as const } } };
    expect(botAppScope(bot, "gmail")).toBe("read");
    expect(botAppScope(bot, "slack")).toBe("write");
    expect(botAppScope(bot, "github")).toBeNull();
  });

  it("is off for an app the bot's tool list leaves out, so the switch says what the bot can call", () => {
    const listed = { connectorTools: { gmail: { tools: "*" as const } } };
    expect(botAppScope(listed, "gmail")).toBe("write");
    expect(botAppScope(listed, "youtube")).toBeNull();
  });
});

describe("the patch one app switch saves", () => {
  const connected = ["gmail", "slack", "github"];
  const scoped = { apps: { gmail: "read" as const, slack: "write" as const }, accounts: { gmail: ["ca_1"], slack: ["ca_2"] } };

  it("keeps the other apps as they are, and what the one switched off had", () => {
    expect(appSwitchPatch({ connectorScopes: scoped }, connected, "gmail", false)).toEqual({
      connectorScopes: { apps: { slack: "write" }, accounts: { slack: ["ca_2"] }, off: { gmail: { level: "read", accounts: ["ca_1"] } } },
    });
    expect(scoped.apps.gmail).toBe("read");
  });

  it("gives the level and the accounts back, whatever else was switched meanwhile", () => {
    let bot = { connectorScopes: scoped } as Parameters<typeof appSwitchPatch>[0];
    for (const [slug, on] of [["gmail", false], ["slack", false], ["gmail", true], ["slack", true]] as const) bot = { ...bot, ...appSwitchPatch(bot, connected, slug, on) };
    expect(bot.connectorScopes).toEqual(scoped);
  });

  it("turns every-app into a list of the others when the first goes off, and back to writing when it returns", () => {
    const off = appSwitchPatch({}, connected, "github", false);
    expect(off).toEqual({ connectorScopes: { apps: { gmail: "write", slack: "write" }, off: { github: { level: "write" } } } });
    expect(appSwitchPatch(off, connected, "github", true).connectorScopes!.apps.github).toBe("write");
  });

  it("starts an app the bot never had only reading, in the accounts picked", () => {
    expect(appSwitchPatch({ connectorScopes: { apps: {} } }, connected, "gmail", true, ["ca_1"])).toEqual({ connectorScopes: { apps: { gmail: "read" }, accounts: { gmail: ["ca_1"] } } });
    expect(appSwitchPatch({ composio: false }, connected, "gmail", true)).toEqual({ composio: true, connectorScopes: { apps: { gmail: "read" } } });
  });

  it("changes nothing when the switch already says so", () => {
    expect(appSwitchPatch({}, connected, "gmail", true)).toEqual({});
    expect(appSwitchPatch({ connectorScopes: scoped }, connected, "gmail", true)).toEqual({});
    expect(appSwitchPatch({ connectorScopes: scoped }, connected, "github", false)).toEqual({});
  });

  it("gives tools only to the app its tool list left out, and leaves the listed ones writing", () => {
    const bot = { connectorTools: { gmail: { tools: ["GMAIL_SEND_EMAIL"] } } };
    expect(appSwitchPatch(bot, connected, "slack", true)).toEqual({
      connectorScopes: { apps: { gmail: "write", slack: "read" } },
      connectorTools: { gmail: { tools: ["GMAIL_SEND_EMAIL"] }, slack: { tools: "*" } },
    });
    expect(appSwitchPatch(bot, connected, "gmail", false)).toEqual({ connectorScopes: { apps: {}, off: { gmail: { level: "write" } } } });
    expect(appSwitchPatch({ ...bot, connectorScopes: { apps: {} } }, connected, "gmail", true)).toEqual({ connectorScopes: { apps: { gmail: "read" } } });
  });
});

describe("the accounts an app goes on in", () => {
  const one = [{ id: "ca_1" }], two = [{ id: "ca_1" }, { id: "ca_2" }];
  const had = (accounts?: string[]) => ({ connectorScopes: { apps: {}, off: { gmail: { level: "read" as const, ...(accounts ? { accounts } : {}) } } } });

  it("are the only one there is, or asked, for an app the bot never had", () => {
    expect(accountsFor({}, "gmail", one)).toEqual({ use: ["ca_1"] });
    expect(accountsFor({}, "gmail", two)).toEqual({ ask: two });
    expect(accountsFor({}, "gmail", [])).toEqual({});
  });

  it("are as they were for one it had, unless none of those is left", () => {
    expect(accountsFor(had(["ca_1"]), "gmail", two)).toEqual({});
    expect(accountsFor(had(), "gmail", two)).toEqual({});
    expect(accountsFor(had(["ca_gone"]), "gmail", one)).toEqual({ ask: one });
    expect(appSwitchPatch(had(["ca_gone"]), [], "gmail", true, ["ca_1"])).toEqual({ connectorScopes: { apps: { gmail: "read" }, accounts: { gmail: ["ca_1"] } } });
  });

  it("are gone when none the bot was limited to is connected, and then others take their place at the same level", () => {
    const bot = { connectorScopes: { apps: { gmail: "write" as const, slack: "read" as const }, accounts: { gmail: ["ca_gone"], slack: ["ca_9"] } } };
    expect(accountsGone(bot, "gmail", one)).toBe(true);
    expect(appSwitchPatch(bot, [], "gmail", true, ["ca_1"])).toEqual({ connectorScopes: { apps: bot.connectorScopes.apps, accounts: { gmail: ["ca_1"], slack: ["ca_9"] } } });
    expect(accountsGone(bot, "gmail", [...one, { id: "ca_gone" }])).toBe(false);
    const none = { connectorScopes: { apps: { gmail: "read" as const }, accounts: { gmail: [] } } };
    expect([accountsGone(none, "gmail", one), accountsGoneText(none, "gmail"), accountsGoneText(bot, "gmail")]).toEqual([true, "apps.accountNone", "apps.accountGone"]);
    expect(appSwitchPatch(none, [], "gmail", true, ["ca_1"])).toEqual({ connectorScopes: { apps: { gmail: "read" }, accounts: { gmail: ["ca_1"] } } });
    // Unread, or each person's own: nothing is known to be gone. Read and empty: they are.
    expect([accountsGone(bot, "gmail", null), accountsGone(bot, "gmail", [])]).toEqual([false, true]);
    const unlimited = { connectorScopes: { apps: { gmail: "write" as const }, accounts: {} } };
    expect(accountsGone(unlimited, "gmail", one)).toBe(false);
  });
});
