// @vitest-environment happy-dom
// Who may not edit a bot is not sent its instructions, folder and tools: the screens say so, and never that it has none.
import { createElement, type FunctionComponent } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

const apps = vi.hoisted(() => [{ slug: "gmail", label: "Gmail", scope: "write", card: { label: "Gmail" } }]);
vi.mock("./useBotApps", async (original) => ({ ...await original<typeof import("./useBotApps")>(),
  useBotApps: (bot: { composio?: boolean }, load: boolean) => ({ apps: load && bot.composio !== false ? apps : [] }) }));
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(),
  useStoreSelector: (pick: (state: unknown) => unknown) => pick({ instances: [{ instanceId: "claude", capabilities: { composioMcp: true } }], bots: [] }) }));

import { SoulField } from "../SoulField";
import { useMentionApps } from "../use-mention-apps";
import { WorkingFolder } from "./WorkingFolder";
import { t } from "@/lib/i18n";

const bot = { id: "b1", threadId: "t1", name: "Ava", description: "", messages: [], modelSelection: { instanceId: "claude", model: "m" }, yourAccess: "chat" } as unknown as Bot;
let host: HTMLDivElement, root: Root;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });
const draw = <P extends object>(part: FunctionComponent<P>, props: P) => { flushSync(() => root.render(createElement(part, props))); return host.textContent; };

it("says who sees the instructions and the folder, with no field to fill", () => {
  expect(draw(SoulField, { bot, onPatch: () => {} })).toBe(t("botSettings.onlyEditors"));
  expect(draw(WorkingFolder, { bot })).toContain(t("botSettings.onlyEditors"));
  expect(host.querySelector("input, textarea, button")).toBeNull();
});

it("offers no app after an @ when it was not sent which ones the bot may use", () => {
  const Names = ({ one }: { one: Bot }) => createElement("p", null, useMentionApps(one, true, "@", [], []).map(({ name }) => name).join());
  expect(draw(Names, { one: { ...bot, yourAccess: "edit" } })).toBe("Gmail");
  expect(draw(Names, { one: bot })).toBe("");
});
