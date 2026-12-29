// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrgUnitView } from "../../../../shared/org";
import { setLocale } from "@/lib/i18n";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
const org = vi.hoisted(() => ({ view: null as unknown }));
vi.mock("@/lib/use-org-view", () => ({ useOrgView: () => org.view }));
import { NewPersonModal } from "./NewPersonModal";

const unit = (id: string, name: string, more: Partial<OrgUnitView> = {}): OrgUnitView => ({ id, parentId: null, name, label: "", defaultLevel: "chat", manages: true, ...more });
const profile = (id: string, name: string, assignable = true) => ({ id, name, kind: "custom", assignable, requiresCode: false, permissions: [], people: 0, updatedAt: 0, editable: false });
const channel = (id: string, name: string, more: object = {}) => ({ id, name, kind: "telegram", on: true, manages: true, own: false, links: [], ...more });

let root: Root, channels: object[], profiles: object[], answers: { status: number; body: object }[], sent: { path: string; body: any }[], onClose: ReturnType<typeof vi.fn<() => void>>, broken: Set<string>;
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async (props: Partial<Parameters<typeof NewPersonModal>[0]> = {}) => { await act(async () => root.render(h(NewPersonModal, { onClose, ...props }))); await settle(); };
const dialog = () => document.querySelector<HTMLElement>("[data-studio-modal]")!;
const labelled = <T extends HTMLElement>(label: string) => {
  const found = [...document.querySelectorAll("label")].find((one) => one.textContent?.startsWith(label));
  const field = found && (found.htmlFor ? document.getElementById(found.htmlFor) : found.querySelector("input"));
  // A select of the app is a button with the real one beside it.
  return ((field?.tagName === "BUTTON" ? field.parentElement!.querySelector("select") : field) ?? null) as T | null;
};
const type = async (label: string, value: string) => {
  const field = labelled<HTMLInputElement | HTMLSelectElement>(label)!, proto = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value); field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })); });
};
const options = (label: string) => [...labelled<HTMLSelectElement>(label)!.options].map((one) => one.textContent!.trim());
const press = async (name: string) => { const all = [...document.querySelectorAll<HTMLButtonElement>("button")].filter((one) => !one.closest("[hidden]")); await act(async () => all.find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name)!.click()); await settle(); };
const errorOf = (label: string) => { const field = labelled(label)!; return (field.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(""); };

beforeEach(() => {
  setLocale("en");
  org.view = { version: 1, structure: true, reach: "open", units: [unit("buy", "Buying"), unit("desk", "Desk", { parentId: "buy" }), unit("law", "Legal", { manages: false })] };
  channels = [channel("tg", "Front desk"), channel("off", "Stopped", { on: false }), channel("seen", "Only seen", { manages: false }), channel("own", "Mine", { own: true })];
  profiles = [profile("admin", "Administrator", false), profile("member", "Member"), profile("guest", "Guest")];
  answers = []; sent = []; broken = new Set(); onClose = vi.fn<() => void>();
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (init?.method === "POST") {
      sent.push({ path, body: JSON.parse(String(init.body)) });
      if (path === "/api/identity/reauth") return reply({ status: "done" });
      const { status, body } = answers.shift() ?? { status: 200, body: { id: "p1" } };
      return reply(body, status);
    }
    if (broken.has(path)) return reply({ error: "no" }, 500);
    return path === "/api/identity/profiles" ? reply({ profiles }) : path === "/api/messengers" ? reply({ channels, policy: "allow" }) : reply({}, 404);
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("what may be asked", () => {
  it("is the profiles, the groups and the channels that whoever invites may give", async () => {
    await draw();
    expect(options("Profile")).toEqual(["Member", "Guest"]);
    expect(options("Group")).toEqual(["No group", "Buying", "Desk"]);
    expect(labelled("Front desk")).toBeTruthy();
    for (const name of ["Stopped", "Only seen", "Mine"]) expect(labelled(name), name).toBeNull();
  });

  it("comes with the group it was opened from, and with the one bots and event conversations it opens said", async () => {
    await draw({ unit: "desk" });
    expect(labelled<HTMLSelectElement>("Group")!.value).toBe("desk");
    expect(dialog().textContent).toMatch(/use the bots of Desk and read its event conversations/);
    await type("Group", "");
    expect(dialog().textContent).not.toContain("event conversations");
    expect(labelled("Role")).toBeNull();
  });

  it("does not come with a group they do not manage", async () => {
    await draw({ unit: "law" });
    expect(labelled<HTMLSelectElement>("Group")!.value).toBe("");
  });

  it("has the responsible only for who arranges the structure", async () => {
    await draw({ unit: "buy" });
    expect(options("Role")).toEqual(["Member", "Responsible"]);
    org.view = { ...org.view as object, structure: false };
    await draw({ unit: "buy" });
    expect(options("Role")).toEqual(["Member"]);
  });

  it("has the web marked and fixed, with why; and no channels at all when there is none to give", async () => {
    await draw();
    const web = labelled<HTMLInputElement>("Web")!;
    expect([web.checked, web.disabled]).toEqual([true, true]);
    expect(dialog().textContent).toContain("Everyone uses DmzBot on the web");
    channels = channels.slice(1);
    await act(async () => root.unmount()); root = createRoot(document.body.appendChild(document.createElement("div")));
    await draw();
    expect(labelled("Web")).toBeNull();
    expect(dialog().textContent).not.toContain("Channels");
  });

  it("is not sent blind: what could not be read says so and can be read again", async () => {
    broken.add("/api/identity/profiles");
    await draw(); await type("Email", "new@acme.test");
    expect(dialog().querySelector("[role=alert]")).toBeTruthy();
    expect([...dialog().querySelectorAll("button")].find((one) => one.textContent === "Send the invite")!.disabled).toBe(true);
    await press("Send the invite");
    expect(sent).toEqual([]);
    broken.clear();
    await press("Try again");
    expect(options("Profile")).toEqual(["Member", "Guest"]);
  });
});

describe("sending", () => {
  const fill = async () => { await draw({ unit: "buy" }); await type("Email", " new@acme.test "); await type("Role", "responsible"); await act(async () => labelled<HTMLInputElement>("Front desk")!.click()); };

  it("says who comes in, where, as what and by which channels, and asks for exactly that", async () => {
    await fill();
    expect(dialog().querySelector("[data-new-person-summary]")!.textContent).toMatch(/new@acme\.test.*Member.*Buying.*Responsible.*Front desk/s);
    await press("Send the invite");
    expect(sent).toEqual([{ path: "/api/identity/invites", body: { email: "new@acme.test", profileId: "member", arrival: { unit: "buy", role: "responsible", channels: ["tg"] } } }]);
    expect(dialog().querySelector("[role=status]")!.textContent).toContain("new@acme.test");
    await press("Done");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("with nothing more asked says so, so an earlier invitation's request does not stay", async () => {
    await draw(); await type("Email", "new@acme.test"); await press("Send the invite");
    expect(sent[0]!.body.arrival).toBeNull();
  });

  it("asks for the password and sends once more, with everything typed still there", async () => {
    await fill();
    const again = { status: 401, body: { error: "Password", code: "reauth_required" } };
    answers = [again, { status: 200, body: { id: "p1" } }];
    await press("Send the invite");
    expect(labelled<HTMLInputElement>("Email")!.value.trim()).toBe("new@acme.test");
    await type("Password", "a long password"); await press("Confirm");
    expect(sent.map(({ path }) => path)).toEqual(["/api/identity/invites", "/api/identity/reauth", "/api/identity/invites"]);
    expect(sent[2]!.body).toEqual(sent[0]!.body);
    expect(dialog().querySelector("[role=status]")).toBeTruthy();
  });

  it("shows the link when the e-mail did not go", async () => {
    answers = [{ status: 200, body: { id: "p1", link: "https://dmz.test/convite#abc" } }];
    await fill(); await press("Send the invite");
    expect(dialog().querySelector("[data-mailed-link]")!.textContent).toContain("https://dmz.test/convite#abc");
  });

  it("puts a refusal by the field that caused it, and drops it when that field changes", async () => {
    await fill();
    for (const [body, field] of [
      [{ errorKey: "serverError.identity.domain", error: "Other domain" }, "Email"], [{ errorKey: "serverError.identity.grant", error: "Not that profile" }, "Profile"],
      [{ errorKey: "serverError.identity.arrivalDenied", reason: "unit", error: "Not that group" }, "Group"], [{ errorKey: "serverError.identity.arrivalDenied", reason: "role", error: "Not that role" }, "Role"],
    ] as const) {
      answers = [{ status: 403, body }];
      await press("Send the invite");
      expect(errorOf(field), field).not.toBe("");
      expect(dialog().querySelectorAll("[role=alert]"), field).toHaveLength(1);
    }
    answers = [{ status: 404, body: { errorKey: "serverError.identity.arrivalMissing", reason: "channels", error: "Gone" } }];
    await press("Send the invite");
    expect(document.querySelector("fieldset")!.querySelector("[role=alert]")).toBeTruthy();
    await act(async () => labelled<HTMLInputElement>("Front desk")!.click());
    expect(dialog().querySelector("[role=alert]")).toBeNull();
  });

  it("offers to open the person whose e-mail it already is, when they are on the map", async () => {
    const open = vi.fn();
    await draw({ personOf: (email) => (email === "ana@acme.test" ? open : undefined) });
    for (const [email, offered] of [["other@acme.test", false], ["ana@acme.test", true]] as const) {
      answers = [{ status: 409, body: { errorKey: "serverError.identity.exists", error: "Taken" } }];
      await type("Email", email); await press("Send the invite");
      expect([...dialog().querySelectorAll("button")].some((one) => one.textContent === "Open this person"), email).toBe(offered);
    }
    await press("Open this person");
    expect([open, onClose].map((one) => one.mock.calls.length)).toEqual([1, 1]);
  });
});

describe("closing", () => {
  it("is at once with nothing typed, and asks first with something", async () => {
    await draw({ unit: "buy" }); await press("Close");
    expect(onClose).toHaveBeenCalledOnce();
    await type("Email", "new@acme.test"); await press("Close");
    expect(onClose).toHaveBeenCalledOnce();
    await press("Keep writing");
    expect(labelled<HTMLInputElement>("Email")!.value).toBe("new@acme.test");
    await press("Close"); await press("Discard");
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
