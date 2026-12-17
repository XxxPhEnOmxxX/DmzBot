// @vitest-environment happy-dom
// "My connections" in server mode: why it can't be used, whose accounts these are, and which bots they serve.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const f = vi.hoisted(() => ({ api: vi.fn(), open: vi.fn(async () => true) }));
vi.mock("@/state/store", () => ({ api: f.api }));
vi.mock("@/lib/connector-oauth", () => ({ reserveConnectionPage: () => ({ open: f.open, cancel: vi.fn() }) }));
const { MyConnections } = await import("./MyConnections");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
let mine: Record<string, unknown>;
const ready = () => ({
  available: true,
  apps: [{ slug: "gmail", name: "Gmail", connected: false }, { slug: "googlecalendar", name: "Google Calendar", connected: true }],
  bots: [
    { id: "adas", name: "Ada's", own: true, allowed: true, sharedFolder: false },
    { id: "bens", name: "Ben's", own: false, allowed: false, sharedFolder: true },
  ],
});
const show = async () => { await act(async () => { root.render(createElement(MyConnections)); }); };
const calls = () => f.api.mock.calls.map(([path, init]) => [(init as RequestInit | undefined)?.method ?? "GET", path, (init as RequestInit | undefined)?.body].filter(Boolean).join(" "));
const bot = (id: string) => host.querySelector(`[data-connection-bot="${id}"]`)!;

beforeEach(() => {
  setLocale("en");
  mine = ready();
  f.api.mockReset(); f.open.mockClear();
  f.api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/team/my-connections") return mine;
    return init?.method === "POST" ? { url: "https://connect.example.test/link" } : {};
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("My connections", () => {
  it("is not there on a server without them: a refused read, or a team's Cloud", async () => {
    f.api.mockRejectedValue(new Error("Only a team's Cloud has connections for each person."));
    await show();
    expect(host.innerHTML).toBe("");
    act(() => root.unmount()); root = createRoot(host);
    f.api.mockResolvedValue({ apps: [{ slug: "gmail", name: "Gmail", connected: false }] });
    await show();
    expect(host.innerHTML).toBe("");
  });

  it("says why when the server may not hold them, and offers no Connect", async () => {
    mine = { ...ready(), available: false };
    await show();
    expect(host.textContent).toContain("Personal connections need the bot sandbox");
    expect(host.querySelectorAll("button")).toHaveLength(0);
  });

  it("leaves the company's catalog its apps while closed, so each one's tile can say why", async () => {
    const heard: string[][] = [];
    const onApps = (slugs: string[]) => heard.push(slugs);
    mine = { ...ready(), available: false };
    await act(async () => { root.render(createElement(MyConnections, { onApps })); });
    expect(heard.at(-1)).toEqual([]);
    act(() => root.unmount()); root = createRoot(host);
    mine = ready();
    await act(async () => { root.render(createElement(MyConnections, { onApps })); });
    expect(heard.at(-1)).toEqual(["gmail", "googlecalendar"]);
  });

  it("says it is checking the bot sandbox, and reads again by itself until it answers", async () => {
    vi.useFakeTimers();
    try {
      mine = { ...ready(), available: false, checking: true };
      await show();
      expect(host.textContent).toContain("still checking its bot sandbox");
      expect(host.textContent).not.toContain("Ask an administrator");
      expect(host.querySelectorAll("button")).toHaveLength(0);
      mine = ready();
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      expect(host.querySelector('[data-app-tile="gmail"] button')?.textContent).toBe("Connect");
    } finally {
      vi.useRealTimers();
    }
  });

  it("says why when the company has no Composio key, offers no Connect, and still lets her choose the bots", async () => {
    mine = { ...ready(), ownApps: "needs-key" };
    await show();
    expect(host.textContent).toContain("Composio key");
    expect(host.querySelectorAll("[data-app-tile] button")).toHaveLength(0);
    expect(bot("bens").textContent).toContain("Its owner configures it");
    await act(async () => { (bot("bens").querySelector('[role="switch"]') as HTMLElement).click(); });
    expect(calls()).toContain('PUT /api/team/my-connections/bots/bens {"allowed":true}');
  });

  it("says whose accounts these are and who else reaches them, before Connect", async () => {
    await show();
    expect(host.textContent).toContain("your own accounts, not the company's");
    expect(host.textContent).toContain("company's Composio account can reach");
    expect([...host.querySelectorAll("[data-app-tile] button")].map((button) => button.textContent)).toEqual(["Connect", "Disconnect"]);
    await act(async () => { (host.querySelector('[data-app-tile="gmail"] button') as HTMLButtonElement).click(); });
    expect(calls()).toContain("POST /api/team/my-connections/apps/gmail/connect");
  });

  it("warns about another person's bot and one whose folder others read, and saves the choice", async () => {
    await show();
    expect(bot("adas").textContent).not.toMatch(/owner configures|own folder/);
    expect(bot("bens").textContent).toContain("Its owner configures it");
    expect(bot("bens").textContent).toContain("what it saves there, they can read");
    expect(bot("adas").querySelector('[role="switch"]')!.getAttribute("aria-checked")).toBe("true");
    await act(async () => { (bot("bens").querySelector('[role="switch"]') as HTMLButtonElement).click(); });
    expect(calls()).toContain('PUT /api/team/my-connections/bots/bens {"allowed":true}');
    expect(calls().at(-1)).toBe("GET /api/team/my-connections");
  });
});
