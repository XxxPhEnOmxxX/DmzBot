// @vitest-environment happy-dom
// Settings → Groups in server mode: the tree everyone reads, and what a responsible and the structure's holder may change.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsLook } from "@/components/SettingsPrimitives";
import { setLocale } from "@/lib/i18n";
import { publishLiveFrame, publishMissedFrames } from "@/lib/live-events";
import { forgetIdentity } from "./use-identity";
import { buttonText, byLabel, scriptFetch, settle, typeInto, type Scripted } from "@/testing/identity-dom";
import type { OrgView } from "../../shared/org";
import { BotGroup, NewBotGroup } from "./BotGroups";
import { openGroup } from "@/lib/open-group";
import { GroupsPage } from "./GroupsPage";
import { resetGrants } from "@/lib/resource-grants";

const dispatch = vi.fn();
vi.mock("@/state/store-select", () => ({ useStoreDispatch: () => dispatch }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PEOPLE = [{ id: "p1", name: "Gina", email: "gina@acme.test" }, { id: "p2", name: "Caio", email: "caio@acme.test" }];
const view = (over: Partial<OrgView> = {}, unit: Partial<OrgView["units"][number]> = {}): OrgView => ({
  version: 1, structure: false, candidates: PEOPLE, reach: "coordinators",
  units: [
    { id: "u1", parentId: null, name: "Sul", label: "Store", defaultLevel: "chat", manages: true, people: [{ id: "p1", name: "Gina", role: "responsible", active: true }], ...unit },
    { id: "u2", parentId: "u1", name: "Caixa", label: "", defaultLevel: "view", manages: false },
  ],
  ...over,
});

let host: HTMLDivElement;
let root: Root;
let sent: ReturnType<typeof scriptFetch>["sent"];

const wait = async () => { await act(async () => { await settle(); }); };
const serve = (seen: OrgView, extra: Scripted[] = []) => { ({ sent } = scriptFetch([...extra, { match: "/api/org", method: "GET", body: seen }, { match: /\/gains/, method: "GET", body: { gains: [] } }])); };
const mount = async () => {
  await act(async () => { root.render(createElement(SettingsLook.Provider, { value: true }, createElement(GroupsPage))); });
  await wait();
};
const click = async (target: HTMLElement | null) => { await act(async () => { target!.click(); }); await wait(); };
const choose = async (label: string, value: string) => {
  const select = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
  await act(async () => { set.call(select, value); select.dispatchEvent(new Event("change", { bubbles: true })); });
  await wait();
};
const rowOf = (name: string) => [...host.querySelectorAll("li")].find((li) => li.querySelector("[data-data-list-title]")?.textContent === name)!;
const open = async (name: string) => click(rowOf(name).querySelector<HTMLButtonElement>("[data-data-list-open]"));
const writes = () => sent.filter((call) => call.method !== "GET");

beforeEach(() => { forgetIdentity(); setLocale("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

const me = (permissions: string[]): Scripted => ({ match: /identity\/me$/, body: { person: { id: "p1", email: "gina@acme.test", name: "Gina", profile: { id: "x", kind: "custom", name: "X" } }, permissions } });

describe("the list of groups", () => {
  it("shows each group with its label, where it sits and how many people, and no New group without the structure", async () => {
    serve(view());
    await mount();
    expect(rowOf("Sul").textContent).toContain("Store");
    expect(rowOf("Sul").textContent).toContain("1 person");
    expect(rowOf("Caixa").textContent).toContain("Inside Sul");
    expect(rowOf("Caixa").textContent).not.toContain("person");
    expect(buttonText(host, "New group")).toBeNull();
  });

  it("says there are none, and offers the first to who may create it", async () => {
    serve(view({ structure: true, units: [] }));
    await mount();
    expect(host.textContent).toContain("No groups yet.");
    expect(buttonText(host, "New group")).not.toBeNull();
  });

  it("says what failed and reads again", async () => {
    serve(view(), [{ match: "/api/org", method: "GET", status: 500 }]);
    await mount();
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(buttonText(host, "Try again")).not.toBeNull();
  });
});

describe("a group a responsible manages", () => {
  it("lets them add and take out members, warns that members can chat with its bots, and leaves the group itself alone", async () => {
    serve(view(), [{ match: "/api/org/units/u1/people/p2", method: "PUT", body: { ok: true } }]);
    await mount();
    await open("Sul");
    expect(host.querySelector('input[type="text"]')).toBeNull();
    expect(buttonText(host, "Archive group")).toBeNull();
    expect(host.textContent).toContain("People in this group can chat with its bots.");
    expect(buttonText(host, "Remove Gina")).toBeNull();
    await choose("Add a person", "p2");
    await click(buttonText(host, "Add"));
    expect(writes()).toEqual([{ method: "PUT", path: "/api/org/units/u1/people/p2", body: { role: "member" } }]);
  });

  it("shows nobody of a group that is not theirs", async () => {
    serve(view());
    await mount();
    await open("Caixa");
    expect(host.textContent).toContain("Only this group's members and the people responsible for it see who is in it.");
    expect(host.querySelector('select[aria-label="Add a person"]')).toBeNull();
  });
});

describe("the holder of the structure", () => {
  const mine = () => view({ structure: true }, { people: [{ id: "p1", name: "Gina", role: "responsible", active: true }, { id: "p2", name: "Caio", role: "member", active: false }] });

  it("renames, names a responsible, removes and archives, asking before the last", async () => {
    serve(mine(), [{ match: "/api/org/units/u1/context", body: { text: "", updatedAt: null, inheritedBytes: 0, maxBytes: 24_000 } }, { match: /\/api\/org\/units\/u1/, body: { ok: true } }]);
    await mount();
    await open("Sul");
    expect(host.textContent).toContain("Turned off");
    typeInto(byLabel(host, "Name"), "South");
    await click(buttonText(host, "Save"));
    await choose("Role of Caio", "responsible");
    await click(buttonText(host, "Remove Gina"));
    await click(buttonText(host, "Archive group"));
    expect(writes()).toHaveLength(3);
    const confirm = [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].at(-1)!;
    await click(confirm);
    expect(writes()).toEqual([
      { method: "PATCH", path: "/api/org/units/u1", body: { name: "South", label: "Store", parentId: null, defaultLevel: "chat" } },
      { method: "PUT", path: "/api/org/units/u1/people/p2", body: { role: "responsible" } },
      { method: "DELETE", path: "/api/org/units/u1/people/p1", body: undefined },
      { method: "DELETE", path: "/api/org/units/u1", body: undefined },
    ]);
  });

  it("creates a group inside another", async () => {
    serve(mine(), [{ match: "/api/org/units", method: "POST", body: { unit: { id: "u3" } } }]);
    await mount();
    await click(buttonText(host, "New group"));
    typeInto(byLabel(host, "Name"), "Norte");
    await choose("Inside", "u1");
    await click(buttonText(host, "Create group"));
    expect(writes()).toEqual([{ method: "POST", path: "/api/org/units", body: { name: "Norte", label: "", parentId: "u1", defaultLevel: "chat" } }]);
  });

  it("says why the server refused, in the person's language", async () => {
    setLocale("pt-br");
    serve(mine(), [{ match: "/api/org/units/u1", method: "DELETE", status: 409, body: { error: "not empty", code: "not-empty" } }]);
    await mount();
    await open("Sul");
    await click(buttonText(host, "Arquivar grupo"));
    await click([...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].at(-1)!);
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("ainda tem");
  });
});

describe("the bots of a group", () => {
  const BOTS = [{ id: "b1", name: "Balcão", unitId: "u1" }, { id: "b2", name: "Caixa rápido", unitId: null }];
  const dialog = () => document.querySelector('[role="alertdialog"]');
  const confirm = () => click([...dialog()!.querySelectorAll<HTMLButtonElement>("button")].at(-1)!);

  it("adds one only after warning that the group's people will read its conversations", async () => {
    serve(view({ movable: BOTS }), [me(["bots.manage"]), { match: "/api/bots/b2/unit", method: "PUT", body: { unitId: "u1", subgroups: false } }]);
    await mount();
    await open("Sul");
    expect(host.textContent).toContain("Balcão");
    await choose("Add a bot", "b2");
    await click(buttonText(host, "Put in group"));
    expect(dialog()!.textContent).toContain("Put Caixa rápido in Sul?");
    expect(dialog()!.textContent).toContain("can read this bot's service conversations");
    expect(writes()).toEqual([]);
    await confirm();
    expect(writes()).toEqual([{ method: "PUT", path: "/api/bots/b2/unit", body: { unitId: "u1" } }]);
  });

  it("names every resource the move brings, and does not ask when they cannot be read", async () => {
    serve(view({ movable: BOTS }), [me(["bots.manage"]), { match: "/api/org/units/u1/gains?bot=b2", body: { gains: ["crm", "gmail"] } }]);
    await mount();
    await open("Sul");
    await choose("Add a bot", "b2");
    await click(buttonText(host, "Put in group"));
    expect(dialog()!.textContent).toContain("Caixa rápido also gets: crm, gmail.");
    await click(buttonText(document.body, "Cancel"));
    serve(view({ movable: BOTS }), [me(["bots.manage"]), { match: "/api/org/units/u1/gains?bot=b2", status: 500 }]);
    await choose("Add a bot", "b2");
    await click(buttonText(host, "Put in group"));
    expect(dialog()).toBeNull();
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(writes()).toEqual([]);
  });

  it("takes one out at once, which only who manages bots is offered", async () => {
    serve(view({ movable: BOTS }), [me(["bots.manage"]), { match: "/api/bots/b1/unit", method: "PUT", body: { unitId: null, subgroups: false } }]);
    await mount();
    await open("Sul");
    await click(buttonText(host, "Remove Balcão"));
    expect(dialog()).toBeNull();
    expect(writes()).toEqual([{ method: "PUT", path: "/api/bots/b1/unit", body: { unitId: null } }]);
    forgetIdentity();
    serve(view({ movable: BOTS }), [me([])]);
    await act(async () => { root.unmount(); });
    root = createRoot(host);
    await mount();
    await open("Sul");
    expect(host.textContent).toContain("Balcão");
    expect(buttonText(host, "Remove Balcão")).toBeNull();
  });

  it("in the bot's panel, asks before a move or opening to the subgroups gives access, and offers no way out to the responsible", async () => {
    serve(view({ movable: BOTS }), [me([]), { match: "/api/bots/b1/unit", method: "PUT", body: { unitId: "u1", subgroups: true } }]);
    await act(async () => { root.render(createElement(BotGroup, { botId: "b1" })); });
    await wait();
    const options = [...host.querySelectorAll('select[aria-label="Group"] option')].map((option) => option.textContent);
    expect(options).toEqual(["Sul"]);
    await click(host.querySelector<HTMLInputElement>('input[type="checkbox"]'));
    expect(writes()).toEqual([]);
    await confirm();
    expect(writes()).toEqual([{ method: "PUT", path: "/api/bots/b1/unit", body: { unitId: "u1", subgroups: true } }]);
  });

  it("for a bot about to be created, hands on a group only after the same warning", async () => {
    const chosen = vi.fn();
    serve(view({ movable: [] }), [me(["bots.manage"])]);
    await act(async () => { root.render(createElement(NewBotGroup, { name: "Balcão", onChange: chosen })); });
    await wait();
    await choose("Group", "u1");
    expect(dialog()!.textContent).toContain("Put Balcão in Sul?");
    // The New bot dialog is at z-[70]: the question must be above it, or nobody can answer it.
    expect(Number(/z-\[(\d+)\]/.exec(dialog()!.parentElement!.className)?.[1])).toBeGreaterThan(70);
    expect(chosen).not.toHaveBeenCalled();
    await confirm();
    expect(chosen).toHaveBeenCalledWith("u1");
  });
});

describe("a group's defaults for new bots", () => {
  const DEFAULTS = "/api/org/units/u1/defaults";
  const instances = { match: "/api/instances", method: "GET", body: { instances: [{ instanceId: "claudeAgent", displayName: "Claude", snapshot: { state: "available", authenticated: true }, models: { options: [{ id: "opus", label: "Opus" }] } }] } };
  const kept = (own: object, effective: object = own) => ({ match: DEFAULTS, method: "GET", body: { own, effective } });
  const section = () => host.querySelector('[data-settings-block="group-defaults"]') ?? host;
  const field = <T extends Element>(label: string) => host.querySelector<T>(`[aria-label="${label}"]`)!;

  it("shows what comes from the groups above and saves only what this group sets", async () => {
    serve(view(), [instances, { match: DEFAULTS, method: "PUT", body: { own: { approvalMode: "auto", soul: "Be brief." }, effective: {} } }, kept({ soul: "Old." }, { soul: "Old.", approvalMode: "ask" })]);
    await mount();
    await open("Sul");
    expect(host.querySelector<HTMLSelectElement>('select[aria-label="Approval level"]')!.selectedOptions[0]!.textContent).toBe("Inherited: Ask before acting");
    await choose("Approval level", "auto");
    await act(async () => {
      const area = field<HTMLTextAreaElement>("Default instructions");
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, "Be brief.");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(buttonText(section() as HTMLElement, "Save defaults"));
    expect(writes()).toEqual([expect.objectContaining({ method: "PUT", body: { approvalMode: "auto", soul: "Be brief." } })]);
  });

  it("is not there for a group the person does not manage", async () => {
    serve(view(), [instances]);
    await mount();
    await open("Caixa");
    expect(field("Default instructions")).toBeNull();
  });
});

describe("a group's context", () => {
  const CONTEXT = "/api/org/units/u1/context";
  const read = (over: Record<string, unknown> = {}): Scripted => ({ match: CONTEXT, method: "GET", body: { text: "Opens at nine.", updatedAt: 1, inheritedBytes: 20, maxBytes: 24_000, ...over } });
  const box = () => host.querySelector<HTMLTextAreaElement>("textarea")!;
  const fill = (area: HTMLTextAreaElement, value: string) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, value);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const save = () => host.querySelector<HTMLButtonElement>("[data-group-context-save]")!;

  it("shows the group's own text and how much the groups above take, and saves a change", async () => {
    serve(view(), [{ match: CONTEXT, method: "PUT", body: { text: "Opens at ten.", updatedAt: 2, inheritedBytes: 20, maxBytes: 24_000 } }, read()]);
    await mount();
    await open("Sul");
    expect(box().value).toBe("Opens at nine.");
    expect(host.textContent).toContain("14 / 24,000 bytes");
    expect(host.textContent).toContain("Groups above add 20 bytes");
    expect(save().disabled).toBe(true);
    await act(async () => { fill(box(), "Opens at ten."); });
    await click(save());
    expect(writes()).toEqual([expect.objectContaining({ method: "PUT", body: { text: "Opens at ten." } })]);
    expect(save().disabled).toBe(true);
  });

  it("says when the sum passes the limit, and will not send a text over it", async () => {
    serve(view(), [read({ inheritedBytes: 23_990 })]);
    await mount();
    await open("Sul");
    expect(host.textContent).toContain("the widest texts stay out");
    await act(async () => { fill(box(), "x".repeat(24_001)); });
    expect(save().disabled).toBe(true);
  });

  it("shows why it could not be read and reads again, with no box to overwrite it from", async () => {
    serve(view(), [{ match: CONTEXT, method: "GET", status: 500 }]);
    await mount();
    await open("Sul");
    expect(host.querySelector("textarea")).toBeNull();
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
  });

  it("goes back to the version before only after showing it and asking", async () => {
    serve(view(), [{ match: CONTEXT, method: "PUT", body: { text: "Old hours.", updatedAt: 3, inheritedBytes: 0, maxBytes: 24_000, previous: { version: 3, text: "Opens at nine." } } }, read({ previous: { version: 2, text: "Old hours." } })]);
    await mount();
    await open("Sul");
    await click(buttonText(host, "Go back to the previous version"));
    expect(document.body.textContent).toContain("Old hours.");
    expect(writes()).toEqual([]);
    await click([...document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button, [role=dialog] button")].find((button) => button.textContent === "Go back")!);
    expect(writes()).toEqual([expect.objectContaining({ method: "PUT", body: { undo: 2 } })]);
    expect(box().value).toBe("Old hours.");
  });

  it("offers no way back while there is no earlier version", async () => {
    serve(view(), [read({ previous: null })]);
    await mount();
    await open("Sul");
    expect(buttonText(host, "Go back to the previous version")).toBeNull();
  });

  it("is not there for a group the person does not manage", async () => {
    serve(view());
    await mount();
    await open("Caixa");
    expect(host.querySelector("textarea")).toBeNull();
    expect(sent.some((call) => String(JSON.stringify(call)).includes("/context"))).toBe(false);
  });
});

describe("pausing a group on its page", () => {
  it("pauses and resumes the group of who manages it, saying when the group above already holds it", async () => {
    serve(view(), [{ match: "/api/org/units/u1/pause", method: "GET", body: { paused: false, above: "Matriz" } }, { match: "/api/org/units/u1/pause", method: "PUT", body: {} }]);
    await mount();
    await open("Sul");
    expect(host.textContent).toContain("Already paused with the group above, Matriz.");
    await click(buttonText(host, "Pause group"));
    expect(writes()).toEqual([{ method: "PUT", path: "/api/org/units/u1/pause", body: { paused: true } }]);
  });

  it("offers nothing on a group the person does not manage", async () => {
    serve(view());
    await mount();
    await open("Caixa");
    expect(buttonText(host, "Pause group")).toBeNull();
    expect(sent.some((call) => call.path.endsWith("/pause"))).toBe(false);
  });
});

describe("a group's skills on its page", () => {
  it("gives a library skill to the group, keeping the groups that already had it", async () => {
    serve(view(), [
      { match: "/api/skills-library", method: "GET", body: { skills: [{ name: "till", groups: ["u9"] }] } },
      { match: "/api/skills-library/till", method: "PATCH", body: {} },
    ]);
    await mount();
    await open("Sul");
    await click(host.querySelector<HTMLButtonElement>('button[aria-label="Give till to this group"]'));
    expect(writes()).toEqual([{ method: "PATCH", path: "/api/skills-library/till", body: { groups: ["u9", "u1"] } }]);
  });
});

describe("a group's team memory on its page", () => {
  it("opens the group's own memory, for who the server lets read it", async () => {
    serve(view(), [{ match: "/api/team-memory?unit=u1", method: "GET", body: { entries: [], loadedIds: [] } }]);
    await mount();
    await open("Sul");
    await click(buttonText(host, "Open team memory"));
    expect(sent.filter((call) => call.path.startsWith("/api/team-memory")).map((call) => call.path)).toEqual(["/api/team-memory?unit=u1", "/api/team-memory?unit=u1"]);
  });

  it("shows nothing when the server refuses it", async () => {
    serve(view());
    await mount();
    await open("Sul");
    expect(buttonText(host, "Open team memory")).toBeNull();
  });
});

describe("whom the bots of different groups reach, and a group's coordinator", () => {
  const BOTS = [{ id: "kiwi", name: "Kiwi", unitId: "u1" }, { id: "clive", name: "Clive", unitId: null }];

  it("lets only the structure's holder choose what bots of different groups do", async () => {
    serve(view({ reach: "coordinators", structure: true }), [{ match: "/api/org/reach", method: "PUT", body: { ok: true } }]);
    await mount();
    await choose("Bots of different groups", "closed");
    expect(writes()).toEqual([expect.objectContaining({ method: "PUT", path: "/api/org/reach", body: { reach: "closed" } })]);
  });

  it("shows a responsible no such choice", async () => {
    serve(view({ reach: "coordinators" }));
    await mount();
    expect(host.querySelector('select[aria-label="Bots of different groups"]')).toBeNull();
  });

  it("lets who manages the group pick its coordinator among its own bots, or none", async () => {
    serve(view({ reach: "coordinators", movable: BOTS }, { coordinatorId: "kiwi" }), [{ match: "/api/org/units/u1/coordinator", method: "PUT", body: { ok: true } }]);
    await mount();
    await open("Sul");
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Coordinator"]')!;
    expect(select.value).toBe("kiwi");
    expect([...select.options].map((option) => option.textContent)).toEqual(["None", "Kiwi"]);
    await choose("Coordinator", "");
    expect(writes()).toEqual([expect.objectContaining({ method: "PUT", path: "/api/org/units/u1/coordinator", body: { botId: null } })]);
  });
});

describe("a group's computer on its page", () => {
  it("gives a free computer to the group after a yes", async () => {
    serve(view(), [
      { match: "/api/team-computers", method: "GET", body: { configured: true, computers: [{ id: "c1", name: "Desk", general: false, state: "idle", held: false }, { id: "c2", name: "Taken", section: "Ops", state: "idle", held: false }] } },
      { match: "/api/team-computers/c1", method: "PATCH", body: { ok: true } },
    ]);
    await mount();
    await open("Sul");
    await choose("Choose a computer", "c1");
    await click(buttonText(host, "Assign desktop"));
    expect(writes()).toEqual([]);
    await click([...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button, [role="alertdialog"] button')].find((button) => button.textContent === "Assign desktop" && !host.querySelector('[data-settings-block="group-computer"]')?.contains(button))!);
    expect(writes()).toEqual([{ method: "PATCH", path: "/api/team-computers/c1", body: { unit: "u1", acknowledgeSharedAccess: true } }]);
  });
});

describe("changes made elsewhere", () => {
  const CONTEXT = "/api/org/units/u1/context";
  /** The frame, then the burst window of the reader. */
  const elsewhere = async (...frames: object[]) => {
    await act(async () => { for (const frame of frames) publishLiveFrame(frame as never); await new Promise((resolve) => setTimeout(resolve, 80)); });
    await wait();
  };
  const reads = (path: string) => sent.filter((call) => call.method === "GET" && call.path === path).length;
  const name = () => byLabel(host, "Name").value;

  it("reads the groups again once for a burst of frames, and when the stream comes back without what it missed", async () => {
    const seen = view();
    serve(seen);
    await mount();
    seen.units.push({ id: "u3", parentId: null, name: "Norte", label: "", defaultLevel: "chat", manages: false });
    await elsewhere({ kind: "org", version: 2 }, { kind: "org", version: 3 }, { kind: "org", version: 3, unitId: "u3" });
    expect(rowOf("Norte")).toBeDefined();
    expect(reads("/api/org")).toBe(2);
    await elsewhere({ kind: "identity", reason: "people" });
    expect(reads("/api/org")).toBe(3);
    await act(async () => { publishMissedFrames(); await new Promise((resolve) => setTimeout(resolve, 80)); });
    await wait();
    expect(reads("/api/org")).toBe(4);
    await elsewhere({ kind: "message" });
    expect(reads("/api/org")).toBe(4);
  });

  it("brings an untouched field up to date and keeps what was being typed, saying there is a newer one", async () => {
    const seen = view({ structure: true });
    serve(seen, [{ match: CONTEXT, body: { text: "", updatedAt: null, inheritedBytes: 0, maxBytes: 24_000 } }]);
    await mount();
    await open("Sul");
    seen.units[0]!.name = "South";
    await elsewhere({ kind: "org", version: 2 });
    expect(name()).toBe("South");
    expect(host.textContent).not.toContain("changed while you were editing");

    typeInto(byLabel(host, "Name"), "Mine");
    seen.units[0]!.name = "Theirs";
    seen.units[0]!.label = "Branch";
    await elsewhere({ kind: "org", version: 3 });
    expect(name()).toBe("Mine");
    expect(byLabel(host, "Label").value).toBe("Branch");
    expect(host.textContent).toContain("changed while you were editing");
    expect(writes()).toEqual([]);
  });

  it("keeps a context being written and says it changed, and takes a new one when nothing was typed", async () => {
    const context = { text: "Opens at nine.", updatedAt: 1, inheritedBytes: 0, maxBytes: 24_000 };
    serve(view(), [{ match: CONTEXT, body: context }]);
    await mount();
    await open("Sul");
    const box = () => host.querySelector<HTMLTextAreaElement>("textarea")!;
    context.text = "Opens at ten.";
    await elsewhere({ kind: "org", version: 1, unitId: "u1" });
    expect(box().value).toBe("Opens at ten.");
    expect(host.textContent).not.toContain("changed while you were editing");

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box(), "Opens at noon.");
      box().dispatchEvent(new Event("input", { bubbles: true }));
    });
    context.text = "Closed on Sunday.";
    await elsewhere({ kind: "org", version: 1, unitId: "u1" });
    expect(box().value).toBe("Opens at noon.");
    expect(host.textContent).toContain("changed while you were editing");
  });
});

describe("a group's team memory", () => {
  it("names the group, not a department", async () => {
    serve(view(), [{ match: "/api/team-memory?unit=u1", method: "GET", body: { entries: [], loadedIds: [] } }]);
    await mount();
    await open("Sul");
    await click(host.querySelector<HTMLButtonElement>("[data-group-memory]")!);
    expect(document.body.textContent).toContain("Sul group memory");
    expect(document.body.textContent).toContain("every bot in this group shares");
    expect(document.body.textContent).not.toContain("department");
  });
});

describe("what was released to a group", () => {
  const grants = { match: "/api/resource-grants", method: "GET", body: { grants: { "mcp:crm": { all: false, bots: [], groups: ["u1"] }, "app:gmail": { all: false, bots: [], groups: ["u2"] }, "mcp:erp": { all: true, bots: [] } } } };
  const listed = () => [...host.querySelectorAll('[data-settings-block="group-resources"] li')].map((li) => li.textContent);

  it("shows the group's own and what comes from above, to who manages connections", async () => {
    resetGrants();
    serve(view(), [me(["connectors.manage"]), grants]);
    await mount();
    await open("Caixa");
    expect(listed()).toEqual([expect.stringContaining("gmail"), expect.stringMatching(/crm.*From Sul/)]);
    expect(listed().join()).not.toContain("erp");
  });

  it("says nothing of it to anybody else, and does not even ask", async () => {
    resetGrants();
    serve(view(), [me([]), grants]);
    await mount();
    await open("Sul");
    expect(host.querySelector('[data-settings-block="group-resources"]')).toBeNull();
    expect(sent.some((call) => call.path === "/api/resource-grants")).toBe(false);
  });
});

describe("the group's room", () => {
  it("opens from the group's page for who the server says may, and goes to it", async () => {
    const room = { id: "r1", name: "Sul" };
    serve(view({}, { room: true }), [{ match: "/api/groups/default", method: "POST", body: { group: room, created: true } }]);
    await mount();
    await open("Sul");
    expect(host.textContent).toContain("Whoever joins the group later reads the whole history of its room.");
    await click(buttonText(host, "Open room"));
    expect(writes()).toEqual([expect.objectContaining({ path: "/api/groups/default", body: { kind: "unit", unitId: "u1" } })]);
    expect(dispatch.mock.calls.map(([action]) => action)).toEqual([{ type: "groupPatched", group: room }, { type: "select", id: "r1" }]);
  });

  it("is not offered where there is none to open", async () => {
    serve(view());
    await mount();
    await open("Sul");
    expect(buttonText(host, "Open room")).toBeNull();
  });
});

describe("moving a whole group inside another", () => {
  const two = () => view({ structure: true }, { people: [] });
  const dialog = () => document.querySelector('[role="alertdialog"]');
  const writesOf = () => writes().filter((call) => call.method === "PATCH");
  const moveCaixaToTop = { match: "/api/org/units/u2", method: "PATCH", body: { ok: true } };

  it("asks first, naming what its bots get, and asks nothing when they get nothing", async () => {
    const units = two();
    units.units.push({ id: "u3", parentId: null, name: "Norte", label: "", defaultLevel: "chat", manages: true });
    serve(units, [{ match: "/api/org/units/u2/gains?parent=u3", body: { gains: ["crm"] } }, moveCaixaToTop]);
    await mount();
    await open("Caixa");
    await choose("Inside", "u3");
    await click(buttonText(host, "Save"));
    expect(dialog()!.textContent).toContain("Move Caixa into Norte?");
    expect(dialog()!.textContent).toContain("also get: crm.");
    expect(writesOf()).toEqual([]);
    await click([...dialog()!.querySelectorAll<HTMLButtonElement>("button")].at(-1)!);
    expect(writesOf()).toEqual([expect.objectContaining({ path: "/api/org/units/u2" })]);
  });

  it.each([{ gains: [] }, { gains: ["crm"] }])("says that something they can't see changes, besides $gains", async ({ gains }) => {
    const units = two();
    units.units.push({ id: "u3", parentId: null, name: "Norte", label: "", defaultLevel: "chat", manages: true });
    serve(units, [{ match: "/api/org/units/u2/gains?parent=u3", body: { gains, hidden: true } }, moveCaixaToTop]);
    await mount();
    await open("Caixa");
    await choose("Inside", "u3");
    await click(buttonText(host, "Save"));
    expect(dialog()!.textContent).toContain("Something else changes, something you can't see.");
    expect(dialog()!.textContent!.includes("also get")).toBe(gains.length > 0);
    await click(buttonText(document.body, "Cancel"));
    expect(writesOf()).toEqual([]);
  });

  it("saves at once when nothing is gained", async () => {
    const units = two();
    units.units.push({ id: "u3", parentId: null, name: "Norte", label: "", defaultLevel: "chat", manages: true });
    serve(units, [moveCaixaToTop]);
    await mount();
    await open("Caixa");
    await choose("Inside", "u3");
    await click(buttonText(host, "Save"));
    expect(dialog()).toBeNull();
    expect(writesOf()).toHaveLength(1);
  });
});


describe("a group being put together", () => {
  const BOT = { id: "b1", name: "Caixa", unitId: "u1" };
  const seen = (unit: Partial<OrgView["units"][number]> = {}, movable: OrgView["movable"] = [BOT]) => view({ movable }, { assembling: true, ...unit });
  const block = () => host.querySelector<HTMLElement>('[data-settings-block="group-assembly"]');
  const preview = { mark: "m1", confirm: true, lines: ["Activate the group."], shown: [], gains: [{ family: "assembling", meaning: "granted", text: "Caixa starts to take work." }], losses: [], hidden: false, undoable: true };
  const studio: Scripted[] = [{ match: "/api/studio/preview", method: "POST", body: preview }, { match: "/api/studio/apply", method: "POST", body: { change: "c1", undoable: true } }];

  it("says so on the list and on its page, with what it lacks and where that is put right", async () => {
    serve(seen({}, []));
    await mount();
    expect(rowOf("Sul").textContent).toContain("Being put together");
    expect(rowOf("Caixa").textContent).not.toContain("Being put together");
    await open("Sul");
    expect(block()!.textContent).toContain("No bots");
    expect(block()!.textContent).not.toContain("No coordinator");
    serve(seen({ work: { bot: null, person: null, pick: "load", types: [], resource: false } }));
    await act(async () => { publishMissedFrames(); await new Promise((resolve) => setTimeout(resolve, 80)); });
    await wait();
    expect(block()!.textContent).toContain("No coordinator");
    expect(block()!.textContent).toContain("No resource bot");
    await click(buttonText(block()!, "Choose coordinator"));
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Coordinator");
  });

  it("says which bot is missing a connection it asked for", async () => {
    serve(seen({}, [{ ...BOT, unconnected: true }]));
    await mount();
    await open("Sul");
    expect(block()!.textContent).toContain("Caixa is missing a connection it asked for");
    expect(buttonText(block()!, "Open its card")).not.toBeNull();
  });

  it("is activated after what it does is shown, and says when it could not", async () => {
    serve(seen(), studio);
    await mount();
    await open("Sul");
    await click(buttonText(block()!, "Activate group"));
    expect(block()!.textContent).toContain("Caixa starts to take work.");
    expect(writes().map(({ path }) => path)).toEqual(["/api/studio/preview"]);
    serve(seen(), [{ match: "/api/studio/apply", method: "POST", status: 403, body: { error: "You may not do that." } }]);
    await click(buttonText(block()!, "Activate group"));
    expect(block()!.querySelector("[role=alert]")!.textContent).toContain("You may not do that.");
    serve(view({ movable: [BOT] }), studio);
    await click(buttonText(block()!, "Activate group"));
    expect(writes().at(-1)).toMatchObject({ path: "/api/studio/apply", body: { operations: [{ op: "activate_unit", group: "u1" }], mark: "m1" } });
    expect(block()!.textContent).toContain("Sul is active.");
    expect(buttonText(block()!, "Undo")).not.toBeNull();
  });

  it("opens where the map sent the person", async () => {
    serve(seen());
    openGroup("u1", "group-coordinator");
    await mount();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Coordinator");
  });
});

describe("bots in no group", () => {
  const offered = () => [...host.querySelectorAll("button")].map((button) => button.textContent).filter((text) => text?.includes("General"));

  it("gives who manages bots their shared instructions and memory, outside any department card", async () => {
    serve(view(), [me(["bots.manage"]), { match: /\/api\/general-context/, method: "GET", body: { text: "Open at nine.", updatedAt: 1, maxBytes: 24_000 } }]);
    await mount();
    expect(offered()).toEqual(["Edit General shared instructions", "Open General memory"]);

    await click([...host.querySelectorAll("button")].find((button) => button.textContent === "Edit General shared instructions")!);
    expect(sent.some((call) => call.path === "/api/general-context")).toBe(true);
    expect(document.body.querySelector("textarea")?.value).toBe("Open at nine.");
  });

  it("shows nothing of it to anyone else", async () => {
    serve(view(), [me([])]);
    await mount();
    expect(offered()).toEqual([]);
  });
});
