// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioItem } from "../../../../shared/studio";
import { setLocale } from "@/lib/i18n";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
import { PersonOpen } from "./PersonOpen";

const item = (key: string, name: string, unlink?: boolean): StudioItem => ({ id: `person:p_lia/person-channel/${key}`, holder: "person:p_lia", family: "person-channel", name, state: "linked", meaning: "assigned", origin: { kind: "own" },
  can: unlink === undefined ? [] : [{ op: "unlink_from_channel", allowed: unlink }] });
const ITEMS = [item("web", "web"), item("tg", "Front desk", true), item("wa", "Sales", true), item("own", "Hers", false)];
const channel = (id: string, name: string, more: object = {}) => ({ id, name, kind: "telegram", on: true, manages: true, own: false, links: [], ...more });

let root: Root, sent: { method: string; path: string; body?: unknown }[], gets: string[], answers: { status: number; body: object }[], people: object[], channels: object[], mine: object, broken: Set<string>;
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async (props: Partial<Parameters<typeof PersonOpen>[0]> = {}) => {
  await act(async () => root.render(h(PersonOpen, { note: "Member · Buying", items: ITEMS, self: false, advanced: true, invite: false, people: false, person: "k-lia", ...props })));
  await settle();
};
const text = () => document.body.textContent ?? "";
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("button")].filter((one) => !one.closest("[hidden]"));
const names = () => buttons().map((one) => one.getAttribute("aria-label") ?? one.textContent);
const press = async (name: string) => { await act(async () => buttons().find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name)!.click()); await settle(); };
const dialog = () => document.querySelector<HTMLElement>("[data-studio-modal]");

beforeEach(() => {
  setLocale("en");
  sent = []; gets = []; answers = []; broken = new Set();
  channels = [channel("tg", "Front desk"), channel("wa", "Sales", { kind: "whatsapp" }), channel("off", "Stopped", { on: false }), channel("seen", "Only seen", { manages: false }), channel("own", "Hers", { own: true })];
  people = [{ id: "id-ana", key: "k-ana", email: "ana@acme.test", state: "active" }, { id: "id-lia", key: "k-lia", email: "lia@acme.test", state: "active" }];
  mine = { linked: [], codes: [], channels: [] };
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      sent.push({ method, path, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      const next = answers.shift() ?? { status: 200, body: { until: Date.UTC(2027, 0, 3, 12) } };
      return reply(next.body, next.status);
    }
    gets.push(path);
    if (broken.has(path)) return reply({ error: "broken" }, 500);
    if (path === "/api/messengers") return reply({ channels });
    if (path === "/api/identity/people") return reply({ people });
    if (path === "/api/me/messengers") return reply(mine);
    return reply({ error: "none" }, 404);
  }));
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("an open person", () => {
  it("shows anybody else the name's note and nothing more, and reads nothing", async () => {
    await draw({ items: [] });
    expect(text()).toBe("Member · Buying");
    expect(gets).toEqual([]);
  });

  it("gives a person their own channels in place and reads nothing of the account or of the company's channels", async () => {
    await draw({ self: true, invite: true, people: false, mine: () => h("p", null, "My channels here") });
    expect(text()).toContain("My channels here");
    expect(gets).toEqual(["/api/me/messengers"]);
    expect(names()).not.toContain("Invite to a channel");
  });

  it("never mounts somebody's own channels on another person's node", async () => {
    await draw({ mine: () => h("p", null, "My channels here") });
    expect(text()).not.toContain("My channels here");
    expect(gets).not.toContain("/api/me/messengers");
  });

  it("lists to who administers channels only the links it may undo, and no e-mail", async () => {
    await draw({ invite: true });
    expect(text()).toContain("Front desk");
    expect(text()).toContain("Sales");
    expect(text()).not.toContain("Hers");
    expect(text()).not.toContain("web");
    expect(text()).not.toContain("lia@acme.test");
    expect(gets).not.toContain("/api/identity/people");
  });

  it("asks before undoing, says it reaches every Telegram channel, and says the same with none of their own", async () => {
    await draw({ invite: true });
    await press("Undo the link on Front desk");
    expect(dialog()!.textContent).toContain("every Telegram channel of this installation, also the ones the person connected");
    expect(sent).toEqual([]);
    await press("Undo link");
    expect(sent).toEqual([{ method: "DELETE", path: "/api/messengers/tg/people/k-lia" }]);
    expect(dialog()).toBeNull();
    expect(text()).toContain("Link undone on Front desk.");
  });

  it("says a link of another kind is undone on that channel alone", async () => {
    await draw({ invite: true });
    await press("Undo the link on Sales");
    expect(dialog()!.textContent).toContain("Only this channel.");
  });

  it("offers to invite only on channels it manages that are on and of the company, warning first", async () => {
    await draw({ invite: true, items: [] });
    await press("Invite to a channel");
    expect(names()).toContain("Front desk");
    expect(names()).not.toContain("Stopped");
    expect(names()).not.toContain("Only seen");
    expect(names()).not.toContain("Hers");
    await press("Sales");
    expect(dialog()!.textContent).toContain("A new invitation cancels this person's earlier one on this channel, if there is one.");
    await press("Send invitation");
    expect(sent).toEqual([{ method: "POST", path: "/api/messengers/wa/invites", body: { person: "k-lia" } }]);
    expect(dialog()!.textContent).toContain("Invitation sent");
  });

  it("writes the date of an invitation in the language of the screen", async () => {
    setLocale("pt-br");
    await draw({ invite: true, items: [] });
    await press("Convidar para um canal");
    await press("Sales");
    await press("Enviar convite");
    expect(dialog()!.textContent).toContain(new Date(Date.UTC(2027, 0, 3, 12)).toLocaleString("pt-br", { dateStyle: "short", timeStyle: "short" }));
  });

  it("says why an invitation was refused", async () => {
    answers = [{ status: 400, body: { error: "no", errorKey: "serverError.messengers.refused" } }];
    await draw({ invite: true, items: [] });
    await press("Invite to a channel");
    await press("Sales");
    await press("Send invitation");
    expect(dialog()!.textContent).toContain("This messenger could not be linked.");
  });

  it("offers no invitation to who manages no channel", async () => {
    channels = [channel("seen", "Only seen", { manages: false })];
    await draw({ invite: true, items: [] });
    expect(names()).not.toContain("Invite to a channel");
    expect(text()).toBe("Member · Buying");
  });

  it("shows who administers people the account and nothing of the channels", async () => {
    await draw({ items: [], people: true });
    expect(text()).toContain("lia@acme.test");
    expect(text()).not.toContain("ana@acme.test");
    expect(gets).toEqual(["/api/identity/people"]);
    expect(names()).not.toContain("Resend");
  });

  it("resends and, after asking, cancels an invitation", async () => {
    people = [{ id: "id-lia", key: "k-lia", email: "lia@acme.test", state: "invited" }];
    answers = [{ status: 200, body: { id: "id-lia" } }, { status: 200, body: { ok: true } }];
    await draw({ items: [], people: true });
    await press("Resend");
    await press("Cancel invitation");
    expect(sent).toHaveLength(1);
    await press("Cancel the invitation");
    expect(sent.map(({ method, path }) => `${method} ${path}`)).toEqual(["POST /api/identity/invites/id-lia/resend", "DELETE /api/identity/invites/id-lia"]);
  });

  it("says a part did not load and reads it again", async () => {
    broken.add("/api/identity/people");
    await draw({ items: [], people: true });
    broken.clear();
    await press("Try again");
    expect(text()).toContain("lia@acme.test");
  });

  it("shows no administration without the id the routes know the person by", async () => {
    await draw({ invite: true, people: true, person: undefined });
    expect(text()).toBe("Member · Buying");
    expect(gets).toEqual([]);
  });

  it("keeps the items to the advanced mode", async () => {
    await draw({ invite: true, people: false, advanced: false });
    expect(text()).toBe("Member · Buying");
  });

  it("lets a person undo an account and take messages again where they asked to stop", async () => {
    mine = { linked: [{ id: "l1", name: "Lia F.", channels: ["Front desk"], stopped: ["tg"] }], codes: [], channels: [{ id: "tg", name: "Front desk", kind: "telegram", linked: true }] };
    await draw({ self: true, mine: () => h("p", null, "My channels here") });
    await press("Receive again on Front desk");
    // An account is told by the channels it serves, and by its name under them.
    expect([...document.querySelectorAll("li")].find((one) => one.textContent!.startsWith("Front desk"))!.textContent).toContain("Front deskLia F.");
    await press("Undo the link of Lia F.");
    expect(dialog()!.textContent).toContain("every Telegram channel");
    await press("Undo link");
    expect(sent).toEqual([{ method: "POST", path: "/api/me/messengers/l1/return", body: { channel: "tg" } }, { method: "DELETE", path: "/api/me/messengers/l1" }]);
  });

  it("lets a person undo and receive again in the simple mode too", async () => {
    mine = { linked: [{ id: "l1", name: "Lia F.", channels: ["Front desk"], stopped: ["tg"] }], codes: [], channels: [{ id: "tg", name: "Front desk", kind: "telegram", linked: true }] };
    await draw({ self: true, advanced: false });
    expect(names()).toContain("Receive again on Front desk");
    expect(names()).toContain("Undo the link of Lia F.");
  });

  it("says to the person that they are active on the web", async () => {
    await draw({ self: true, items: [] });
    expect(text()).toContain("Web: active");
  });

  it("says until when an invitation of the account is good", async () => {
    people = [{ id: "id-lia", key: "k-lia", email: "lia@acme.test", state: "invited", inviteUntil: Date.UTC(2027, 0, 3, 12) }];
    await draw({ items: [], people: true });
    expect(text()).toContain(`Invitation sent. It is valid until ${new Date(Date.UTC(2027, 0, 3, 12)).toLocaleString("en", { dateStyle: "short", timeStyle: "short" })}.`);
  });
});

it("names the person's own block on their node, and nobody else's", async () => {
  await draw({ self: true, mine: () => h("p", null, "Offered here") });
  const block = [...document.querySelectorAll("h3")].find((one) => one.textContent === "My channels")!.parentElement!;
  expect(block.textContent).toContain("Offered here");
  expect(block.textContent).toContain("Web: active");
  await draw({ items: [] });
  expect(text()).not.toContain("My channels");
});

