// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Automation } from "@/lib/automations";

const fixture = vi.hoisted(() => ({ state: {} as Record<string, unknown>, dispatch: vi.fn(), api: vi.fn(async (..._args: unknown[]) => ({}) as unknown) }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
  api: (...args: unknown[]) => fixture.api(...args),
}));
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => false }));

const { useAutomationActions } = await import("./actions");

const schedule = { kind: "schedule", id: "routine-1", enabled: true } as Automation;

let root: Root | null = null;
let actions: ReturnType<typeof useAutomationActions>;
function Probe() {
  actions = useAutomationActions();
  return null;
}

beforeEach(() => {
  fixture.dispatch.mockReset();
  fixture.state = { bots: [], routines: [], webhooks: [] };
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  flushSync(() => root!.render(createElement(Probe)));
});
afterEach(() => { root?.unmount(); root = null; document.body.innerHTML = ""; });

describe("an automation action asked twice before the page has drawn", () => {
  it("starts one run, not two: the second request sees the first still going", () => {
    flushSync(() => { void actions.runNow(schedule); void actions.runNow(schedule); });
    expect(fixture.dispatch).toHaveBeenCalledTimes(1);
  });
});
