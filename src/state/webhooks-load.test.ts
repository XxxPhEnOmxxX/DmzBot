// @vitest-environment happy-dom
// The real provider: a webhooks read that fails is told apart from having none.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { AppState } from "./store";

class FixtureEventSource {
  static opened: FixtureEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string; lastEventId?: string }) => void) | null = null;
  constructor(readonly url: string) { FixtureEventSource.opened.push(this); }
  close() {}
}

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const { StoreProvider, useStore } = await import("./store");

it("marks the webhooks as not loaded when their read fails", async () => {
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", (path: string) => {
    if (path.startsWith("/api/webhooks")) return json({ error: "down" }, 500);
    if (path.startsWith("/api/bots?")) return json({ bots: [], groups: [] });
    if (path.startsWith("/api/instances")) return json({ instances: [] });
    if (path.startsWith("/api/routines")) return json({ routines: [], runs: [] });
    return json({});
  });
  let seen!: AppState;
  const Probe = () => { seen = useStore().state; return null; };
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  flushSync(() => root.render(createElement(StoreProvider, null, createElement(Probe))));
  const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
  await settle();
  FixtureEventSource.opened[0]!.onmessage?.({ data: JSON.stringify({ kind: "hello", resumed: false, cursor: "run:0" }) });
  await settle();
  expect(seen.webhooksLoadState).toBe("error");
  root.unmount();
  vi.unstubAllGlobals();
});
