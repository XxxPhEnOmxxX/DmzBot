// @vitest-environment happy-dom
// Profiles and Audit are pages of server mode: each has its own component, so neither draws an empty page.
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SettingsShellContext, type SettingsShell } from "../settings-shell";

vi.mock("@/identity/ProfilesPage", () => ({ ProfilesPage: () => createElement("div", { "data-probe-profiles": "" }, "profiles") }));
vi.mock("@/identity/IdentityAudit", () => ({ IdentityAudit: () => createElement("div", { "data-probe-audit": "" }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; });

async function draw(page: "profiles" | "audit"): Promise<HTMLDivElement> {
  const { SettingsPageBody, preloadSettingsPage } = await import("./SettingsPageBody");
  await preloadSettingsPage(page);
  const host = document.createElement("div");
  root = createRoot(host);
  const shell = { ctx: {}, place: { name: "Acme" }, page, anchor: null, go: () => {} } as unknown as SettingsShell;
  await act(async () => root!.render(createElement(SettingsShellContext.Provider, { value: shell }, createElement(SettingsPageBody, { page }))));
  return host;
}

describe("the pages of server mode", () => {
  it("draws Profiles with something on it", async () => {
    expect((await draw("profiles")).textContent).not.toBe("");
  });
  it("draws the audit log on Audit", async () => {
    expect((await draw("audit")).querySelector("[data-probe-audit]")).not.toBeNull();
  });
});
