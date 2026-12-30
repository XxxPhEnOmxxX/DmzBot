// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { MessengerView } from "../../../../shared/messengers";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
import { ConnectModal } from "./ConnectModal";

const SECRET = "777:AAsecretvalue";
const channel = (more: Partial<MessengerView> = {}): MessengerView => ({
  id: "c1", kind: "invented", name: "Front desk", place: { at: "company" }, own: false, on: false, state: "off", revision: 7, manages: true, settings: {}, gaps: {}, links: [], hidden: false, ...more,
});

let root: Root, fields: { name: string; secret: boolean; optional?: true }[], pairing: { state: { is: string; why?: string }; step: null | { show: "qr" | "code"; value: string; until: number } };
let sent: { path: string; body: any }[], refuse: { status: number; body: object } | null, unread: boolean, changed: ReturnType<typeof vi.fn<() => void>>, logged: unknown[];
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async (of = channel()) => { await act(async () => root.render(h(ConnectModal, { channel: of, onClose: () => {}, changed, every: 5 }))); await settle(); };
const dialog = () => document.querySelector("[data-studio-modal]")!.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (name: string) => { expect(button(name), name).toBeTruthy(); await act(async () => button(name)!.click()); await settle(); };
const input = (label: string) => [...document.querySelectorAll("label")].find((one) => one.textContent === label)!.parentElement!.querySelector("input")!;
const type = async (label: string, value: string) => {
  const element = input(label);
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const later = async () => { await act(async () => new Promise((go) => setTimeout(go, 20))); await settle(); };
const inDom = (value: string) => document.body.innerHTML.includes(value) || [...document.querySelectorAll("input")].some((one) => one.value.includes(value));

beforeEach(() => {
  setLocale("en");
  fields = [{ name: "token", secret: true }, { name: "favouriteColour", secret: false }, { name: "pin", secret: true, optional: true }];
  pairing = { state: { is: "on" }, step: null }; sent = []; refuse = null; unread = false; changed = vi.fn<() => void>(); logged = [];
  for (const level of ["log", "warn", "error", "info", "debug"] as const) vi.spyOn(console, level).mockImplementation((...args) => { logged.push(args); });
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (path === "/api/messengers/kinds") return reply({ kinds: ["invented", "whatsapp-qr"].map((kind) => ({ kind, fields, simulated: false })) });
    if (path.endsWith("/pairing")) return unread ? reply({ error: "no" }, 500) : reply(pairing);
    sent.push({ path, body: JSON.parse(String(init!.body)) });
    return refuse ? reply(refuse.body, refuse.status) : reply(channel({ on: true, state: "connecting", revision: 8 }));
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const fill = async () => { await type("Token", SECRET); await type("favouriteColour", "teal"); };

describe("the connection of a channel", () => {
  it("draws whatever fields the kind declares, without knowing any kind", async () => {
    await draw();
    expect(input("Token").type).toBe("password");
    expect(input("favouriteColour").type).toBe("text");
    expect(input("PIN").type).toBe("password");
    await fill();
    await press("Connect");
    expect(sent).toEqual([{ path: "/api/messengers/c1/connect", body: { revision: 7, fields: { token: SECRET, favouriteColour: "teal" } } }]);
    expect(dialog()).toContain("Connected.");
    expect(changed).toHaveBeenCalled();
  });

  it("holds no secret once it was sent: not on the screen, not in the page, not in storage, not in a log", async () => {
    await draw();
    await fill();
    await press("Connect");
    expect(inDom(SECRET)).toBe(false);
    for (const storage of [localStorage, sessionStorage]) expect(JSON.stringify(storage)).not.toContain(SECRET);
    expect(JSON.stringify(logged)).not.toContain(SECRET);
  });

  it("empties a refused secret too, keeping the rest and saying why", async () => {
    refuse = { status: 400, body: { error: "The service refused the credential." } };
    await draw();
    await fill();
    await press("Connect");
    expect(dialog()).toContain("The service refused the credential.");
    expect(inDom(SECRET)).toBe(false);
    expect(input("favouriteColour").value).toBe("teal");
  });

  it("asks for what is required, and lets a secret already kept stay empty", async () => {
    await draw();
    expect(button("Connect")!.disabled).toBe(true);
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    pairing = { state: { is: "refused", why: "credentials" }, step: null };
    await draw(channel({ on: true, state: "refused", why: "credentials", settings: { favouriteColour: "teal" } }));
    await press("Start over");
    expect(input("favouriteColour").value).toBe("teal");
    expect(button("Connect")!.disabled).toBe(false);
  });

  it("shows the QR to read, says when it changed, and offers the fields again", async () => {
    fields = [{ name: "phone", secret: true, optional: true }];
    pairing = { state: { is: "pairing" }, step: { show: "qr", value: "first-made-up", until: Date.now() + 60_000 } };
    await draw();
    await press("Connect");
    expect(document.querySelector("[role=img] svg")).toBeTruthy();
    expect(dialog()).not.toContain("first-made-up");
    expect(dialog()).not.toContain("The code changed");
    pairing = { state: { is: "pairing" }, step: { show: "qr", value: "second-made-up", until: Date.now() + 60_000 } };
    await later();
    expect(dialog()).toContain("The code changed");
    await press("I can't use the camera");
    expect(input("Phone number")).toBeTruthy();
  });

  it("says where to read the code in the application of the number", async () => {
    pairing = { state: { is: "pairing" }, step: { show: "qr", value: "made-up", until: Date.now() + 60_000 } };
    fields = [];
    await draw(channel({ kind: "whatsapp-qr" }));
    await press("Connect");
    expect(dialog()).toContain("open WhatsApp, Linked devices");
  });

  it("shows the pairing code to type, and then the end of it", async () => {
    pairing = { state: { is: "pairing" }, step: { show: "code", value: "K7QF-2MXA", until: Date.now() + 60_000 } };
    await draw(channel({ on: true, state: "pairing" }));
    expect(dialog()).toContain("K7QF-2MXA");
    pairing = { state: { is: "on" }, step: null };
    await later();
    expect(dialog()).not.toContain("K7QF-2MXA");
    expect(dialog()).toContain("Connected.");
    expect(changed).toHaveBeenCalled();
  });

  it("offers to start over when nobody paired in time", async () => {
    pairing = { state: { is: "refused", why: "unpaired" }, step: null };
    await draw(channel({ on: true, state: "refused", why: "unpaired" }));
    expect(dialog()).toContain("Nobody paired in time");
    pairing = { state: { is: "connecting" }, step: null };
    await press("Start over");
    expect(sent).toEqual([{ path: "/api/messengers/c1/connect", body: { revision: 7, fields: {} } }]);
    expect(dialog()).toContain("Opening the connection");
  });

  it("offers nothing that would get a banned account refused again", async () => {
    pairing = { state: { is: "refused", why: "banned" }, step: null };
    await draw(channel({ on: true, state: "refused", why: "banned" }));
    expect(button("Start over")).toBeUndefined();
  });

  it("says when the pairing could not be read, and reads it again", async () => {
    unread = true;
    await draw(channel({ on: true, state: "pairing" }));
    expect(dialog()).toContain("could not be read");
    unread = false;
    await press("Try again");
    expect(dialog()).toContain("Connected.");
  });

  it("asks nothing of who does not manage the channel", async () => {
    await draw(channel({ manages: false }));
    expect(document.querySelectorAll("input")).toHaveLength(0);
    expect(dialog()).toContain("Only who manages this channel");
  });
});
