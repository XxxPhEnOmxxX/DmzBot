// @vitest-environment happy-dom
// Data keeps the server's activity in the local mode. In server mode it lives on Audit, with the sign-in events.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fullContext } from "../settings-index";
import { SettingsShellContext, type SettingsShell } from "../settings-shell";

const identity = vi.hoisted(() => ({ status: "local" }));
vi.mock("@/identity/use-identity", () => ({ useIdentity: () => identity }));
vi.mock("../../ActivitySection", () => ({ ActivitySection: () => createElement("div", { "data-probe-activity": "" }) }));
vi.mock("@/identity/IdentityAudit", () => ({ IdentityAudit: () => createElement("div", { "data-probe-audit": "" }) }));
vi.mock("../../AttachmentStorageSettings", () => ({ AttachmentStorageSettings: () => null }));
vi.mock("../../ThreadCleanupSettings", () => ({ ThreadCleanupSettings: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; });

async function draw(status: "local" | "server"): Promise<HTMLDivElement> {
  identity.status = status;
  const { DataPage } = await import("./DataPages");
  const host = document.createElement("div");
  root = createRoot(host);
  const shell = { ctx: fullContext({ desktop: false, identity: status === "server" }), place: { name: "Acme" }, page: "data", anchor: null, go: () => {} } as unknown as SettingsShell;
  await act(async () => root!.render(createElement(SettingsShellContext.Provider, { value: shell }, createElement(DataPage))));
  return host;
}

describe("the Data page", () => {
  it("keeps the server's activity in the local mode", async () => {
    const host = await draw("local");
    expect(host.querySelector("[data-probe-activity]")).not.toBeNull();
    expect(host.querySelector("[data-probe-audit]")).toBeNull();
  });

  it("leaves activity and sign-in events to the Audit page in server mode", async () => {
    const host = await draw("server");
    expect(host.querySelector("[data-probe-activity]")).toBeNull();
    expect(host.querySelector("[data-probe-audit]")).toBeNull();
  });
});
