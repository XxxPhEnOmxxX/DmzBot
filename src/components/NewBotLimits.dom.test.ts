// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ api: vi.fn(), ask: null as null | ((create: (answer: unknown) => Promise<void>) => Promise<void>) }));
vi.mock("@/state/store", async (original) => ({ ...await original<object>(), api: fixture.api }));
vi.mock("@/lib/new-bot", async (original) => ({ ...await original<object>(), setNewBotLimitsAsker: (ask: typeof fixture.ask) => { fixture.ask = ask; } }));
import { pickOption } from "@/testing/select";
import { NewBotLimitsHost } from "./NewBotLimits";

const START = {
  limits: {}, closedOnly: [], engine: "claudeAgent", personApps: ["gmail"],
  apps: [{ slug: "slack", released: true, on: true, level: "write", accounts: [] }], mcp: [{ name: "crm", enabled: true, on: true, released: true }],
};
let container: HTMLDivElement, root: Root;
const create = vi.fn(async (_answer: unknown) => {});
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fixture.api.mockReset().mockResolvedValue(START); create.mockReset().mockResolvedValue(undefined);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(createElement(NewBotLimitsHost)));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const dialog = () => document.querySelector<HTMLElement>("[data-new-bot-limits-window]");
const open = async () => { let ended = false; await act(async () => { void fixture.ask!(create).then(() => { ended = true; }); }); return () => ended; };
const button = (label: string, within: ParentNode = dialog()!) => [...within.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === label)!;
const click = (element: HTMLElement) => act(async () => element.click());
const app = (slug: string) => dialog()!.querySelector<HTMLElement>(`[data-limit-app="${slug}"]`)!;
const name = (value: string) => act(async () => {
  const input = dialog()!.querySelector("input")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});

it("shows what the bot would have, says only an administrator gives more, and asks for it closed", async () => {
  const ended = await open();
  expect(fixture.api).toHaveBeenCalledExactlyOnceWith("/api/new-bot");
  expect(dialog()!.textContent).toContain("Once it's made, only an administrator can give it more access.");
  expect(document.activeElement).toBe(dialog()!.querySelector("input"));
  expect(button("Create bot").disabled).toBe(true);
  await name("  Caixa ");
  await click(button("Off", app("slack")));
  await click(button("Read", app("gmail")));
  await click(button("Let this bot use crm"));
  await click(button("Computer and browser"));
  await act(async () => pickOption("[data-limit-level]", "ask"));
  await click(button("Create bot"));
  expect(create).toHaveBeenCalledExactlyOnceWith({ name: "Caixa", settings: { approvalMode: "ask", computer: "off", connectorScopes: { apps: { email: "write", gmail: "read" } }, mcpServers: [] } });
  expect([dialog(), ended()]).toEqual([null, true]);
});

it("what was taken can be given back before it is made, and never past the default", async () => {
  fixture.api.mockResolvedValue({ ...START, limits: { computer: "off", connectorScopes: { apps: { slack: "read", gmail: "write" } } } });
  await open();
  await name("Caixa");
  expect(button("Read & write", app("slack")).disabled).toBe(true);
  expect(app("email")).toBeNull();
  expect(button("Computer and browser").disabled).toBe(true);
  expect(dialog()!.textContent).toContain("Off in the default for new bots");
  await click(button("Off", app("gmail")));
  await click(button("Read & write", app("gmail")));
  await click(button("Create bot"));
  expect(create).toHaveBeenCalledExactlyOnceWith({ name: "Caixa", settings: {} });
});

it("makes nothing while it does not know what the bot would have, and tries again", async () => {
  fixture.api.mockRejectedValueOnce(new Error("offline"));
  await open();
  await name("Caixa");
  expect(button("Create bot").disabled).toBe(true);
  await click(button("Try again"));
  expect(app("slack")).not.toBeNull();
  expect(button("Create bot").disabled).toBe(false);
});

it("a refusal is said in the window, which keeps what was chosen and reads the default again", async () => {
  await open();
  await name("Caixa");
  await click(button("Read", app("slack")));
  create.mockRejectedValueOnce(new Error("The default changed."));
  fixture.api.mockResolvedValue({ ...START, mcp: [] });
  await click(button("Create bot"));
  expect(dialog()!.querySelector("[role=alert]")!.textContent).toBe("Couldn't make a new bot: The default changed.");
  expect(button("Read", app("slack")).getAttribute("aria-pressed")).toBe("true");
  expect(button("Let this bot use crm")).toBeUndefined();
  await click(button("Create bot"));
  expect(create).toHaveBeenLastCalledWith({ name: "Caixa", settings: { connectorScopes: { apps: { email: "write", gmail: "write", slack: "read" } } } });
  expect(dialog()).toBeNull();
});

it("while it is being made it is asked once and stays open; before that, Cancel and Escape make nothing", async () => {
  let ended = await open();
  await act(async () => { dialog()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
  expect([dialog(), ended()]).toEqual([null, true]);
  ended = await open();
  await click(button("Cancel"));
  expect([dialog(), ended()]).toEqual([null, true]);
  expect(create).not.toHaveBeenCalled();

  await open();
  await name("Caixa");
  let made = () => {};
  create.mockReturnValueOnce(new Promise<void>((resolve) => { made = resolve; }));
  await act(async () => { for (let press = 0; press < 2; press++) dialog()!.querySelector("form")!.requestSubmit(); });
  expect([button("Create bot").disabled, button("Cancel").disabled]).toEqual([true, true]);
  await act(async () => { dialog()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
  expect(create).toHaveBeenCalledTimes(1);
  expect(dialog()).not.toBeNull();
  await act(async () => made());
  expect(dialog()).toBeNull();
});
