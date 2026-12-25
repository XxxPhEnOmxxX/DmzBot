// @vitest-environment happy-dom
// Settings → Security → agents from outside (2026-12-14-28): what the administrator sees and sends.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsLook } from "@/components/SettingsPrimitives";
import { setLocale } from "@/lib/i18n";
import { settle, typeInto } from "@/testing/identity-dom";
import { ExternalAgentsSection } from "./ExternalAgentsSection";

const calls = vi.hoisted(() => ({ made: [] as { method: string; path: string; body: unknown }[] }));
vi.mock("@/state/store-select", async (original) => ({
  ...await original<typeof import("@/state/store-select")>(),
  useStoreSelector: (select: (state: unknown) => unknown) => select({ bots: [{ id: "b1", name: "Desk" }] }),
}));
vi.mock("@/state/api", async (original) => ({
  ...await original<typeof import("@/state/api")>(),
  api: async (path: string, init?: { method?: string; body?: string }) => {
    calls.made.push({ method: init?.method ?? "GET", path, body: init?.body ? JSON.parse(init.body) : undefined });
    if (path.startsWith("/api/external-agents/options")) return { people: [{ key: "p_ana", name: "Ana" }] };
    if (init?.method) return {};
    return { agents: [
      { id: "xa_f_b1", origin: "file", botId: "b1", threadId: "t1", name: "Desk", responsible: null },
      { id: "xa_1", origin: "app", botId: "b1", threadId: "t1", name: "Help desk", responsible: { key: "p_ana", name: "Ana" }, pausedReason: "author-lacks-access" },
    ] };
  },
}));

let host: HTMLDivElement;
let root: Root;
const button = (name: string) => [...document.body.querySelectorAll("button")].filter((one) => one.textContent?.trim() === name);
const sent = () => calls.made.filter((call) => call.method !== "GET");

beforeEach(async () => {
  setLocale("en"); calls.made.length = 0;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  flushSync(() => root.render(createElement(SettingsLook, null, createElement(ExternalAgentsSection))));
  await settle();
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });

describe("the agents from outside", () => {
  it("says which has nobody responsible, which is stopped, and that it connects no installations", () => {
    expect(host.textContent).toContain("Agents from outside");
    expect(host.textContent).toContain("No one responsible");
    expect(host.textContent).toContain("Ana");
    expect(host.textContent).toContain("Stopped");
    expect(host.textContent).toContain("It does not connect one installation to another");
  });

  it("revokes one registered here, and offers no removal for the operator's file", async () => {
    expect(button("Revoke")).toHaveLength(1);
    flushSync(() => button("Revoke")[0]!.click());
    await settle();
    flushSync(() => button("Revoke agent")[0]!.click());
    await settle();
    expect(sent()).toEqual([{ method: "DELETE", path: "/api/external-agents/xa_1", body: undefined }]);
  });

  it("registers one with a key it can generate in the browser", async () => {
    flushSync(() => button("Add agent")[0]!.click());
    await settle();
    const [name, key] = [...host.querySelectorAll("input")] as HTMLInputElement[];
    typeInto(name!, "Desk bridge");
    flushSync(() => button("Generate key")[0]!.click());
    expect((host.querySelectorAll("input")[1] as HTMLInputElement).value).toMatch(/^[0-9a-f]{64}$/);
    expect(key).toBeDefined();
    const selects = [...host.querySelectorAll("select")] as HTMLSelectElement[];
    const choose = (select: HTMLSelectElement, value: string) => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); };
    flushSync(() => choose(selects[0]!, "b1"));
    await settle();
    const [, responsible] = [...host.querySelectorAll("select")] as HTMLSelectElement[];
    flushSync(() => choose(responsible!, "p_ana"));
    flushSync(() => button("Save")[0]!.click());
    await settle();
    expect(sent()).toMatchObject([{ method: "POST", path: "/api/external-agents", body: { botId: "b1", name: "Desk bridge", responsible: "p_ana" } }]);
  });
});
