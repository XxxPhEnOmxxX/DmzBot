// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../shared/identity/permissions";
import { forgetIdentity } from "@/identity/use-identity";
import { scriptFetch, settle } from "@/testing/identity-dom";

const ownerOrAdmin = vi.hoisted(() => ({ value: null as boolean | null }));
vi.mock("./use-owner-or-admin", () => ({ useOwnerOrAdmin: () => ownerOrAdmin.value }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
const meWith = (permissions: Permission[]) => ({ person: { id: "p1", email: "a@example.test", name: "Ada", profile: { id: "x", kind: "custom", name: "X" } }, permissions });

async function seen(permission: Permission, script: Parameters<typeof scriptFetch>[0]): Promise<(boolean | null)[]> {
  act(() => root?.unmount());
  forgetIdentity();
  scriptFetch(script);
  const { useCan } = await import("./use-permission");
  const values: (boolean | null)[] = [];
  function Probe() { values.push(useCan(permission)); return null; }
  root = createRoot(document.createElement("div"));
  await act(async () => { root!.render(createElement(Probe)); await settle(); });
  return values;
}

beforeEach(() => { forgetIdentity(); ownerOrAdmin.value = null; });
afterEach(() => { act(() => root?.unmount()); root = null; vi.unstubAllGlobals(); });

describe("useCan in server mode", () => {
  it("answers by the permissions the server gave, and asks nothing more of the scope", async () => {
    ownerOrAdmin.value = false;
    const me = { match: /identity\/me$/, body: meWith(["usage.manage"]) };
    expect((await seen("usage.manage", [me])).at(-1)).toBe(true);
    expect((await seen("providers.manage", [me])).at(-1)).toBe(false);
  });

  it("does not count what waits for data per person unless the profile manages bots", async () => {
    expect((await seen("webhooks.create", [{ match: /identity\/me$/, body: meWith(["webhooks.create"]) }])).at(-1)).toBe(false);
    expect((await seen("webhooks.create", [{ match: /identity\/me$/, body: meWith(["webhooks.create", "bots.manage"]) }])).at(-1)).toBe(true);
  });

  it("follows the scope until the first answer arrives, and then the permissions", async () => {
    ownerOrAdmin.value = true;
    const values = await seen("usage.manage", [{ match: /identity\/me$/, body: meWith(["providers.manage"]) }]);
    expect(values[0]).toBe(true);
    expect(values.at(-1)).toBe(false);
  });
  it("is not known while the scope is not known either", async () => {
    expect((await seen("usage.manage", [{ match: /identity\/me$/, status: 500, body: {} }]))[0]).toBeNull();
  });
});

describe("useCan with more than one permission", () => {
  async function both(held: Permission[]): Promise<boolean | null | undefined> {
    act(() => root?.unmount());
    forgetIdentity();
    scriptFetch([{ match: /identity\/me$/, body: meWith(held) }]);
    const { useCan } = await import("./use-permission");
    let last: boolean | null | undefined;
    function Probe() { last = useCan("bots.trust", "server.manage"); return null; }
    root = createRoot(document.createElement("div"));
    await act(async () => { root!.render(createElement(Probe)); await settle(); });
    return last;
  }
  it("needs every one of them", async () => {
    expect(await both(["bots.trust", "server.manage"])).toBe(true);
    expect(await both(["bots.trust"])).toBe(false);
    expect(await both(["server.manage"])).toBe(false);
  });
});

describe("serverDenies, for code outside React", () => {
  it("is true only in server mode and only for what the profile lacks", async () => {
    const { serverDenies } = await import("./use-permission");
    const { reloadIdentity } = await import("@/identity/use-identity");
    forgetIdentity();
    expect(serverDenies("server.manage")).toBe(false);
    scriptFetch([{ match: /identity\/me$/, body: meWith(["usage.manage"]) }]);
    await reloadIdentity();
    expect(serverDenies("server.manage")).toBe(true);
    expect(serverDenies("usage.manage")).toBe(false);
    scriptFetch([{ match: /identity\/me$/, status: 404, body: {} }]);
    await reloadIdentity();
    expect(serverDenies("server.manage")).toBe(false);
  });
});

describe("useCan in the local mode", () => {
  it.each([true, false])("is what useOwnerOrAdmin says (%s)", async (value) => {
    ownerOrAdmin.value = value;
    expect((await seen("providers.manage", [{ match: /identity\/me$/, status: 404, body: {} }])).at(-1)).toBe(value);
  });
});

describe("useNewBotMenus", () => {
  it.each<{
    mode: string;
    permissions: Permission[] | null;
    teamSettingsAllowed: boolean | null;
    hasTeam: boolean;
    expected: [boolean, boolean, boolean];
  }>([
    { mode: "server manager", permissions: ["bots.create", "bots.manage"], teamSettingsAllowed: false, hasTeam: false, expected: [true, true, true] },
    { mode: "server creator", permissions: ["bots.create"], teamSettingsAllowed: true, hasTeam: true, expected: [true, false, false] },
    { mode: "server without create", permissions: ["bots.manage"], teamSettingsAllowed: true, hasTeam: true, expected: [false, true, true] },
    { mode: "local without team settings", permissions: null, teamSettingsAllowed: false, hasTeam: false, expected: [false, false, true] },
    { mode: "local team without team settings", permissions: null, teamSettingsAllowed: false, hasTeam: true, expected: [true, false, true] },
    { mode: "local while team settings load", permissions: null, teamSettingsAllowed: null, hasTeam: false, expected: [true, true, true] },
  ])("preserves menu visibility for $mode", async ({ permissions, teamSettingsAllowed, hasTeam, expected }) => {
    ownerOrAdmin.value = teamSettingsAllowed;
    scriptFetch([permissions === null
      ? { match: /identity\/me$/, status: 404, body: {} }
      : { match: /identity\/me$/, body: meWith(permissions) }]);
    const { useNewBotMenus } = await import("./use-permission");
    let last: ReturnType<typeof useNewBotMenus> | undefined;
    function Probe() {
      last = useNewBotMenus(teamSettingsAllowed, hasTeam);
      return null;
    }
    root = createRoot(document.createElement("div"));
    await act(async () => { root!.render(createElement(Probe)); await settle(); });
    const [showNewBot, showTemplateLibrary, canCustomizeNewBot] = expected;
    expect(last).toEqual({ showNewBot, showTemplateLibrary, canCustomizeNewBot });
  });
});
