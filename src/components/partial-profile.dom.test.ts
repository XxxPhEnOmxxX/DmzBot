// @vitest-environment happy-dom
// What a person who holds only some of the administrative permissions sees: each control follows the permission its route takes.
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../shared/identity/permissions";
import { forgetIdentity } from "@/identity/use-identity";
import { scriptFetch, settle } from "@/testing/identity-dom";

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/store", () => ({ api: fixture.api }));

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
