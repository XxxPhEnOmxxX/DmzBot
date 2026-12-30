// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
import { NewChannel } from "./NewChannel";
import { MESSENGER_KIND, type MessengerKindView } from "../../../../shared/messengers";

let root: Root, operations: any[], channels: any[], refused: string | null, changed: ReturnType<typeof vi.fn<() => void>>;
const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async () => { await act(async () => root.render(h(NewChannel, { place: { at: "unit", id: "buy" }, hold: () => () => {}, changed, onClose: () => {} }))); await settle(); };
const dialog = () => document.querySelector("[data-studio-modal]")!.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name)!;
const set = async (element: HTMLInputElement | HTMLSelectElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
};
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
    await create();
    expect(operations).toEqual([{ op: "add_channel", kind: "telegram", name: "Purchasing", place: { at: "unit", id: "buy" } }]);
    expect(changed).toHaveBeenCalled();
    expect(dialog()).toContain("Connect Purchasing");
    expect(dialog()).toContain("Token");
  });

  it("calls each service by its own name", async () => {
    await draw();
    expect([...document.querySelectorAll("option")].map((one) => one.textContent)).toEqual(["Telegram", "invented", "WhatsApp"]);
  });

  it("says why it was not made, keeping what was typed", async () => {
    refused = "There is a channel of that name.";
    await draw();
    await set(document.querySelector("input")!, "Purchasing");
    await create();
    expect(dialog()).toContain("There is a channel of that name.");
    expect(document.querySelector("input")!.value).toBe("Purchasing");
  });
});
