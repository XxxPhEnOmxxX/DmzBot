// @vitest-environment happy-dom
// Server mode (2026-12-13-04): "About you" is each person's own, read and written at /api/me and never at the server's
// one profile. The name and address come from the account and are only shown. The server's answers are simulated.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ api: vi.fn(), dispatch: vi.fn() }));
const identity = vi.hoisted(() => ({ state: { status: "local" } as unknown }));
vi.mock("@/identity/use-identity", () => ({ useIdentity: () => identity.state, currentIdentity: () => identity.state }));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  api: fixture.api,
  useStore: () => ({
    state: { config: { profile: { name: "Server Owner", email: "owner@acme.test", aboutMe: "The server's one profile" }, everyBotRules: undefined } },
    dispatch: fixture.dispatch,
  }),
}));

const { DisplayNameSetting } = await import("./DisplayNameSetting");
const { ProfileFields } = await import("./ProfileSettings");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
let answers: { get: () => Promise<unknown>; put: () => Promise<unknown> };

beforeEach(() => {
  identity.state = { status: "server", me: { person: { id: "u1", email: "bia@acme.test", name: "Bia" }, permissions: [] } };
  answers = {
    get: async () => ({ name: "Bia", email: "bia@acme.test", aboutMe: "Likes durian" }),
    put: async () => ({ name: "Bia", email: "bia@acme.test", aboutMe: "Likes mango" }),
  };
  fixture.dispatch = vi.fn();
  fixture.api.mockReset();
  fixture.api.mockImplementation((_path: string, init?: RequestInit) => (init?.method === "PUT" ? answers.put() : answers.get()));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const show = async () => { await act(async () => root.render(createElement(ProfileFields))); };
const area = () => host.querySelector("textarea");
const button = (name: string) => [...host.querySelectorAll("button")].find((one) => one.textContent?.trim() === name);
const type = async (text: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area()!, text);
    area()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { area()!.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
};

describe("About you in server mode", () => {
  it("shows the account's name and address, not editable, with their own picture and no server profile", async () => {
    await show();
    expect(host.textContent).toContain("Bia");
    expect(host.textContent).toContain("bia@acme.test");
    expect(host.textContent).not.toContain("Server Owner");
    // The one field is the picture chooser; the name and address are not typed here.
    expect([...host.querySelectorAll("input")].map((input) => input.type)).toEqual(["file"]);
  });

  it("reads and saves the person's own text at /api/me, and never the server's profile", async () => {
    await show();
    expect(area()!.value).toBe("Likes durian");
    expect(area()!.maxLength).toBe(4_000);
    await type("Likes mango");
    expect(fixture.api.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "PUT")).toEqual([
      ["/api/me", expect.objectContaining({ method: "PUT", body: JSON.stringify({ aboutMe: "Likes mango" }) })],
    ]);
    // Their own routes alone: the text, and what bots learned about them.
    expect(fixture.api.mock.calls.every(([path]) => path === "/api/me" || path === "/api/me/learned")).toBe(true);
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(host.querySelector('[role="status"]')!.textContent).toBe("Saved");
  });

  it("says it is loading until the text arrives", async () => {
    answers.get = () => new Promise(() => {});
    await show();
    expect(host.textContent).toContain("Checking…");
    expect(area()).toBeNull();
  });

  it("offers to try again when the text cannot be read", async () => {
    const working = answers.get;
    answers.get = async () => { throw new Error("offline"); };
    await show();
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("Couldn't load");
    expect(area()).toBeNull();
    answers.get = working;
    await act(async () => button("Try again")!.click());
    expect(area()!.value).toBe("Likes durian");
  });

  it("keeps what was typed when saving fails, and saves it on a second try", async () => {
    const working = answers.put;
    answers.put = async () => { throw new Error("offline"); };
    await show();
    await type("Likes mango");
    expect(area()!.value).toBe("Likes mango");
    answers.put = working;
    await act(async () => button("Retry")!.click());
    expect(host.querySelector('[role="status"]')!.textContent).toBe("Saved");
  });

  it("does not ask for a second name to go by on this server", async () => {
    await act(async () => root.render(createElement(DisplayNameSetting)));
    expect(host.innerHTML).toBe("");
    expect(fixture.api).not.toHaveBeenCalled();
  });
});
