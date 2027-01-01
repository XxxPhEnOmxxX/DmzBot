import { describe, expect, it } from "vitest";
import { PAGE_IDS } from "@/components/bot-panel/panel-link";
import { OLD_BOT_SECTIONS } from "@/testing/old-bot-sections";
import { configTarget, landing } from "./targets";

describe("where a link to a bot's settings lands", () => {
  it.each([
    ["overview", { open: "card" }], ["identity", { open: "card", row: "name" }], ["soul", { open: "card", row: "instructions", modal: "instructions" }],
    ["skills", { open: "skills" }], ["memory", { open: "memory" }], ["routines", { open: "routines" }], ["links", { open: "links" }],
    ["library", { open: "card", row: "library", modal: "library" }], ["access", { open: "card", row: "where" }], ["vault", { open: "card", row: "vault", modal: "vault" }],
    ["model", { open: "card", row: "model" }], ["permissions", { open: "card", row: "approval" }], ["voice", { open: "card", row: "voice" }],
    ["visibility", { open: "card", row: "people" }], ["operators", { open: "card", row: "operators" }],
    ["history", { open: "card", row: "history", modal: "history" }], ["usage", { open: "card", row: "usage" }],
  ] as const)("sends the section %s to %o", (section, target) => {
    expect(configTarget(section)).toEqual(target);
  });

  it("knows the 17 sections there are", () => {
    expect(OLD_BOT_SECTIONS).toHaveLength(17);
    for (const { id } of OLD_BOT_SECTIONS) expect(configTarget(id), id).toBeDefined();
  });

  it.each([
    ["settings", { open: "card" }], ["overview", { open: "card" }], ["where", { open: "card", row: "where" }], ["setup", { open: "card", row: "missing" }], ["model", { open: "card", row: "model" }],
    ["instructions", { open: "card", row: "instructions", modal: "instructions" }], ["approvals", { open: "card", row: "approval" }], ["always", { open: "card", row: "always", modal: "always" }],
    ["routines", { open: "routines" }], ["threads", { open: "card", row: "threads", modal: "threads" }], ["apps", { open: "tools" }], ["mcp", { open: "tools" }],
    ["memory", { open: "memory" }], ["skills", { open: "skills" }], ["links", { open: "links" }], ["folder", { open: "folders" }],
    ["browser", { open: "card", row: "browser" }], ["android", { open: "card", row: "where" }], ["voice", { open: "card", row: "voice" }], ["blurb", { open: "card", row: "description" }],
    ["team", { open: "card", row: "unit" }], ["tools", { open: "card", row: "capabilities", modal: "capabilities" }], ["webhooks", { open: "card", row: "webhooks" }],
    ["visibility", { open: "card", row: "people" }], ["prompt", { open: "card", row: "prompt", modal: "prompt" }], ["history", { open: "card", row: "history", modal: "history" }],
    ["vault", { open: "card", row: "vault", modal: "vault" }],
  ] as const)("sends the page %s to %o, whatever the section", (page, target) => {
    expect(configTarget("access", { page })).toEqual(target);
    expect(configTarget("overview", { page })).toEqual(target);
  });

  it("knows every page there is", () => {
    for (const page of PAGE_IDS) expect(configTarget("overview", { page }), page).toBeDefined();
  });

  it("takes a card named by the link when no page is, and the section's place when nothing here has that name", () => {
    expect(configTarget("overview", { anchor: "conversations" })).toEqual({ open: "card", row: "threads", modal: "threads" });
    expect(configTarget("access", { anchor: "logins" })).toEqual({ open: "card", row: "logins", modal: "logins" });
    expect(configTarget("access", { page: "folder", anchor: "logins" })).toEqual({ open: "folders" });
    expect(configTarget("usage", { anchor: "toString" })).toEqual({ open: "card", row: "usage" });
  });

  it("lands on the card where what the bot has is not shown, on the folder's own row there", () => {
    expect(landing({ open: "routines" }, true)).toEqual({ open: "card" });
    expect(landing({ open: "tools", row: "github" }, true)).toEqual({ open: "card" });
    expect(landing({ open: "folders" }, true)).toEqual({ open: "card", row: "folder" });
    expect(landing({ open: "card", row: "voice" }, true)).toEqual({ open: "card", row: "voice" });
    expect(landing({ open: "memory" }, true)).toEqual({ open: "memory", row: "mine" });
    expect(landing({ open: "memory", row: "mine", modal: "mine" }, true)).toEqual({ open: "memory", row: "mine" });
    expect(landing({ open: "routines" }, false)).toEqual({ open: "routines" });
  });
});
