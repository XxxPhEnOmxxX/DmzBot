// @vitest-environment happy-dom
// The Apps page in server mode: who manages connectors gets the whole panel, anyone else only what is theirs to use.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../shared/identity/permissions";
import { forgetIdentity } from "@/identity/use-identity";
import { setLocale } from "@/lib/i18n";
import { scriptFetch, settle } from "@/testing/identity-dom";

const f = vi.hoisted(() => ({ asked: [] as string[], mine: null as (() => Promise<unknown>) | null }));
vi.mock("@/state/store", () => ({
  api: vi.fn(async (path: string) => {
    f.asked.push(path);
    if (path === "/api/team/my-connections" && f.mine) return f.mine();
    if (path === "/api/team/my-connections") return { available: true, apps: [{ slug: "gmail", name: "Gmail", connected: false }], bots: [] };
    throw new Error(`forbidden ${path}`);
  }),
  useStore: () => ({ state: { pluginsSurface: "apps", bots: [], instances: [] }, dispatch: vi.fn() }),
}));
vi.mock("@/state/store-select", () => ({ useStoreDispatch: () => vi.fn(), useStoreSelector: () => undefined }));
vi.mock("./PluginsPanel", () => ({ PluginsPanel: () => createElement("div", { "data-whole-panel": true }) }));
vi.mock("./github/GithubAppCard", () => ({ GithubAppCard: () => createElement("div", { "data-github": true }) }));
vi.mock("./ServiceIcon", () => ({ ServiceIcon: () => null }));
vi.mock("./EmailCard", () => ({ EmailCard: () => createElement("div", { "data-email": true }) }));
const { AppsScreen } = await import("./AppsScreen");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const open = async (permissions: Permission[] | null) => {
  forgetIdentity();
  scriptFetch([permissions
    ? { match: "/api/identity/me", body: { person: { id: "p1", email: "a@example.test", name: "Ada", profile: { id: "x", kind: "custom", name: "X" } }, permissions } }
    : { match: "/api/identity/me", status: 404 }]);
  await act(async () => { root.render(createElement(AppsScreen)); await settle(); });
  await act(async () => { await settle(); });
};

beforeEach(() => { setLocale("en"); f.asked.length = 0; f.mine = null; host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("the Apps page in server mode", () => {
  it("gives who doesn't manage connectors their own connections alone, asking nothing they would be refused", async () => {
    await open(["connections.own"]);
    expect(host.querySelector("[data-whole-panel]")).toBeNull();
    expect(host.querySelector("[data-my-connections]")).not.toBeNull();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(f.asked).toEqual(["/api/team/my-connections"]);
  });

  it("gives whoever may connect their own apps their own mailbox too, and no one else", async () => {
    await open(["connections.own"]);
    expect(host.querySelector("[data-email]")).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    await open(["bots.manage"]);
    expect(host.querySelector("[data-email]")).toBeNull();
  });

  it("gives whoever may connect their own apps their own GitHub too, without managing bots", async () => {
    await open(["connections.own"]);
    expect(host.querySelector("[data-github]")).not.toBeNull();
  });

  it("keeps the GitHub sign-in from who may not connect anything, managing bots or not", async () => {
    await open(["bots.manage"]);
    expect(host.querySelector("[data-github]")).toBeNull();
  });

  it("says why to who may not connect anything", async () => {
    await open([]);
    expect(host.textContent).toContain("Only an admin of this installation can connect apps here.");
    expect(f.asked).toEqual([]);
  });

  it("says it is loading until the connections are read", async () => {
    f.mine = () => new Promise(() => {});
    await open(["connections.own"]);
    expect(host.textContent).toContain("Loading catalog");
  });

  it("says so when the connections can't be read, and reads them again on Retry", async () => {
    f.mine = () => Promise.reject(new Error("boom"));
    await open(["connections.own"]);
    expect(host.textContent).toContain("Couldn’t load connected apps");
    f.mine = null;
    const retry = [...host.querySelectorAll("button")].find((button) => button.textContent === "Retry")!;
    await act(async () => { retry.click(); await settle(); });
    expect(host.textContent).not.toContain("Couldn’t load connected apps");
    expect(host.querySelector('[data-app-tile="gmail"]')).not.toBeNull();
  });

  it("keeps Tab inside the dialog", async () => {
    // happy-dom lays nothing out: every element counts as on screen here.
    const rects = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    await open(["connections.own"]);
    const controls = [...host.querySelectorAll<HTMLElement>('[role="dialog"] button:not([disabled])')];
    const tab = (shiftKey = false) => {
      const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(document.activeElement).toBe(controls[0]);
    controls.at(-1)!.focus();
    expect(tab()).toBe(true);
    expect(document.activeElement).toBe(controls[0]);
    expect(tab(true)).toBe(true);
    expect(document.activeElement).toBe(controls.at(-1));
    document.body.focus();
    (document.activeElement as HTMLElement).blur();
    expect(tab()).toBe(true);
    expect(host.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true);
    rects.mockRestore();
  });

  it("is the whole panel for who manages connectors", async () => {
    await open(["connectors.manage", "connections.own"]);
    expect(host.querySelector("[data-whole-panel]")).not.toBeNull();
  });

  it("keeps the person's own connections, and no more, when /me cannot be read", async () => {
    await open(null);
    expect(host.querySelector("[data-whole-panel]")).toBeNull();
    expect(host.querySelector("[data-my-connections]")).not.toBeNull();
    expect(host.textContent).not.toContain("Only an admin");
  });
});
