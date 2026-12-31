// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
import { TestChat } from "./TestChat";

let root: Root, sent: { path: string; body: any }[], refuse: string | null;
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async (simulated = true) => { await act(async () => root.render(h(TestChat, { channel: { id: "c1", name: "Front desk", simulated }, onClose: () => {} }))); await settle(); };
const dialog = () => document.querySelector("[data-studio-modal]")?.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name)!;
const field = (label: string) => [...document.querySelectorAll("label")].find((one) => one.textContent === label)?.parentElement!.querySelector("input") ?? null;
const set = async (element: HTMLInputElement | HTMLSelectElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
};
const send = async () => { await act(async () => button("Send").click()); await settle(); };

beforeEach(() => {
  setLocale("en"); sent = []; refuse = null;
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    sent.push({ path, body: JSON.parse(String(init!.body)) });
    return new Response(JSON.stringify(refuse ? { error: refuse } : { id: "m1", from: "person:me" }), { status: refuse ? 409 : 201, headers: { "content-type": "application/json" } });
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("a test conversation", () => {
  it("writes as oneself, and shows what was sent", async () => {
    await draw();
    expect(button("Send").disabled).toBe(true);
    await set(field("Message")!, "hello there");
    await send();
    expect(sent).toEqual([{ path: "/api/messengers/c1/simulate", body: { as: "me", text: "hello there" } }]);
    expect(dialog()).toContain("hello there");
    expect(field("Message")!.value).toBe("");
  });

  it("writes as a made-up contact, by their name", async () => {
    await draw();
    await set(document.querySelector("select")!, "contact");
    await set(field("Message")!, "hi");
    expect(button("Send").disabled).toBe(true);
    await set(field("Name of the contact")!, "Ana");
    await send();
    expect(sent[0]!.body).toEqual({ as: "contact", name: "Ana", text: "hi" });
  });

  it("keeps the words and says why when refused", async () => {
    refuse = "This channel is off.";
    await draw();
    await set(field("Message")!, "hi");
    await send();
    expect(dialog()).toContain("This channel is off.");
    expect(field("Message")!.value).toBe("hi");
  });

  it("is not there for a channel of a real service", async () => {
    await draw(false);
    expect(document.querySelector("[data-studio-modal]")).toBeNull();
  });
});
