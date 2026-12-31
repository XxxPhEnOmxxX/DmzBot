// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
import { LinkMine } from "./LinkMine";
import type { MyMessengers } from "../../../../shared/messengers";

const code = (id: string, more: Partial<MyMessengers["codes"][number]> = {}): MyMessengers["codes"][number] => ({ id, channel: "tg", kind: "telegram", name: "Front desk", at: 1, until: Date.now() + 600_000, how: "code", from: null, ...more });
const channel = (id: string, name: string, more: Partial<MyMessengers["channels"][number]> = {}): MyMessengers["channels"][number] => ({ id, name, kind: "telegram", linked: false, ...more });

let root: Root, mine: MyMessengers, answers: { status: number; body: object }[], sent: { method: string; path: string; body: any }[], reads: number, broken: boolean;
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async (props: Partial<Parameters<typeof LinkMine>[0]> = {}) => { await act(async () => root.render(h(LinkMine, props))); await settle(); };
const text = () => document.body.textContent ?? "";
const buttons = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].filter((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (name: string) => { await act(async () => buttons(name)[0]!.click()); await settle(); };
const type = async (label: string, value: string) => {
  const found = [...document.querySelectorAll("label")].find((one) => one.textContent?.startsWith(label))!;
  const field = (document.getElementById(found.htmlFor) ?? found.querySelector("input")) as HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value); field.dispatchEvent(new Event("input", { bubbles: true })); });
};
const writes = () => sent.filter((one) => one.method !== "GET" && one.path !== "/api/identity/reauth");

beforeEach(() => {
  setLocale("en");
  mine = { linked: [], codes: [], channels: [channel("tg", "Front desk")] };
  answers = []; sent = []; reads = 0; broken = false;
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const method = init?.method ?? "GET";
    if (method === "GET") {
      reads += 1;
      return broken ? reply({ error: "no" }, 500) : reply(mine);
    }
    sent.push({ method, path, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) });
    if (path === "/api/identity/reauth") return reply({ status: "done" });
    const { status, body } = answers.shift() ?? { status: 200, body: { ok: true } };
    return reply(body, status);
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("what waits for the person's yes", () => {
  it("says who sent it before the yes, and confirms only by that button", async () => {
    mine.codes = [code("c1", { from: { name: "Ana P.", phoneEnd: "4321" } })];
    await draw();
    expect(text()).toContain("Ana P.");
    expect(text()).toContain("4321");
    expect(writes()).toEqual([]);
    await press("Confirm");
    expect(writes()).toEqual([{ method: "POST", path: "/api/me/messengers/codes/c1/confirm", body: {} }]);
  });

  it("asks the password again when the server does, then confirms once", async () => {
    mine.codes = [code("c1", { from: { name: "Ana", phoneEnd: null } })];
    answers = [{ status: 401, body: { code: "reauth_required", error: "confirm" } }, { status: 200, body: { id: "p1" } }];
    await draw();
    await press("Confirm");
    await type("Password", "pw");
    await act(async () => document.querySelector<HTMLFormElement>("#identity-reauth")!.requestSubmit());
    await settle();
    expect(writes().map((one) => one.path)).toEqual(["/api/me/messengers/codes/c1/confirm", "/api/me/messengers/codes/c1/confirm"]);
  });

  it("asks for the code of the e-mail when the address was never proven, and sends it with the yes", async () => {
    mine.codes = [code("c1", { from: { name: "Ana", phoneEnd: null } })];
    answers = [{ status: 409, body: { errorKey: "serverError.messengers.emailFirst", error: "x", needs: "email", until: Date.now() + 60_000 } }, { status: 200, body: { id: "p1" } }];
    await draw();
    await press("Confirm");
    await type("Code from the e-mail", "123456");
    await press("Confirm");
    expect(writes().map((one) => one.body)).toEqual([{}, { emailCode: "123456" }]);
  });

  it("refuses without any password", async () => {
    mine.codes = [code("c1", { from: { name: "Ana", phoneEnd: null } })];
    await draw();
    await press("Refuse");
    expect(sent).toEqual([{ method: "DELETE", path: "/api/me/messengers/codes/c1", body: undefined }]);
  });

  it("has nothing to confirm while nobody has sent the code, only the way to give it up", async () => {
    mine.codes = [code("c1")];
    await draw();
    expect(buttons("Confirm")).toEqual([]);
    expect(buttons("Give up")).toHaveLength(1);
  });

  it("says who invited", async () => {
    mine.codes = [code("c1", { how: "invite", by: "Rui", from: { name: "Ana", phoneEnd: null } })];
    await draw();
    expect(text()).toContain("Rui");
  });

  it("reads again after a code that no longer serves, and says why", async () => {
    mine.codes = [code("c1", { from: { name: "Ana", phoneEnd: null } })];
    answers = [{ status: 400, body: { errorKey: "serverError.messengers.code", error: "gone" } }];
    await draw();
    const before = reads;
    mine = { ...mine, codes: [] };
    await press("Confirm");
    expect(reads).toBeGreaterThan(before);
    expect(buttons("Confirm")).toEqual([]);
    expect(document.querySelector("[role=alert]")!.textContent).toBeTruthy();
  });

  it("drops one whose time ran out, reading again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mine.codes = [code("c1", { until: Date.now() + 5_000, from: { name: "Ana", phoneEnd: null } })];
    await draw();
    mine = { ...mine, codes: [] };
    await act(async () => { await vi.advanceTimersByTimeAsync(6_000); });
    await settle();
    expect(buttons("Confirm")).toEqual([]);
  });

  it("reads again when the window is focused", async () => {
    await draw();
    mine = { ...mine, codes: [code("c1", { from: { name: "Ana", phoneEnd: null } })] };
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await settle();
    expect(buttons("Confirm")).toHaveLength(1);
  });
});

describe("asking for a code", () => {
  it("shows the code, the link and until when it serves", async () => {
    answers = [{ status: 201, body: { id: "c9", code: "482913", link: "https://t.example/x?start=482913", until: Date.now() + 600_000 } }];
    await draw();
    mine = { ...mine, codes: [code("c9")] };
    await press("Link my account");
    expect(writes()).toEqual([{ method: "POST", path: "/api/me/messengers/codes", body: { channel: "tg" } }]);
    expect(text()).toContain("482913");
    expect(text()).toContain("https://t.example/x?start=482913");
  });

  it("takes the code off the screen once somebody sent it, which is then to be confirmed", async () => {
    answers = [{ status: 201, body: { id: "c9", code: "482913", link: null, until: Date.now() + 600_000 } }];
    await draw();
    mine = { ...mine, codes: [code("c9")] };
    await press("Link my account");
    expect(text()).toContain("482913");
    mine = { ...mine, codes: [code("c9", { from: { name: "Ana", phoneEnd: null } })] };
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await settle();
    expect(text()).not.toContain("482913");
    expect(buttons("Confirm")).toHaveLength(1);
  });

  it("is not offered for a channel already linked, unless it has to be confirmed again", async () => {
    mine.channels = [channel("tg", "Front desk", { linked: true }), channel("wa", "Shop", { linked: true, again: true })];
    await draw();
    expect(buttons("Link my account")).toHaveLength(1);
  });

  it("is of one channel only when opened from it", async () => {
    mine = { linked: [], channels: [channel("tg", "Front desk"), channel("wa", "Shop")], codes: [code("c1", { channel: "wa", name: "Shop", from: { name: "Ana", phoneEnd: null } })] };
    await draw({ channel: "tg" });
    expect(buttons("Link my account")).toHaveLength(1);
    expect(buttons("Confirm")).toEqual([]);
    expect(text()).not.toContain("Shop");
  });

  it("says when there is nothing to link", async () => {
    mine.channels = [];
    await draw();
    expect(text()).toContain("There is no channel to link your account to.");
  });

  it("offers to try again when it could not be read", async () => {
    broken = true;
    await draw();
    broken = false;
    await press("Try again");
    expect(buttons("Link my account")).toHaveLength(1);
  });
});

describe("what the person finds first", () => {
  it("puts the channel that was asked for at the top, with Link now", async () => {
    mine.channels = [channel("a", "Alpha"), channel("z", "Zulu", { asked: true })];
    await draw();
    expect(text().indexOf("Zulu")).toBeLessThan(text().indexOf("Alpha"));
    expect(buttons("Link now")).toHaveLength(1);
    expect(buttons("Link my account")).toHaveLength(1);
    await press("Link now");
    expect(writes()).toEqual([{ method: "POST", path: "/api/me/messengers/codes", body: { channel: "z" } }]);
  });

  it("warns, on what waits for the yes, that messages pass through the messenger's company", async () => {
    mine.codes = [code("c1", { from: { name: "Ana", phoneEnd: null } })];
    await draw();
    expect(document.querySelector("[data-waiting]")!.textContent).toContain("company that runs the messenger");
  });
});

it("offers only what is not linked, or is to be confirmed again, where the accounts are listed below", async () => {
  mine.channels = [channel("tg", "Front desk", { linked: true }), channel("wa", "Sales"), channel("old", "Yard", { linked: true, again: true })];
  await draw({ embedded: true, pendingOnly: true });
  expect(text()).not.toContain("Front desk");
  expect(text()).toContain("Sales");
  expect(text()).toContain("Yard");
  mine.channels = [channel("tg", "Front desk", { linked: true })];
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  await settle();
  expect(text()).toBe("");
});

