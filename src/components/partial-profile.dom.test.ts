// @vitest-environment happy-dom
// What a person who holds only some of the administrative permissions sees: each control follows the permission its route takes.
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../shared/identity/permissions";
import { forgetIdentity } from "@/identity/use-identity";
import { scriptFetch, settle } from "@/testing/identity-dom";

const fixture = vi.hoisted(() => ({ api: vi.fn(), members: {} as Record<string, unknown> }));
vi.mock("@/state/store", () => ({ api: fixture.api }));
vi.mock("@/state/store-select", () => ({ useStoreSelector: (select: (state: unknown) => unknown) => select({ departmentMeta: { members: fixture.members } }) }));
vi.mock("@/lib/default-bot", () => ({ useSessionEmail: () => "ada@example.test" }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const me = (permissions: Permission[]) => [{ match: /identity\/me$/, body: { person: { id: "p1", email: "ada@example.test", name: "Ada", profile: { id: "x", kind: "custom", name: "X" } }, permissions } }];
let root: Root;
let host: HTMLElement;
beforeEach(() => { forgetIdentity(); host = document.createElement("div"); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

async function mount(permissions: Permission[], element: () => ReturnType<typeof createElement>) {
  scriptFetch(me(permissions));
  await act(async () => { root.render(element()); await settle(); });
}

describe("Forget on saved steps (DELETE /api/bots/:id/saved-steps/:id takes bots.manage)", () => {
  const message = { id: "m1", role: "bot", kind: "text", at: 1, text: "Done.", savedSteps: { recipeId: "r1", learned: true } };
  const forget = async (permissions: Permission[]) => {
    const { SavedStepsChip } = await import("./SavedStepsChip");
    await mount(permissions, () => createElement(SavedStepsChip, { botId: "b1", message: message as never }));
    return host.querySelector("[data-saved-steps-forget]");
  };
  it("is offered to a profile with only bots.manage", async () => expect(await forget(["bots.manage"])).not.toBeNull());
  it("is not offered to a profile with other administrative permissions", async () => expect(await forget(["usage.manage", "server.manage"])).toBeNull());
});

describe("which departments a person looks after (server/department-access.ts takes bots.manage, or the department's Lead)", () => {
  async function checks(permissions: Permission[]) {
    const { useDepartmentManageCheck, useDepartmentOpenCheck } = await import("@/lib/use-department-lead");
    const seen: { manage?: boolean; open?: boolean } = {};
    function Probe() { seen.manage = useDepartmentManageCheck()("Ops"); seen.open = useDepartmentOpenCheck()("Ops"); return null; }
    await mount(permissions, () => createElement(Probe));
    return seen;
  }
  it("opens every department to bots.manage alone", async () => expect(await checks(["bots.manage"])).toEqual({ manage: true, open: true }));
  it("opens none of them to other permissions, when the person is not on the list", async () => expect(await checks(["server.manage", "usage.manage"])).toEqual({ manage: false, open: false }));
});
