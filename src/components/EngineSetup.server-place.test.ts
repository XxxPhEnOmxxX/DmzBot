// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, type InstanceInfo, type useStore } from "@/state/store";
import { ClaudeSignIn } from "./ClaudeSignIn";
import { EngineSetup } from "./EngineSetup";

const NOT_INSTALLED = "The Google Antigravity CLI is not installed yet. Install it here.";
const antigravity = (snapshot: InstanceInfo["snapshot"]): InstanceInfo => ({
  instanceId: "antigravity", driverKind: "antigravityAgent", displayName: "Google Gemini (Antigravity)",
  models: { default: "gemini", options: [] }, snapshot,
  install: { managed: { label: "Install official Antigravity", downloadBytes: 1024, sizeUnknown: true } },
  authentication: { method: "callback-url", signOut: true },
});

const claude: InstanceInfo = {
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", access: "subscription",
  models: { default: "claude-sonnet-5", options: [] }, snapshot: { state: "available", authenticated: false },
};
/** The page's two steps: its first button starts the sign-in. */
const startClaude = async () => {
  await vi.waitFor(() => expect(host.querySelector("[data-claude-open]")).not.toBeNull());
  (host.querySelector("[data-claude-open]") as HTMLButtonElement).click();
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function json(body: object) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

function render(element: ReturnType<typeof createElement>, { fetched = vi.fn(async () => json({})), claudeSignIn = undefined as "terminal" | "in-app" | undefined } = {}) {
  const opened = vi.fn(() => null);
  vi.stubGlobal("open", opened);
  vi.stubGlobal("fetch", fetched);
  const store = { state: { config: {}, ...(claudeSignIn ? { claudeSignIn } : {}) }, dispatch: vi.fn(), refreshInstances: vi.fn(async () => {}), refreshModels: vi.fn(async () => {}) } as unknown as ReturnType<typeof useStore>;
  flushSync(() => root.render(createElement(BotEditorStore, { value: store, children: element })));
  return { opened, fetched };
}

it("shows one calm step while Antigravity is not installed: no red repeat of the card's own sentence", () => {
  render(createElement(EngineSetup, { instance: antigravity({ state: "unavailable", reason: NOT_INSTALLED, missing: true }) }));
  expect(host.textContent).toContain("Install Google Antigravity CLI");
  expect(host.textContent).not.toContain(NOT_INSTALLED);
  expect(host.querySelector("[role=alert]")).toBeNull();
});

it("shows only the progress while an install runs, with how much has come down", async () => {
  const fetched = vi.fn(async () => json({ installing: true, step: { phase: "downloading", bytes: 52_000_000, total: 104_000_000 } }));
  render(createElement(EngineSetup, { instance: antigravity({ state: "unavailable", reason: NOT_INSTALLED, missing: true, installing: true }) }), { fetched });
  await vi.waitFor(() => expect(host.textContent).toContain("Downloading… 52 of 104 MB"));
  expect(host.textContent).not.toContain(NOT_INSTALLED);
  expect(host.querySelector("[role=alert]")).toBeNull();
});

it("names an old Antigravity CLI the person installed, and what to do, in quiet words", () => {
  render(createElement(EngineSetup, { instance: antigravity({ state: "unavailable", reason: "old", missing: true, oldCli: { path: "/opt/homebrew/bin/agy", version: "1.2.14" } }) }));
  expect(host.querySelector("[data-antigravity-old-cli]")?.textContent).toBe("The Antigravity CLI at /opt/homebrew/bin/agy is 1.2.14, and 1.5.1 or later is needed. Install DmzBot's copy here, or update yours.");
  expect(host.querySelector("[role=alert]")).toBeNull();
});

it("still shows a failed install as the error it is", () => {
  render(createElement(EngineSetup, { instance: antigravity({ state: "unavailable", reason: "Could not reach Google's download server." }) }));
  expect(host.querySelector("[role=alert]")?.textContent).toBe("Could not reach Google's download server.");
});

it("offers the terminal when the server says so", async () => {
  render(createElement(ClaudeSignIn, { instance: claude }), { claudeSignIn: "terminal" });
  await vi.waitFor(() => expect(host.querySelector("[data-claude-terminal]")).not.toBeNull());
  expect(host.querySelector("[data-sign-in-place]")).toBeNull();
});

it("opens the provider's page in the browser, with no place line", async () => {
  const fetched = vi.fn(async () => json({ auth: { phase: "waiting", flowId: "flow-1", authorizationUrl: "https://claude.ai/oauth/authorize?code=true&state=s", expiresAt: null } }));
  const { opened } = render(createElement(ClaudeSignIn, { instance: claude }), { fetched });
  await startClaude();
  await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(1));
  expect(host.querySelector("[data-sign-in-place]")).toBeNull();
  expect(host.querySelector("[data-copy-sign-in-link]")).toBeNull();
});

