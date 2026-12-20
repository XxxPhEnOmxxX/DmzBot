// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../shared/identity/permissions";
import { setLocale } from "@/lib/i18n";
import { forgetIdentity } from "@/identity/use-identity";
import { scriptFetch, settle } from "@/testing/identity-dom";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement;

async function render(script: Parameters<typeof scriptFetch>[0], props: { permission?: Permission }) {
  scriptFetch(script);
  const { AdminOnly } = await import("./AdminOnly");
  host = document.createElement("div");
  root = createRoot(host);
  await act(async () => { root!.render(createElement(AdminOnly, { ...props, children: null }, createElement("b", { "data-controls": "" }, "controls"))); await settle(); });
}
const server = (permissions: Permission[]) => [{ match: /identity\/me$/, body: { person: { id: "p", email: "a@b.test", name: "A", profile: { id: "x", kind: "custom", name: "X" } }, permissions } }];

beforeEach(() => { setLocale("en"); forgetIdentity(); });
afterEach(() => { act(() => root?.unmount()); vi.unstubAllGlobals(); });

describe("AdminOnly", () => {
  const controls = () => host.querySelector("[data-controls]");

  it("hides what the person has no permission for, with no sentence in its place", async () => {
    await render(server(["usage.manage"]), { permission: "providers.manage" });
    expect(controls()).toBeNull();
    expect(host.textContent).toBe("");
  });
  it("shows it to who has the permission", async () => {
    await render(server(["providers.manage"]), { permission: "providers.manage" });
    expect(controls()).not.toBeNull();
  });
  it("hides it while /me has not answered", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    const { AdminOnly } = await import("./AdminOnly");
    host = document.createElement("div");
    root = createRoot(host);
    await act(async () => { root!.render(createElement(AdminOnly, { permission: "providers.manage", children: null }, createElement("b", { "data-controls": "" }))); await settle(); });
    expect(controls()).toBeNull();
    expect(host.textContent).toBe("");
  });
  it.each([["a server error", 500], ["a missing route", 404]])("hides it when /me answers %s", async (_what, status) => {
    await render([{ match: /identity\/me$/, status, body: {} }], { permission: "providers.manage" });
    expect(controls()).toBeNull();
    expect(host.textContent).toBe("");
  });
  it("hides it when /me cannot be reached", async () => {
    const { AdminOnly } = await import("./AdminOnly");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    host = document.createElement("div");
    root = createRoot(host);
    await act(async () => { root!.render(createElement(AdminOnly, { permission: "providers.manage", children: null }, createElement("b", { "data-controls": "" }))); await settle(); });
    expect(controls()).toBeNull();
  });
});
