// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { MessengerTemplateView, MessengerView } from "../../../../shared/messengers";
import { loadLocale, setLocale } from "@/lib/i18n";
import { ChannelTemplates } from "./ChannelTemplates";

const STOP = "To stop receiving messages, reply STOP.";
const one = (name: string, more: Partial<MessengerTemplateView> = {}): MessengerTemplateView => ({
  name, language: "en", category: "UTILITY", text: `Text of ${name}. ${STOP}`, fields: [], state: "APPROVED", usable: true, mark: `mark-${name}`, on: false, reminder: false, changed: false, saysStop: true, ...more,
});
const LIST = () => [
  one("order_note", { on: true, reminder: true }),
  one("visit_day", { fields: ["day"], saysStop: false, text: "Your visit is on {{day}}." }),
  one("offers", { category: "MARKETING", usable: "state", state: "PAUSED" }),
  one("odd_state", { usable: "state", state: "SOMETHING_NEW" }),
  one("with_button", { usable: "unsupported" }),
  one("came_back", { changed: true }),
  one("odd_language", { language: "qq_ZZ" }),
];

let root: Root, host: HTMLDivElement, manages: boolean, templates: MessengerTemplateView[], failing: boolean, calls: { path: string; body?: any }[];
const channel = (): MessengerView => ({ id: "c1", kind: "any", name: "Sales", place: { at: "company" }, own: false, on: true, state: "on", revision: 4, manages, gaps: {}, links: [], hidden: false });
const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async () => { await act(async () => root.render(h(ChannelTemplates, { channel: channel(), hold: () => () => {}, changed: () => {} }))); await settle(); };
const text = () => host.textContent ?? "";
const row = (name: string) => host.querySelector<HTMLElement>(`[data-template="${name}"]`)!;
const toggle = (name: string) => host.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="Use the template ${name}"]`);
const press = async (element: HTMLElement) => { await act(async () => element.click()); await settle(); };
const button = (name: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((found) => found.textContent === name)!;
const operations = () => calls.filter(({ path }) => path === "/api/studio/apply").map(({ body }) => body);

beforeEach(() => {
  setLocale("en");
  manages = true; templates = LIST(); failing = false; calls = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, ...(body ? { body } : {}) });
    if (path === "/api/messengers/c1/templates") return failing ? reply({ error: "no" }, 502) : reply(manages ? { revision: 4, templates } : { count: 2 });
    // What turns something on is asked a yes for.
    if (path === "/api/studio/apply" && body.mark === undefined) return reply({ error: "see it", preview: { mark: "seen", lines: ["Turns it on"], confirm: true, shown: [], gains: [], losses: [], hidden: false, undoable: true } }, 409);
    return reply({ change: "x1", lines: [] });
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("tells who only sees the channel how many there are, and nothing of them", async () => {
  manages = false;
  await draw();
  expect(text()).toContain("2 templates");
  expect(host.querySelector('[role="switch"]')).toBeNull();
  expect(text()).not.toContain("order_note");
});

it("offers a switch only for what may be turned on, and says why not, never in the service's own words", async () => {
  await draw();
  expect(text()).toContain("Templates: 7");
  expect(toggle("order_note")!.getAttribute("aria-checked")).toBe("true");
  expect(row("order_note").textContent).toContain("Used for: saying that something waits");
  expect(row("order_note").textContent).toContain("Utility · English");
  expect(row("odd_language").textContent).toContain("qq_ZZ");
  expect([toggle("offers"), toggle("odd_state"), toggle("with_button")]).toEqual([null, null, null]);
  expect(row("offers").textContent).toContain("Unavailable on the service: paused");
  expect(row("odd_state").textContent).toContain("Unavailable on the service.");
  expect(row("with_button").textContent).toContain("Not supported yet");
  expect(row("came_back").textContent).toContain("Read it and turn it on again");
  expect(row("visit_day").textContent).toContain("does not say how to stop");
  expect(text()).not.toMatch(/PAUSED|SOMETHING_NEW|UTILITY|MARKETING/);
});

it("opens the text under the row with the yes below it, and turns it on with what was seen, once", async () => {
  await draw();
  await press(toggle("visit_day")!);
  expect(row("visit_day").textContent).toContain("Your visit is on {{day}}.");
  expect(row("visit_day").querySelector("[data-studio-inline-preview]")).not.toBeNull();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await press(button("Apply"));
  expect(operations().at(-1)).toEqual({ mark: "seen", operations: [{ op: "set_channel_templates", channel: "c1", revision: 4, templates: [
    { name: "order_note", language: "en", mark: "mark-order_note", category: "UTILITY", reminder: true },
    { name: "visit_day", language: "en", mark: "mark-visit_day", category: "UTILITY", reminder: false },
  ] }] });
});

it("turns one off, and names one with no field as what says that something waits", async () => {
  templates = [one("order_note", { on: true }), one("hello", { on: true, reminder: true })];
  await draw();
  await press(button("order_note"));
  await press(button("Say that something waits with this one"));
  expect(operations().at(-1)!.operations[0].templates.map(({ name, reminder }: { name: string; reminder: boolean }) => [name, reminder])).toEqual([["order_note", true], ["hello", false]]);
  await press(toggle("hello")!);
  expect(operations().at(-1)!.operations[0].templates.map(({ name }: { name: string }) => name)).toEqual(["order_note"]);
});

it("says when there is none, when it did not load, and tries again", async () => {
  templates = [];
  await draw();
  expect(text()).toContain("No approved template");
  failing = true;
  await act(async () => root.render(null));
  await draw();
  expect(text()).not.toContain("No approved template");
  failing = false; templates = LIST();
  await press(button("Try again"));
  expect(text()).toContain("order_note");
});

it("has its words in Portuguese", async () => {
  await loadLocale("pt-br");
  setLocale("pt-br");
  await draw();
  expect(text()).toContain("Modelos: 7");
  expect(row("offers").textContent).toContain("Indisponível no serviço: pausado");
  expect(row("order_note").textContent).toContain("Usado para: aviso de pendência");
  expect(row("order_note").textContent).toContain("Inglês");
  setLocale("en");
});
