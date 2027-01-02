// @vitest-environment happy-dom
// What the map's reading and whoever is signed in give a person's open node (2026-12-27-90).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nodeId, STUDIO_ROOT, type StudioItem, type StudioView } from "../../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import { ADVANCED_MODE_KEY } from "@/lib/interface-mode";
import { useAskedPerson } from "@/identity/asked-person";
import { setTeamPeople } from "@/state/team-people";

const may = vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; return { manages: false, dispatched: [] as unknown[] }; });
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<object>(), useServerGrants: (one: string) => one === "people.manage" && may.manages }));
vi.mock("@/state/store-select", async (original) => ({ ...await original<object>(), useStoreDispatch: () => (action: unknown) => { may.dispatched.push(action); } }));

import { PersonNodeOpen } from "./PersonNodeOpen";

const LIA = nodeId("person", "k-lia"), GROUP = nodeId("unit", "buy");
const link: StudioItem = { id: `${LIA}/person-channel/tg`, holder: LIA, family: "person-channel", name: "Front desk", state: "linked", meaning: "assigned", origin: { kind: "own" }, can: [{ op: "unlink_from_channel", allowed: true }] };
const view = ({ state, invite }: { state?: string; invite?: boolean } = {}): StudioView => ({
  version: "1", root: STUDIO_ROOT, links: [], unavailable: [], items: [link],
  nodes: [{ id: STUDIO_ROOT, kind: "company", name: "Acme", can: invite === undefined ? [] : [{ op: "invite_to_channel", allowed: invite }] }, { id: GROUP, kind: "unit", name: "Buying", can: [] },
    { id: LIA, kind: "person", name: "Lia", can: [], ...(state && { state }) }],
  places: [{ node: GROUP, parent: STUDIO_ROOT }, { node: LIA, parent: GROUP, role: "responsible" }],
});

let root: Root, gets: string[];
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
function Asked() { return h("output", null, useAskedPerson()); }
const draw = async (of = view()) => { await act(async () => root.render(h("div", null, h(PersonNodeOpen, { node: LIA, view: of }), h(Asked)))); await settle(); };
const text = () => document.body.textContent ?? "";
const names = () => [...document.querySelectorAll("button")].map((one) => one.getAttribute("aria-label") ?? one.textContent);
const press = async (name: string) => { await act(async () => [...document.querySelectorAll("button")].find((one) => one.textContent === name)!.click()); await settle(); };
const viewer = (key: string) => setTeamPeople({ people: [], me: { email: "me@acme.test", name: "Me", role: "member", key }, admin: false, needsYou: [] });

beforeEach(() => {
  setLocale("en");
  localStorage.setItem(ADVANCED_MODE_KEY, "1");
  may.manages = false; may.dispatched = []; gets = [];
  viewer("k-ana");
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    gets.push(path);
    const body = path === "/api/messengers" ? { channels: [{ id: "tg", name: "Front desk", kind: "telegram", on: true, manages: true, own: false, links: [] }] }
      : path === "/api/identity/people" ? { people: [{ id: "id-lia", key: "k-lia", email: "lia@acme.test", state: "active" }] }
      : { linked: [], codes: [], channels: [] };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); setTeamPeople(null); localStorage.clear(); });

describe("a person's node opened on the map", () => {
  it("says their role and group", async () => {
    await draw();
    expect(text()).toContain("Responsible · Buying");
  });

  it("shows the reader's own node their channels, and no administration of them", async () => {
    viewer("k-lia");
    may.manages = true;
    await draw(view({ invite: true }));
    expect(gets).toContain("/api/me/messengers");
    expect(gets).not.toContain("/api/identity/people");
    expect(gets).not.toContain("/api/messengers");
  });

  it("lists an account in the reader's channels as soon as they confirm it, without a reload", async () => {
    viewer("k-lia");
    let linked = false;
    vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") linked = true;
      const code = { id: "c1", channel: "tg", kind: "telegram", name: "Front desk", at: 1, until: Date.now() + 600_000, how: "code", from: { name: "Lia F.", phoneEnd: null } };
      const body = path === "/api/me/messengers"
        ? { linked: linked ? [{ id: "l1", name: "Lia F.", channels: ["Front desk"] }] : [], codes: linked ? [] : [code], channels: [{ id: "tg", name: "Front desk", kind: "telegram", linked }] }
        : { ok: true };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));
    await draw();
    expect(names()).not.toContain("Undo the link of Lia F.");
    await press("Confirm");
    expect(names()).toContain("Undo the link of Lia F.");
  });

  it("reads the account only for who administers people", async () => {
    await draw();
    expect(gets).not.toContain("/api/identity/people");
    expect(gets).not.toContain("/api/me/messengers");
    may.manages = true;
    await draw();
    expect(gets).toContain("/api/identity/people");
    expect(text()).toContain("lia@acme.test");
  });

  it("offers an invitation to a channel as the company node says, and never to somebody invited or disabled", async () => {
    await draw();
    expect(names()).not.toContain("Invite to a channel");
    await draw(view({ invite: true }));
    expect(names()).toContain("Invite to a channel");
    for (const state of ["invited", "inactive"]) {
      await draw(view({ invite: true, state }));
      expect(names()).not.toContain("Invite to a channel");
    }
  });

  it("offers no invitation to who the company node refuses it, for not managing channels", async () => {
    await draw(view({ invite: false }));
    expect(text()).toContain("Front desk");
    expect(names()).not.toContain("Invite to a channel");
  });

  it("asks Settings → People to open them", async () => {
    may.manages = true;
    await draw();
    await press("Open in People");
    expect(document.querySelector("output")!.textContent).toBe("k-lia");
    expect(may.dispatched).toEqual([{ type: "toggleAppSettings", open: true, section: "people" }]);
  });
});
