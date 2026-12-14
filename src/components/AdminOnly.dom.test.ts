// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../shared/identity/permissions";
import { setLocale } from "@/lib/i18n";
import { forgetIdentity } from "@/identity/use-identity";
import { scriptFetch, settle } from "@/testing/identity-dom";

const owner = vi.hoisted(() => ({ value: false as boolean | null }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => owner.value }));
vi.mock("@/state/team-people", () => ({ useCloudTeamPeople: () => null }));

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
const local = [{ match: /identity\/me$/, status: 404, body: {} }];

beforeEach(() => { setLocale("en"); forgetIdentity(); owner.value = false; });
afterEach(() => { act(() => root?.unmount()); vi.unstubAllGlobals(); });

describe("AdminOnly", () => {
  it("hides what the server mode person has no permission for, with no sentence in its place", async () => {
    await render(server(["usage.manage"]), { permission: "providers.manage" });
    expect(host.querySelector("[data-controls]")).toBeNull();
    expect(host.querySelector("[data-admin-only]")).toBeNull();
    expect(host.textContent).toBe("");
  });
  it("shows it to who has the permission", async () => {
    await render(server(["providers.manage"]), { permission: "providers.manage" });
    expect(host.querySelector("[data-controls]")).not.toBeNull();
  });
  it("keeps the sentence in the local mode, as it is today", async () => {
    await render(local, { permission: "providers.manage" });
    expect(host.querySelector("[data-controls]")).toBeNull();
    expect(host.querySelector("[data-admin-only]")).not.toBeNull();
  });
  it("shows the controls to a local owner", async () => {
    owner.value = true;
    await render(local, { permission: "providers.manage" });
    expect(host.querySelector("[data-controls]")).not.toBeNull();
  });
});
