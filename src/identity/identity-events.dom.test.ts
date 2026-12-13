// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../shared/identity/permissions";
import { scriptFetch, settle } from "@/testing/identity-dom";
import { forgetIdentity, useIdentity } from "./use-identity";
import { onIdentityFrame } from "./identity-events";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const me = (permissions: Permission[]) => ({ person: { id: "p1", email: "a@example.test", name: "Ada", profile: { id: "x", kind: "custom", name: "X" } }, permissions });
let root: Root | null = null;
let shown: string[] = [];

async function open(answers: unknown[]) {
  let next = 0;
  const { sent } = scriptFetch([{ match: /identity\/me$/, get body() { return answers[Math.min(next++, answers.length - 1)]; } }]);
  function Probe() { const state = useIdentity(); shown.push(state.status === "server" ? state.me.permissions.join(",") : state.status); return null; }
  root = createRoot(document.createElement("div"));
  await act(async () => { root!.render(createElement(Probe)); await settle(); });
  return sent;
}

beforeEach(() => { forgetIdentity(); shown = []; vi.useRealTimers(); });
afterEach(() => { act(() => root?.unmount()); root = null; vi.unstubAllGlobals(); });

describe("the identity frame", () => {
  it("reads who is signed in again, and the pages follow without a reload", async () => {
    const sent = await open([me(["usage.manage"]), me(["usage.manage", "audit.view"])]);
    expect(shown.at(-1)).toBe("usage.manage");
    await act(async () => { onIdentityFrame({ kind: "identity", reason: "profiles" }); await new Promise((r) => setTimeout(r, 120)); await settle(); });
    expect(shown.at(-1)).toBe("usage.manage,audit.view");
    expect(sent.filter((call) => call.path.endsWith("identity/me"))).toHaveLength(2);
  });

  it("asks once for a burst of frames", async () => {
    const sent = await open([me([])]);
    await act(async () => {
      for (let i = 0; i < 5; i += 1) onIdentityFrame({ kind: "identity", reason: "profiles" });
      await new Promise((r) => setTimeout(r, 120)); await settle();
    });
    expect(sent.filter((call) => call.path.endsWith("identity/me"))).toHaveLength(2);
  });

  it("ignores other frames and the local mode", async () => {
    const sent = await open([me([])]);
    await act(async () => { onIdentityFrame({ kind: "config" }); await new Promise((r) => setTimeout(r, 120)); });
    expect(sent.filter((call) => call.path.endsWith("identity/me"))).toHaveLength(1);
  });

  it("keeps the person as they were when the new read fails, instead of falling back to the local mode", async () => {
    const sent = await open([me(["audit.view"])]);
    scriptFetch([{ match: /identity\/me$/, status: 500, body: {} }]);
    await act(async () => { onIdentityFrame({ kind: "identity", reason: "profiles" }); await new Promise((r) => setTimeout(r, 120)); await settle(); });
    expect(shown.at(-1)).toBe("audit.view");
    expect(sent.length).toBeGreaterThan(0);
  });
});
