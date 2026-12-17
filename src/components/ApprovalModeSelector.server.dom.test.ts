// @vitest-environment happy-dom
// A locked "Custom" says what unlocks it: in server mode an administrator's permission, not the desktop app (2026-12-17-11).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let server = true;
vi.mock("@/identity/use-identity", async (original) => ({
  ...await original<object>(),
  currentIdentity: () => (server ? { status: "server", me: { permissions: [] } } : { status: "local" }),
}));
const { ApprovalModeSelector } = await import("./ApprovalModeSelector");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function menuText(): Promise<string> {
  await act(async () => root.render(createElement(ApprovalModeSelector, { approvalMode: "custom", driverKind: "codex", providerName: "Codex", onSelect: vi.fn(), trustedModesAvailable: false })));
  await act(async () => host.querySelector("button")!.click());
  return document.body.textContent ?? "";
}

describe("a locked Custom level", () => {
  it("in server mode asks for an administrator, without naming the desktop app", async () => {
    server = true;
    const text = await menuText();
    expect(text).toContain("An administrator needs to allow you to change Custom approval.");
    expect(text).not.toContain("desktop app");
  });

  it("in the local mode still points to the desktop app", async () => {
    server = false;
    expect(await menuText()).toContain("Custom approval must be changed in the local packaged desktop app.");
  });
});
