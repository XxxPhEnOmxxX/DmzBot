// @vitest-environment happy-dom
// "My connections": a person's own sign-in or key for the company's MCP servers (2026-12-17-21).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const f = vi.hoisted(() => ({ api: vi.fn(), open: vi.fn(async (_url: string) => true) }));
vi.mock("@/state/store", () => ({ api: f.api }));
vi.mock("@/lib/connector-oauth", () => ({ reserveConnectionPage: () => ({ open: f.open, cancel: vi.fn() }) }));
const { MyConnections } = await import("./MyConnections");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
let mine: Record<string, unknown>, auth: Record<string, unknown>;
const server = (extra: Record<string, unknown> = {}) => ({ name: "notes", host: "notes.example.com", connected: false, how: null, offers: "sign-in", ...extra });
const show = async (servers: unknown[], extra: Record<string, unknown> = {}) => {
  mine = { available: true, apps: [], bots: [], mcp: servers, ...extra };
  await act(async () => { root.render(createElement(MyConnections)); });
};
const calls = () => f.api.mock.calls.map(([path, init]) => [(init as RequestInit | undefined)?.method ?? "GET", path, (init as RequestInit | undefined)?.body].filter(Boolean).join(" "));
const row = (name = "notes") => host.querySelector<HTMLElement>(`[data-my-server="${name}"]`)!;
const button = (text: string) => [...row().querySelectorAll("button")].find((each) => each.textContent === text)!;
const press = async (text: string) => { await act(async () => { button(text).click(); }); };
const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

beforeEach(() => {
  setLocale("en");
  auth = { flowId: "f1", authorizationUrl: "https://id.example.com/authorize" };
  f.api.mockReset(); f.open.mockClear();
  f.api.mockImplementation(async (path: string) => (path === "/api/team/my-connections" ? mine : path.endsWith("/sign-in") ? { auth } : { ok: true }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("my MCP servers", () => {
  it("signs in on a page of the provider's", async () => {
    await show([server()]);
    expect(row().textContent).toContain("notes.example.com");
    await press("Connect");
    expect(calls()).toContain("POST /api/team/my-connections/mcp/notes/sign-in");
    expect(f.open).toHaveBeenCalledWith("https://id.example.com/authorize");
    expect(row().textContent).toContain("Finish signing in");
  });

  it("takes the address pasted back where the provider can't return here", async () => {
    auth = { ...auth, pasteBack: true };
    await show([server()]);
    await press("Connect");
    await type(row().querySelector<HTMLInputElement>('input[aria-label="Redirect URL"]')!, "http://127.0.0.1:1/mcp-oauth/callback?code=c&state=s");
    await press("Complete sign-in");
    expect(calls()).toContain('POST /api/team/my-connections/mcp/notes/sign-in/f1 {"callbackUrl":"http://127.0.0.1:1/mcp-oauth/callback?code=c&state=s"}');
  });

  it("saves their own key, and never shows it again", async () => {
    await show([server({ offers: "key" })]);
    await press("Add key");
    const input = row().querySelector<HTMLInputElement>('input[type="password"]')!;
    expect(input.getAttribute("aria-label")).toBe("Your key for notes");
    await type(input, "my-own-key-000000");
    await press("Connect");
    expect(calls()).toContain('PUT /api/team/my-connections/mcp/notes/key {"value":"my-own-key-000000"}');
    expect(host.innerHTML).not.toContain("my-own-key-000000");
  });

  it("offers a key beside the sign-in where the server takes either", async () => {
    await show([server({ key: true })]);
    await press("Use an API key instead");
    expect(row().querySelector('input[type="password"]')).not.toBeNull();
  });

  it("disconnects what they connected", async () => {
    await show([server({ connected: true, how: "key", offers: "key" })]);
    await press("Disconnect");
    expect(calls()).toContain("DELETE /api/team/my-connections/mcp/notes");
  });

  it("says why it can't sign in on a server with no public address", async () => {
    await show([server({ signIn: "no-public-address" })]);
    expect(row().textContent).toContain("DMZ_PUBLIC_URL");
    expect(button("Connect").disabled).toBe(true);
  });

  it("lists them with no Composio key, and not where connections are closed", async () => {
    await show([server()], { ownApps: "needs-key" });
    expect(row()).not.toBeNull();
    act(() => root.unmount()); root = createRoot(host);
    await show([server()], { available: false });
    expect(row()).toBeNull();
  });
});
