// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { MESSENGER_KIND, type MessengerKindView, type MessengerPairing, type MessengerView } from "../../../../shared/messengers";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
import { ConnectModal } from "./ConnectModal";

const SECRET = "777:AAsecretvalue";
const channel = (more: Partial<MessengerView> = {}): MessengerView => ({
  id: "c1", kind: "invented", name: "Front desk", place: { at: "company" }, own: false, on: false, state: "off", revision: 7, manages: true, settings: {}, gaps: {}, links: [], hidden: false, ...more,
});

let root: Root, fields: MessengerKindView["fields"][number][], pairing: MessengerPairing, later_: Partial<MessengerView>;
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
  pairing = { state: "on", step: null }; later_ = {}; sent = []; refuse = null; unread = false; changed = vi.fn<() => void>(); logged = [];
  for (const level of ["log", "warn", "error", "info", "debug"] as const) vi.spyOn(console, level).mockImplementation((...args) => { logged.push(args); });
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (path === "/api/messengers/kinds") return reply({ kinds: ["invented", MESSENGER_KIND.whatsappQr, MESSENGER_KIND.telegram, "pretend"].map((kind): MessengerKindView => ({ kind, fields, simulated: kind === "pretend", ...(kind === MESSENGER_KIND.whatsappQr ? { risky: true as const } : {}) })) });
    if (path.endsWith("/pairing")) return unread ? reply({ error: "no" }, 500) : reply(pairing);
    if (!init?.method) return reply(channel({ on: true, state: "on", ...later_ }));
    sent.push({ path, body: JSON.parse(String(init.body)) });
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
    pairing = { state: "refused", step: null };
    await draw(channel({ on: true, state: "refused", why: "credentials", settings: { favouriteColour: "teal" } }));
    await press("Start over");
    expect(input("favouriteColour").value).toBe("teal");
    expect(button("Connect")!.disabled).toBe(false);
  });

  it("does not say that a secret the connection forgets stays, and shows the field's own text", async () => {
    fields = [{ name: "phone", secret: true, optional: true, forgotten: true }, { name: "pin", secret: true, optional: true }];
    pairing = { state: "refused", step: null };
    await draw(channel({ kind: MESSENGER_KIND.whatsappQr, on: true, state: "refused", why: "signed-out" }));
    await press("Start over");
    const helpOf = (label: string) => document.getElementById(input(label).getAttribute("aria-describedby")!)!.textContent;
    expect(helpOf("Phone number")).toBe("Only to pair by code, without a camera. Left blank, the QR code is shown.");
    expect(helpOf("PIN")).toBe("Leave it empty to keep the one in use.");
  });

  it("shows the QR to read, says when it changed, and offers the fields again", async () => {
    fields = [{ name: "phone", secret: true, optional: true }];
    pairing = { state: "pairing", step: { show: "qr", value: "first-made-up", until: Date.now() + 60_000 } };
    await draw();
    await press("Connect");
    expect(document.querySelector("[role=img] svg")).toBeTruthy();
    expect(dialog()).not.toContain("first-made-up");
    expect(dialog()).not.toContain("The code changed");
    pairing = { state: "pairing", step: { show: "qr", value: "second-made-up", until: Date.now() + 60_000 } };
    await later();
    expect(dialog()).toContain("The code changed");
    await press("I can't use the camera");
    expect(input("Phone number")).toBeTruthy();
  });

  it("says where to read the code in the application of the number", async () => {
    pairing = { state: "pairing", step: { show: "qr", value: "made-up", until: Date.now() + 60_000 } };
    fields = [];
    await draw(channel({ kind: MESSENGER_KIND.whatsappQr }));
    await act(async () => document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await press("Connect");
    expect(dialog()).toContain("open WhatsApp, Linked devices");
    expect(dialog()).toMatch(/\d(?: [AP]M)?\. Whoever reads this code/);
  });

  it("shows the pairing code to type, and then the end of it", async () => {
    pairing = { state: "pairing", step: { show: "code", value: "K7QF-2MXA", until: Date.now() + 60_000 } };
    await draw(channel({ on: true, state: "pairing" }));
    expect(dialog()).toContain("K7QF-2MXA");
    pairing = { state: "on", step: null };
    await later();
    expect(dialog()).not.toContain("K7QF-2MXA");
    expect(dialog()).toContain("Connected.");
    expect(changed).toHaveBeenCalled();
  });

  it("offers to start over when nobody paired in time", async () => {
    pairing = { state: "refused", step: null };
    await draw(channel({ on: true, state: "refused", why: "unpaired" }));
    expect(dialog()).toContain("Nobody paired in time");
    pairing = { state: "connecting", step: null };
    await press("Start over");
    expect(sent).toEqual([{ path: "/api/messengers/c1/connect", body: { revision: 7, fields: {} } }]);
    expect(dialog()).toContain("Opening the connection");
  });

  it("offers nothing that would get a banned account refused again", async () => {
    pairing = { state: "refused", step: null };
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

const LIMITS: MessengerKindView["fields"][number][] = [
  { name: "waitSeconds", secret: false, optional: true, limit: { usual: 30, least: 0, looser: "under" } },
  { name: "perHour", secret: false, optional: true, limit: { usual: 4, least: 1, looser: "over" } },
];
const whatsapp = (more: Partial<MessengerView> = {}) => channel({ kind: MESSENGER_KIND.whatsappQr, ...more });
const limitsButton = () => button("Sending limits")!;

describe("a kind its service forbids", () => {
  beforeEach(() => { fields = [{ name: "phone", secret: true, optional: true }, ...LIMITS]; });

  it("says the risk and connects only once it is accepted, telling the server so", async () => {
    await draw(whatsapp());
    expect(dialog()).toContain("This connection is not official.");
    expect(button("Connect")!.disabled).toBe(true);
    await act(async () => document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await press("Connect");
    expect(sent).toEqual([{ path: "/api/messengers/c1/connect", body: { revision: 7, fields: {}, accept: true } }]);
  });

  it("asks again for a new pairing instead of starting it over by itself", async () => {
    pairing = { state: "refused", step: null };
    await draw(whatsapp({ on: true, state: "refused", why: "unpaired" }));
    expect(dialog()).toContain("Nobody read the code in time.");
    expect(dialog()).toContain("passkey");
    await press("Start over");
    expect(sent).toEqual([]);
    expect(document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
  });

  it("asks for the acceptance again for every pairing: after the fields come back, and after a refusal", async () => {
    const box = () => document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const accept = () => act(async () => box().click());
    refuse = { status: 400, body: { error: "No." } };
    await draw(whatsapp());
    await accept();
    await press("Connect");
    expect([box().checked, button("Connect")!.disabled]).toEqual([false, true]);
    refuse = null;
    pairing = { state: "pairing", step: { show: "qr", value: "made-up", until: Date.now() + 60_000 } };
    await accept();
    await press("Connect");
    await press("I can't use the camera");
    expect([box().checked, button("Connect")!.disabled]).toEqual([false, true]);
  });

  it("keeps the limits closed until one differs from its default", async () => {
    await draw(whatsapp());
    expect(limitsButton().getAttribute("aria-expanded")).toBe("false");
    expect(input("Wait between messages (seconds)").closest("[hidden]")).toBeTruthy();
    await press("Sending limits");
    expect(input("Wait between messages (seconds)").closest("[hidden]")).toBeNull();
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await draw(whatsapp({ settings: { waitSeconds: "60" } }));
    expect(limitsButton().getAttribute("aria-expanded")).toBe("true");
    expect(dialog()).not.toContain("more likely to block");
  });

  it("warns under each limit that was loosened, and will not send what is not a number", async () => {
    await draw(whatsapp({ settings: { waitSeconds: "5", perHour: "30" } }));
    const warned = [...document.querySelectorAll('[role="status"]')].filter((one) => one.textContent!.includes("more likely to block"));
    expect(warned).toHaveLength(2);
    expect(button("Connect anyway")).toBeTruthy();
    await type("Messages per hour", "0");
    expect(dialog()).toContain("Enter a whole number, 1 or more.");
    expect(button("Connect anyway")!.disabled).toBe(true);
  });
});

describe("the words of a kind", () => {
  it("tells how, what to note and why it was refused, by the kind's own keys", async () => {
    await draw(channel({ kind: MESSENGER_KIND.telegram }));
    expect(dialog()).toContain("open @BotFather");
    expect(dialog()).toContain("Make a bot only for DmzBot.");
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    pairing = { state: "refused", step: null };
    await draw(channel({ kind: MESSENGER_KIND.telegram, on: true, state: "refused", why: "credentials" }));
    expect(dialog()).toContain("Telegram did not accept this token.");
  });

  it("names who is connected, as the channel says once it is on", async () => {
    later_ = { address: "front_desk_bot" };
    await draw(channel({ kind: MESSENGER_KIND.telegram, on: true, state: "connecting" }));
    expect(dialog()).toContain("Connected as @front_desk_bot.");
  });

  it("says to check the disk where people outside are talked to, not in the test channel", async () => {
    await draw();
    expect(dialog()).toContain("check that it is encrypted");
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await draw(channel({ kind: "pretend" }));
    expect(dialog()).not.toContain("check that it is encrypted");
  });
});
