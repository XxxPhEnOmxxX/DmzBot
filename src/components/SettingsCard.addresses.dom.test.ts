// @vitest-environment happy-dom
// The released-addresses control a bot puts in the chat (2026-12-23-06): the data list, with the address the load
// tried already written, and nothing released until the person presses the button.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsCard } from "@/components/SettingsCard";
import { setLocale } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { byLabel, scriptFetch, settle, type Scripted } from "@/testing/identity-dom";

let host: HTMLDivElement;
let root: Root;

const ADDRESS = `postgres://${"reporting-replica.".repeat(6)}company.local:5432`;
const message = { id: "m9", role: "bot", kind: "text", text: "fallback", settingsCard: { id: "released-addresses" } } as unknown as Message;

async function mount(script: Scripted[]) {
  const { sent } = scriptFetch(script);
  flushSync(() => root.render(createElement(SettingsCard, { message })));
  await vi.waitFor(() => expect(host.querySelector("[data-address-list]")).not.toBeNull(), { timeout: 5000 });
  await settle();
  return sent;
}

beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("the released-addresses card", () => {
  it("shows the data list alone, with the suggested address whole, and releases only on the person's click", async () => {
    const sent = await mount([
      { match: "/api/agent-addresses", method: "GET", body: { entries: [], suggested: { m9: ADDRESS, other: "http://x.local" } } },
      { match: "/api/agent-addresses", method: "POST", body: { entries: [] } },
    ]);
    expect([...host.querySelectorAll("[data-address-list]")].map((node) => node.getAttribute("data-address-list"))).toEqual(["data"]);
    expect(byLabel(host, "Exact address").value).toBe(ADDRESS);
    // A field that wraps, so a long address is read whole on a phone before it is released.
    expect(byLabel(host, "Exact address").tagName).toBe("TEXTAREA");
    expect(host.textContent).toContain(ADDRESS);
    expect(host.textContent).toContain("The bot suggested this address");
    expect(sent.filter((call) => call.method !== "GET")).toEqual([]);
    flushSync(() => host.querySelector("form")!.requestSubmit());
    await settle();
    expect(sent.filter((call) => call.method !== "GET")).toEqual([{ method: "POST", path: "/api/agent-addresses", body: { use: "data", address: ADDRESS } }]);
  });

  it("releases on Enter too, and takes no line break", async () => {
    const sent = await mount([
      { match: "/api/agent-addresses", method: "GET", body: { entries: [], suggested: { m9: ADDRESS } } },
      { match: "/api/agent-addresses", method: "POST", body: { entries: [] } },
    ]);
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    flushSync(() => byLabel(host, "Exact address").dispatchEvent(enter));
    await settle();
    expect(enter.defaultPrevented).toBe(true);
    expect(sent.filter((call) => call.method === "POST")).toHaveLength(1);
  });

  it("stays empty when nothing was suggested to this row", async () => {
    await mount([{ match: "/api/agent-addresses", method: "GET", body: { entries: [] } }]);
    expect(byLabel(host, "Exact address").value).toBe("");
    expect(host.textContent).not.toContain("The bot suggested");
  });

  it("says why it shows nothing to someone who may not release", async () => {
    scriptFetch([{ match: "/api/agent-addresses", status: 403, body: {} }]);
    flushSync(() => root.render(createElement(SettingsCard, { message })));
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')).not.toBeNull(), { timeout: 5000 });
    expect(host.querySelector("form")).toBeNull();
  });
});
