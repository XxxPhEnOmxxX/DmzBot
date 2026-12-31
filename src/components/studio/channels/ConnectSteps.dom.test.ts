// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { MESSENGER_KIND, type MessengerKindView, type MessengerView } from "../../../../shared/messengers";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreSelector: (pick: (state: unknown) => unknown) => pick({ bots: [{ id: "led", name: "Ledger" }] }) }));
import { ConnectModal } from "./ConnectModal";
import { NewChannel } from "./NewChannel";

const OWN_WARNING = "Meta restricts general-purpose assistants in this mode.";
const channel = (more: Partial<MessengerView> = {}): MessengerView => ({
  id: "c1", kind: MESSENGER_KIND.whatsappOfficial, name: "Sales", place: { at: "company" }, own: false, on: false, state: "off", revision: 1, manages: true, settings: {}, gaps: {}, links: [], hidden: false, ...more,
});
let root: Root, available: boolean, calls: string[], copied: string[], state: "on" | "refused", view: Partial<MessengerView>;
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async (of = channel()) => { await act(async () => root.render(h(ConnectModal, { channel: of, onClose: () => {}, changed: () => {}, every: 5 }))); await settle(); };
const dialog = () => document.querySelector("[data-studio-modal]")!.textContent ?? "";
const buttons = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].filter((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (name: string, at = 0) => { expect(buttons(name)[at], name).toBeTruthy(); await act(async () => buttons(name)[at]!.click()); await settle(); };
const set = async (element: HTMLInputElement | HTMLSelectElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
};

beforeEach(() => {
  setLocale("en"); available = true; calls = []; copied = [];
  state = "refused"; view = { on: true, state: "refused", why: "credentials" };
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { copied.push(text); } } });
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    const reply = (body: object) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    calls.push(path);
    if (path === "/api/messengers/kinds") return reply({ kinds: [MESSENGER_KIND.whatsappOfficial, MESSENGER_KIND.telegram].map((kind) => ({ kind, fields: [{ name: "token", secret: true }], simulated: false, ...(available ? { available: true } : { available: false, why: "public-address" as const }) })) satisfies Partial<MessengerKindView>[] });
    if (path.endsWith("/call-address")) return reply({ url: "https://example.test/hooks/mg_c1", token: "check-this" });
    if (path === "/api/messengers/c1/pairing") return reply({ state, step: null });
    if (path === "/api/messengers/c1") return reply(channel(view));
    return reply({});
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

it("says what is needed first, then the address to paste, then asks for the credentials", async () => {
  await draw();
  expect(dialog()).toContain("Before you start");
  expect(dialog()).not.toContain(OWN_WARNING + " Link");
  expect(document.querySelector("input")).toBeNull();
  expect(calls).not.toContain("/api/messengers/c1/call-address");
  await press("Continue");
  expect(dialog()).toContain("https://example.test/hooks/mg_c1");
  expect(dialog()).toContain("check-this");
  expect(document.querySelector("input")).toBeNull();
  await press("Copy", 1);
  expect(copied).toEqual(["check-this"]);
  await press("Continue");
  expect(document.querySelector('input[type="password"]')).not.toBeNull();
});

it("asks who tries again on a channel left on for the credentials alone: the address was pasted the first time", async () => {
  await draw(channel({ on: true, state: "refused", why: "credentials" }));
  await press("Start over");
  expect(dialog()).not.toContain("Before you start");
  expect(calls).not.toContain("/api/messengers/c1/call-address");
  expect(document.querySelector('input[type="password"]')).not.toBeNull();
});

it("shows the address again, and not what comes before, for a channel off that still says why it was refused", async () => {
  await draw(channel({ why: "credentials" }));
  expect(dialog()).not.toContain("Before you start");
  expect(dialog()).toContain("https://example.test/hooks/mg_c1");
  expect(document.querySelector("input")).toBeNull();
});

it("ends with the name the service verified and the number, each only when there is one, and for that kind alone", async () => {
  state = "on";
  const ended = async (kind: string, more: Partial<MessengerView>) => {
    view = { kind, on: true, state: "on", ...more };
    await draw(channel({ kind, on: true, state: "on" }));
    const said = dialog();
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    return said;
  };
  const full = await ended(MESSENGER_KIND.whatsappOfficial, { address: "551155550100", accountName: "Acme Goods" });
  expect(full).toContain("Connected.");
  expect(full).toContain("Verified name: Acme Goods");
  expect(full).toContain("Number: +551155550100");
  const unnamed = await ended(MESSENGER_KIND.whatsappOfficial, { address: "551155550100" });
  expect(unnamed).toContain("Number: +551155550100");
  expect(unnamed).not.toContain("Verified name");
  const bare = await ended(MESSENGER_KIND.whatsappOfficial, {});
  expect(bare).not.toContain("Number:");
  const other = await ended(MESSENGER_KIND.telegram, { address: "front_desk_bot", accountName: "Acme Goods" });
  expect(other).toContain("@front_desk_bot");
  expect(other).not.toContain("Verified name");
  expect(other).not.toContain("Number:");
});

it("shows no verified name but the one the channel reads now, for the list may still hold one the server forgot", async () => {
  state = "on";
  view = { on: true, state: "on", address: "551155550100" };
  await draw(channel({ on: true, state: "on", accountName: "Old Name" }));
  expect(dialog()).toContain("Number: +551155550100");
  expect(dialog()).not.toContain("Old Name");
});

it("warns when the channel answers with each person's own bot", async () => {
  await draw(channel({ links: [{ id: "l1", to: { own: true }, permissions: [], preset: null, strangers: false, mandate: null, mandateBy: null, start: null, startedToday: 0, startsHeld: null, default: true, idleHours: null, serves: true, triggers: [] }] }));
  expect(dialog()).not.toContain(`${OWN_WARNING} Link`);
  await press("Continue");
  await press("Continue");
  expect(dialog()).toContain(`${OWN_WARNING} Link bots of the organization`);
});

it("warns at once when a new channel is to answer with each person's own bot, and says why a kind cannot be added", async () => {
  await act(async () => root.render(h(NewChannel, { place: { at: "company" }, hold: () => () => {}, changed: () => {}, onClose: () => {} })));
  await settle();
  expect(dialog()).not.toContain(OWN_WARNING);
  await set(document.querySelector<HTMLSelectElement>('select[aria-label="Answers when no other does"]')!, "own:");
  expect(dialog()).toContain(OWN_WARNING);
  await act(async () => root.unmount());
  available = false;
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(h(NewChannel, { place: { at: "company" }, hold: () => () => {}, changed: () => {}, onClose: () => {} })));
  await settle();
  await set(document.querySelector("input")!, "Front");
  await set(document.querySelector<HTMLSelectElement>('select[aria-label="Answers when no other does"]')!, "led");
  expect(dialog()).toContain("needs a public HTTPS address");
  expect(buttons("Create channel")[0]!.disabled).toBe(true);
});
