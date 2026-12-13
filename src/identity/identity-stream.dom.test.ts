// @vitest-environment happy-dom
// The server ends the stream of whoever's profile changed before it can send the `identity` frame, so a stream that comes
// back without resuming is when the permissions are read again. The real provider and its live stream, against a script.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

class FixtureEventSource {
  static opened: FixtureEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor(readonly url: string) { FixtureEventSource.opened.push(this); }
  close() {}
  send(frame: object) { this.onmessage?.({ data: JSON.stringify(frame) }); }
}

const { StoreProvider } = await import("@/state/store");
const { useIdentity } = await import("./use-identity");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.unstubAllGlobals());

const task = () => new Promise((resolve) => setTimeout(resolve, 0));
const settle = async () => { for (let i = 0; i < 20; i++) await act(task); };

describe("a stream that starts over", () => {
  it("reads the permissions again, so a changed profile shows without signing in again", async () => {
    let permissions = ["usage.manage"];
    vi.stubGlobal("EventSource", FixtureEventSource);
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/api/identity/me")) return Response.json({ person: { id: "p1", email: "a@example.test", name: "Ada" }, permissions });
      const answers: Record<string, unknown> = { "/api/bots": { bots: [], groups: [] }, "/api/instances": { instances: [] }, "/api/routines": { routines: [], runs: [] }, "/api/webhooks": { webhooks: [], attempts: [] } };
      return Response.json(answers[url.replace(/^https?:\/\/[^/]+/, "").replace(/\?.*$/, "")] ?? {});
    }));
    let shown = "";
    const Probe = () => { const state = useIdentity(); shown = state.status === "server" ? state.me.permissions.join(",") : state.status; return null; };
    const root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(StoreProvider, null, createElement(Probe))));
    await settle();
    const stream = () => FixtureEventSource.opened.at(-1)!;
    act(() => stream().send({ kind: "hello", resumed: false, cursor: "run:0" }));
    await settle();
    expect(shown).toBe("usage.manage");

    permissions = ["usage.manage", "audit.view"];
    act(() => stream().send({ kind: "hello", resumed: false, cursor: "run:1" }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 120)));
    await settle();
    expect(shown).toBe("usage.manage,audit.view");
    act(() => root.unmount());
  });
});
