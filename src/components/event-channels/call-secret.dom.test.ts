// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { ChannelView } from "../../../shared/event-channel-view";

const server = vi.hoisted(() => ({ api: vi.fn<(path: string, init?: { method?: string; body?: string }) => Promise<unknown>>() }));
vi.mock("@/state/store", () => ({ api: server.api }));
const { CallSecret } = await import("./CallSecret");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const VALUE = "Bearer palavra-secreta-7", ORIGIN = "https://api.example.com";
const channel = (kept: boolean, over: object = {}, revision = 3) => ({ id: "ch_1", revision, canChange: true, source: { mode: "poll", callSecret: { name: "orders-key", origin: ORIGIN, kept, ...over } } }) as unknown as ChannelView;
const refusal = (status: number, body: object, message = "refused") => Object.assign(new Error(message), { status, body });
let container: HTMLDivElement, root: Root;
const onChanged = vi.fn<() => void>();
const show = (view: ChannelView) => act(async () => root.render(createElement(CallSecret, { channel: view, onChanged })));
const input = () => container.querySelector<HTMLInputElement>("input"), page = () => container.textContent ?? "", alert = () => container.querySelector("[role=alert]")?.textContent ?? "";
const button = (name: RegExp) => [...container.querySelectorAll("button")].find((one) => name.test(one.textContent!))!;
const type = (value: string) => act(async () => { input()!.value = value; input()!.dispatchEvent(new Event("input", { bubbles: true })); });
const save = () => act(async () => { container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
/** Every place of the page and of the browser where the value could stay. */
const traces = () => [document.documentElement.outerHTML, ...[...document.querySelectorAll("input,textarea")].map((one) => (one as HTMLInputElement).value), JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), location.href].join("\n");
const logs = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name));

beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  onChanged.mockReset(); server.api.mockReset(); logs.forEach((log) => log.mockClear());
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

it("shows nothing for a call that names no secret, or to who may not change the channel", async () => {
  await show({ ...channel(false), source: { mode: "webhook" } } as ChannelView);
  expect(container.innerHTML).toBe("");
  await show({ ...channel(false), canChange: false } as ChannelView);
  expect(container.innerHTML).toBe("");
});

it("asks for the secret by its name and says the one address it goes to", async () => {
  await show(channel(false));
  expect(page()).toContain("orders-key");
  expect(page()).toContain(ORIGIN);
  expect(input()).toMatchObject({ type: "password", autocomplete: "off", value: "" });
  expect(input()!.labels?.length || input()!.getAttribute("aria-label")).toBeTruthy();
});

it("sends the value once and leaves no trace of it", async () => {
  server.api.mockResolvedValue({ channel: channel(true) });
  await show(channel(false));
  await type(`  ${VALUE} `);
  expect(document.documentElement.outerHTML).not.toContain("palavra-secreta");
  await save();
  expect(server.api.mock.calls).toEqual([["/api/event-channels/ch_1/call-secret", { method: "PUT", body: JSON.stringify({ revision: 3, name: "orders-key", value: VALUE }) }]]);
  expect(onChanged).toHaveBeenCalledOnce();
  expect(input()).toBeNull();
  expect(container.querySelector("[role=status]")!.textContent).toMatch(/saved/i);
  expect(document.activeElement).toBe(button(/^Replace/));
  await show(channel(true));
  await act(async () => button(/^Replace/).click());
  expect(input()!.value).toBe("");
  expect(traces()).not.toContain("palavra-secreta");
  for (const log of logs) expect(log).not.toHaveBeenCalled();
});

it("says a secret was given, never which, and how to stop using it", async () => {
  await show(channel(true));
  expect(input()).toBeNull();
  expect(page()).toMatch(/take its name out of the step/i);
  expect(page()).toMatch(/cancel it in that system/i);
  await act(async () => button(/^Replace/).click());
  expect(document.activeElement).toBe(input());
  await type(VALUE);
  await act(async () => button(/^Cancel/).click());
  expect(input()).toBeNull();
  expect(document.activeElement).toBe(button(/^Replace/));
  expect(traces()).not.toContain("palavra-secreta");
  expect(server.api).not.toHaveBeenCalled();
});

it("forgets what was typed for one address when the call goes to another", async () => {
  await show(channel(false));
  await type(VALUE);
  await show(channel(false, { origin: "https://other.example.com" }, 4));
  expect(input()!.value).toBe("");
  expect(page()).toContain("https://other.example.com");
  expect(page()).toMatch(/another server.*give it again/is);
});

it("asks again for a secret just given when the address changes", async () => {
  server.api.mockResolvedValue({ channel: channel(true) });
  await show(channel(false));
  await type(VALUE);
  await save();
  await show(channel(false, { origin: "https://other.example.com" }, 4));
  expect(input()).not.toBeNull();
  expect(page()).not.toMatch(/saved/i);
});

it("says what went wrong in its own words, with no value in them", async () => {
  await show(channel(false));
  await save();
  expect(server.api).not.toHaveBeenCalled();
  expect(alert()).toMatch(/\w/);
  for (const [cause, says] of [
    [refusal(400, {}, `cannot carry ${VALUE}`), /accents|line break/i],
    [refusal(409, { revision: 4 }, VALUE), /channel changed/i],
    [refusal(500, {}, `failed with ${VALUE}`), /try again/i],
    [new Error(`network ${VALUE}`), /try again/i],
  ] as const) {
    server.api.mockRejectedValueOnce(cause);
    await type(VALUE);
    await save();
    expect(alert()).toMatch(says);
    expect(document.documentElement.outerHTML).not.toContain("palavra-secreta");
  }
  expect(onChanged).toHaveBeenCalledOnce();
  for (const log of logs) expect(log).not.toHaveBeenCalled();
});
