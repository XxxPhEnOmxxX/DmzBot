// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreSelector: (pick: (state: unknown) => unknown) => pick({ bots: [{ id: "led", name: "Ledger" }, { id: "mine", name: "DmzBot", defaultBot: { person: "p1" } }] }) }));
import { NewChannel } from "./NewChannel";
import { MESSENGER_KIND, type MessengerKindView, type Place } from "../../../../shared/messengers";

let root: Root, operations: any[], channels: any[], refused: string | null, changed: ReturnType<typeof vi.fn<() => void>>;
const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async (place: Place = { at: "unit", id: "buy" }) => { await act(async () => root.render(h(NewChannel, { place, hold: () => () => {}, changed, onClose: () => {} }))); await settle(); };
const dialog = () => document.querySelector("[data-studio-modal]")!.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name)!;
const set = async (element: HTMLInputElement | HTMLSelectElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
};
const answers = () => document.querySelector<HTMLSelectElement>('select[aria-label="Answers when no other does"]');
const create = async () => { await act(async () => button("Create channel").click()); await settle(); };

beforeEach(() => {
  setLocale("en"); operations = []; channels = []; refused = null; changed = vi.fn<() => void>();
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (path === "/api/messengers/kinds") return reply({ kinds: [{ kind: MESSENGER_KIND.telegram, fields: [{ name: "token", secret: true }], simulated: false }, { kind: "invented", fields: [], simulated: true }, { kind: MESSENGER_KIND.whatsappQr, fields: [], simulated: false }] satisfies MessengerKindView[] });
    if (path === "/api/messengers") return reply({ channels, policy: "allow" });
    const operation = JSON.parse(String(init!.body)).operations[0];
    operations.push(operation);
    if (refused) return reply({ error: refused }, 409);
    channels = [{ id: "n1", kind: operation.kind, name: operation.name, place: operation.place, own: false, on: false, state: "off", revision: 1, manages: true, settings: {}, gaps: {}, links: [], hidden: false }];
    return reply({ change: "x", undoable: true });
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("a new channel", () => {
  it("asks for the kind and the name, creates it where told, and goes on to connect it", async () => {
    await draw();
    expect(button("Create channel").disabled).toBe(true);
    await set(document.querySelector("input")!, "Purchasing");
    // A group's channel needs who answers when no other does: the server refuses it without.
    expect(button("Create channel").disabled).toBe(true);
    await set(answers()!, "led");
    await create();
    expect(operations).toEqual([{ op: "add_channel", kind: "telegram", name: "Purchasing", place: { at: "unit", id: "buy" }, bot: { bot: "led" } }]);
    expect(changed).toHaveBeenCalled();
    expect(dialog()).toContain("Connect Purchasing");
    expect(dialog()).toContain("Bot token");
  });

  it("calls each service by its own name", async () => {
    await draw();
    expect([...document.querySelector("select")!.querySelectorAll("option")].map((one) => one.textContent)).toEqual(["Telegram", "WhatsApp", "Test channel"]);
  });

  it("offers each person's own bot and the bots that are nobody's own to answer", async () => {
    await draw({ at: "company" });
    expect([...answers()!.options].map((one) => one.textContent)).toEqual(["Bot to link", "Each person's own bot", "Ledger"]);
    // Seen, so that a chosen name still says what it is for.
    expect(answers()!.closest("label")!.firstChild!.textContent).toBe("Answers when no other does");
    await set(document.querySelector("input")!, "Front");
    await set(answers()!, "own:");
    await create();
    expect(operations).toMatchObject([{ place: { at: "company" }, bot: { own: true } }]);
  });

  it("asks nobody to answer for a channel of one's own bot, which is it", async () => {
    await draw({ at: "bot", id: "mine" });
    expect(answers()).toBeNull();
    await set(document.querySelector("input")!, "Mine");
    await create();
    expect(operations).toEqual([{ op: "add_channel", kind: "telegram", name: "Mine", place: { at: "bot", id: "mine" } }]);
  });

  it("says why it was not made, keeping what was typed", async () => {
    refused = "There is a channel of that name.";
    await draw();
    await set(document.querySelector("input")!, "Purchasing");
    await set(answers()!, "led");
    await create();
    expect(dialog()).toContain("There is a channel of that name.");
    expect(document.querySelector("input")!.value).toBe("Purchasing");
  });
});
