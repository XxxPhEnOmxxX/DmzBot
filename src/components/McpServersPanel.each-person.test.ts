// @vitest-environment happy-dom
// In server mode, who manages connectors chooses, server by server, that each person connects their own (2026-12-17-21).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const f = vi.hoisted(() => ({ api: vi.fn(), identity: { status: "server", me: { permissions: ["connectors.manage"] } } as { status: string; me?: unknown } }));
vi.mock("@/state/store", () => ({ api: f.api, useStore: () => ({ state: { config: null }, dispatch: vi.fn() }) }));
vi.mock("@/identity/use-identity", async (original) => ({ ...await original<typeof import("@/identity/use-identity")>(), useIdentity: () => f.identity, currentIdentity: () => f.identity }));
const { McpServersPanel } = await import("./McpServersPanel");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root, listing: Array<Record<string, unknown>>;
const confirm = vi.fn((_message?: string) => true);
const notes = (scope: string) => ({ name: "notes", type: "http", url: "https://notes.example.com/mcp", headerKeys: [], enabled: true, scope, auth: "needs-sign-in" });
const calls = () => f.api.mock.calls.map(([path, init]) => [(init as RequestInit | undefined)?.method ?? "GET", path, (init as RequestInit | undefined)?.body].filter(Boolean).join(" "));
const choice = () => host.querySelector<HTMLButtonElement>("[data-mcp-each-person] button[role=switch]");
const show = async () => { await act(async () => { root.render(createElement(McpServersPanel)); }); };
const press = async () => { await act(async () => { choice()!.click(); }); };

beforeEach(() => {
  setLocale("en");
  listing = [notes("team")];
  f.identity.status = "server";
  f.api.mockReset(); confirm.mockClear(); confirm.mockReturnValue(true);
  f.api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/team/connection-scopes") listing = [notes(JSON.parse(String(init!.body)).scope)];
    return { servers: listing };
  });
  vi.stubGlobal("confirm", confirm);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("each person connects their own", () => {
  it("is chosen after saying what stops using the server, and then offers no company sign-in", async () => {
    await show();
    expect(choice()!.getAttribute("aria-checked")).toBe("false");
    await press();
    expect(confirm.mock.calls[0]![0]).toContain("Rooms and routines stop using it");
    expect(calls()).toContain('PUT /api/team/connection-scopes {"kind":"mcp","id":"notes","scope":"person"}');
    expect(choice()!.getAttribute("aria-checked")).toBe("true");
    expect(host.textContent).toContain("My connections");
    expect([...host.querySelectorAll("button")].map((each) => each.textContent?.trim())).not.toContain("Sign in");
  });

  it("goes back to the company after saying the people's keys stay unused and unseen", async () => {
    listing = [notes("person")];
    await show();
    await press();
    expect(confirm.mock.calls[0]![0]).toContain("nobody can see them");
    expect(calls()).toContain('PUT /api/team/connection-scopes {"kind":"mcp","id":"notes","scope":"team"}');
  });

  it("changes nothing when they don't confirm, and shows why the server refused", async () => {
    confirm.mockReturnValue(false);
    await show();
    await press();
    expect(calls().filter((call) => call.startsWith("PUT"))).toEqual([]);
    confirm.mockReturnValue(true);
    f.api.mockImplementation(async (path: string) => { if (path === "/api/team/connection-scopes") throw new Error("Remove the company's key first."); return { servers: listing }; });
    await press();
    expect(host.textContent).toContain("Remove the company's key first.");
  });

  it("is not offered outside server mode", async () => {
    f.identity.status = "local";
    await show();
    expect(choice()).toBeNull();
  });
});
