// @vitest-environment happy-dom
// Settings → Security → the agents' internet access (2026-12-14-28), against simulated answers of the contracts:
// GET and PUT /api/agent-network ({ mode, destinations }) and GET /api/agent-network/destinations
// ({ destinations, next? }, by ?limit&cursor). Who holds agents.network sees it; who holds only security.manage does not.
import { createElement, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../../../shared/identity/permissions";
import { SettingsLook } from "@/components/SettingsPrimitives";
import { setLocale } from "@/lib/i18n";
import { setTeamPeople } from "@/state/team-people";
import { buttonText, settle, typeInto } from "@/testing/identity-dom";
import { SecurityPage } from "../pages/SecurityPage";
import { fullContext } from "../settings-index";
import { SettingsShellContext, type SettingsShell } from "../settings-shell";

const identity = vi.hoisted(() => ({ held: [] as string[] }));
vi.mock("@/identity/use-identity", async (original) => {
  const state = () => ({ status: "server", me: { person: { id: "u1", email: "ada@acme.test", name: "Ada" }, permissions: identity.held } });
  return { ...await original<typeof import("@/identity/use-identity")>(), useIdentity: () => { useState(null); return state(); }, currentIdentity: state };
});
vi.mock("@/state/store-select", async (original) => ({
  ...await original<typeof import("@/state/store-select")>(),
  useStoreSelector: (select: (state: unknown) => unknown) => select({ bots: [{ id: "payroll", name: "Payroll" }] }),
}));

interface Call { method: string; path: string; body: unknown }
type Answer = { status?: number; body?: unknown } | Promise<{ status?: number; body?: unknown }>;
type Handler = (call: Call) => Answer | undefined;

let calls: Call[];
let handlers: Handler[];
function serve(...next: Handler[]) { handlers = next; }
const answer = (status: number, body: unknown) => ({ status, body });

const ADA = { key: "p_AdaZyXwVuTsRqPoNmLkJiH", email: "ada@acme.test", name: "Ada", role: "member" };
const POLICY_FREE = { mode: "free", destinations: [] };
const POLICY_LIST = { mode: "allowlist", destinations: ["api.example.test", "*.cdn.example.test"] };
const REACHED = {
  destinations: [
    { host: "api.example.test", port: 443, bot: "payroll", person: ADA.key, count: 3, lastAt: "2026-12-14T10:00:00.000Z" },
    { host: "files.example.test", port: 8443, bot: "hidden", person: "p_GoneZyXwVuTsRqPoNmLkJ", count: 1, lastAt: "2026-12-13T09:00:00.000Z" },
  ],
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  calls = [];
  handlers = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const call = { method: init?.method ?? "GET", path: String(input), body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined };
    calls.push(call);
    let hit: Answer | undefined;
    for (const handler of handlers) { hit = handler(call); if (hit) break; }
    const { status = 200, body = {} } = await (hit ?? { status: 404, body: {} });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }));
  setTeamPeople({ people: [ADA], me: ADA, admin: true, needsYou: [], perPerson: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); document.body.innerHTML = ""; vi.unstubAllGlobals(); setTeamPeople(null); });

const policyGet = (body: unknown = POLICY_FREE, status = 200): Handler => (call) => call.method === "GET" && call.path === "/api/agent-network" ? answer(status, body) : undefined;
const reachedGet = (body: unknown = REACHED, status = 200): Handler => (call) => call.method === "GET" && call.path.startsWith("/api/agent-network/destinations") ? answer(status, body) : undefined;
/** PUT answers with what was sent, as the saved policy. */
const policyPut: Handler = (call) => call.method === "PUT" && call.path === "/api/agent-network" ? answer(200, call.body) : undefined;

async function mount(held: Permission[]) {
  identity.held = held;
  const shell = { ctx: fullContext({ desktop: false, here: false, can: (permission: Permission) => held.includes(permission) }), place: { name: "Acme" }, page: "security", anchor: null, go: () => {} } as unknown as SettingsShell;
  flushSync(() => root.render(createElement(SettingsShellContext.Provider, { value: shell }, createElement(SettingsLook.Provider, { value: true }, createElement(SecurityPage)))));
  await settle();
}
const section = () => host.querySelector<HTMLElement>("[data-settings-block='agent-network']");
const radio = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((button) => button.textContent === label)!;
const destinationField = () => host.querySelector<HTMLInputElement>("[data-agent-network-add] input")!;
const click = async (button: HTMLElement | null | undefined) => { flushSync(() => button!.click()); await settle(); };
const submitAdd = async (text: string) => { typeInto(destinationField(), text); flushSync(() => host.querySelector<HTMLFormElement>("[data-agent-network-add]")!.requestSubmit()); await settle(); };
const puts = () => calls.filter((call) => call.method === "PUT");

describe("who sees the agents' internet access", () => {
  it("shows it to who holds agents.network, and only it", async () => {
    serve(policyGet(), reachedGet());
    await mount(["agents.network"]);
    expect(section()?.textContent).toContain("Agents' internet access");
    expect(calls.some((call) => call.path.startsWith("/api/identity/"))).toBe(false);
    expect(host.textContent).not.toContain("Mail server");
  });

  it("is not there for who holds only security.manage, and is never read", async () => {
    serve((call) => call.path === "/api/identity/policy" ? answer(200, { inviteDomain: null }) : undefined,
      (call) => call.path === "/api/identity/smtp" ? answer(200, { configured: false, source: "settings", settings: null, lastSentAt: null, lastError: null }) : undefined);
    await mount(["security.manage"]);
    expect(section()).toBeNull();
    expect(calls.some((call) => call.path.startsWith("/api/agent-network"))).toBe(false);
  });
});

describe("the policy", () => {
  it("says that internal, private and metadata networks never open", async () => {
    serve(policyGet(), reachedGet());
    await mount(["agents.network"]);
    expect(section()?.textContent).toContain("Internal networks, private addresses and cloud metadata never open");
  });

  it("says it is loading while the policy is on its way, in the space it will take", async () => {
    let release!: () => void;
    serve((call) => call.path === "/api/agent-network" ? new Promise((resolve) => { release = () => resolve(answer(200, POLICY_FREE)); }) : undefined, reachedGet());
    await mount(["agents.network"]);
    expect(section()?.querySelector("[role=status]")?.textContent).toContain("Loading");
    release();
    await settle();
    expect(radio("Free").getAttribute("aria-checked")).toBe("true");
  });

  it("says when it could not be read, and reads it again on Try again", async () => {
    serve(policyGet({ error: "boom" }, 500));
    await mount(["agents.network"]);
    expect(section()?.textContent).toContain("Couldn't read the agents' internet access");
    serve(policyGet(), reachedGet());
    await click(buttonText(section()!, "Try again"));
    expect(radio("Free").getAttribute("aria-checked")).toBe("true");
  });

  it("switches to allowed destinations only, saving at once, with Saving… then Saved", async () => {
    let release!: () => void;
    serve(policyGet(), reachedGet(), (call) => call.method === "PUT" ? new Promise((resolve) => { release = () => resolve(answer(200, call.body)); }) : undefined);
    await mount(["agents.network"]);
    await click(radio("Only allowed destinations"));
    expect(puts()[0]?.body).toEqual({ mode: "allowlist", destinations: [] });
    expect(section()?.textContent).toContain("Saving…");
    release();
    await settle();
    expect(section()?.textContent).toContain("Saved");
    expect(radio("Only allowed destinations").getAttribute("aria-checked")).toBe("true");
  });

  it("says that an empty allowlist reaches nothing", async () => {
    serve(policyGet({ mode: "allowlist", destinations: [] }));
    await mount(["agents.network"]);
    expect(section()?.textContent).toContain("No destination is allowed yet: the agents reach nothing on the internet.");
  });

  it("adds a destination, clears the field and shows it in the list", async () => {
    serve(policyGet(POLICY_LIST), policyPut);
    await mount(["agents.network"]);
    await submitAdd("  10.example.test:8443 ");
    expect(puts()[0]?.body).toEqual({ mode: "allowlist", destinations: ["api.example.test", "*.cdn.example.test", "10.example.test:8443"] });
    expect(destinationField().value).toBe("");
    expect(section()?.querySelector("[data-agent-network-destinations]")?.textContent).toContain("10.example.test:8443");
    expect(section()?.textContent).toContain("Saved");
  });

  it("shows the server's refusal of a destination under the field and keeps what was typed", async () => {
    serve(policyGet(POLICY_LIST), (call) => call.method === "PUT"
      ? answer(400, { error: "invalid destination", errorKey: "serverError.agents.invalidDestination", errorParams: { destination: "10.0.0.1" } }) : undefined);
    await mount(["agents.network"]);
    await submitAdd("10.0.0.1");
    const field = destinationField();
    expect(field.value).toBe("10.0.0.1");
    const error = document.getElementById(field.getAttribute("aria-describedby")!.split(" ").find((id) => document.getElementById(id)?.textContent?.includes("10.0.0.1"))!);
    expect(error?.textContent).toContain("10.0.0.1");
    expect(section()?.querySelector("[data-agent-network-destinations]")?.textContent).not.toContain("10.0.0.1");
  });

  it("does not send a destination already on the list", async () => {
    serve(policyGet(POLICY_LIST), policyPut);
    await mount(["agents.network"]);
    await submitAdd("API.example.test");
    expect(puts()).toEqual([]);
    expect(section()?.textContent).toContain("already on the list");
  });

  it("removes a destination by a button named with the whole destination, and keeps the keyboard in the list", async () => {
    serve(policyGet(POLICY_LIST), policyPut);
    await mount(["agents.network"]);
    const remove = section()!.querySelector<HTMLButtonElement>("button[aria-label='Remove api.example.test']");
    expect(remove).not.toBeNull();
    remove!.focus();
    await click(remove);
    expect(puts()[0]?.body).toEqual({ mode: "allowlist", destinations: ["*.cdn.example.test"] });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove *.cdn.example.test");
  });

  it("gives the keyboard to the field once the last destination is gone", async () => {
    serve(policyGet({ mode: "allowlist", destinations: ["api.example.test"] }), policyPut);
    await mount(["agents.network"]);
    await click(section()!.querySelector<HTMLButtonElement>("button[aria-label='Remove api.example.test']"));
    expect(document.activeElement).toBe(destinationField());
  });

  it("shows a refused save in its own words and keeps the saved policy", async () => {
    serve(policyGet(POLICY_LIST), (call) => call.method === "PUT"
      ? answer(403, { error: "forbidden", errorKey: "serverError.identity.forbidden" }) : undefined);
    await mount(["agents.network"]);
    await click(section()!.querySelector<HTMLButtonElement>("button[aria-label='Remove api.example.test']"));
    expect(section()?.querySelector("[data-agent-network-error]")?.textContent).toContain("your account cannot do that");
    expect(section()?.querySelector("[data-agent-network-destinations]")?.textContent).toContain("api.example.test");
  });

  it("names the list for screen readers and gives its controls 44 px on a narrow screen", async () => {
    serve(policyGet(POLICY_LIST), policyPut);
    await mount(["agents.network"]);
    expect(section()?.querySelector("[data-agent-network-destinations] ul")?.getAttribute("aria-label")).toBe("Allowed destinations");
    const remove = section()!.querySelector<HTMLButtonElement>("button[aria-label='Remove api.example.test']")!;
    expect(remove.classList.contains("max-sm:min-h-11")).toBe(true);
    expect(buttonText(section()!, "Add")?.classList.contains("max-sm:min-h-11")).toBe(true);
  });
});

describe("the reached destinations", () => {
  it("lists them in Free, newest first, with the bot, who asked and how many times", async () => {
    serve(policyGet(), reachedGet());
    await mount(["agents.network"]);
    expect(calls.find((call) => call.path.startsWith("/api/agent-network/destinations"))?.path).toBe("/api/agent-network/destinations?limit=50");
    const list = section()!.querySelector("[data-agent-network-reached]")!;
    const rows = [...list.querySelectorAll("li")].map((row) => row.textContent);
    expect(rows[0]).toContain("api.example.test:443");
    expect(rows[0]).toContain("Payroll");
    expect(rows[0]).toContain("Ada");
    expect(rows[0]).toContain("3 times");
    expect(rows[1]).toContain("files.example.test:8443");
    expect(rows[1]).toContain("A bot not on your list");
    expect(rows[1]).toContain("Someone not on the list");
  });

  it("is not there with allowed destinations only, and is never read", async () => {
    serve(policyGet(POLICY_LIST));
    await mount(["agents.network"]);
    expect(section()?.querySelector("[data-agent-network-reached]")).toBeNull();
    expect(calls.some((call) => call.path.startsWith("/api/agent-network/destinations"))).toBe(false);
  });

  it("says when nothing was reached yet", async () => {
    serve(policyGet(), reachedGet({ destinations: [] }));
    await mount(["agents.network"]);
    expect(section()?.querySelector("[data-agent-network-reached]")?.textContent).toContain("No destination reached yet.");
  });

  it("says when they could not be read, and reads them again on Try again", async () => {
    serve(policyGet(), reachedGet({ error: "boom" }, 500));
    await mount(["agents.network"]);
    const reached = () => section()!.querySelector<HTMLElement>("[data-agent-network-reached]")!;
    expect(reached().textContent).toContain("Couldn't read the reached destinations");
    serve(policyGet(), reachedGet());
    await click(buttonText(reached(), "Try again"));
    expect(reached().textContent).toContain("api.example.test:443");
  });

  it("loads more from the cursor and drops Show more at the end", async () => {
    serve(policyGet(), (call) => {
      if (!call.path.startsWith("/api/agent-network/destinations")) return undefined;
      return call.path.includes("cursor=c2")
        ? answer(200, { destinations: [{ host: "old.example.test", port: 443, bot: "payroll", person: null, count: 9, lastAt: "2026-11-01T00:00:00.000Z" }] })
        : answer(200, { ...REACHED, next: "c2" });
    });
    await mount(["agents.network"]);
    const reached = () => section()!.querySelector<HTMLElement>("[data-agent-network-reached]")!;
    const more = buttonText(reached(), "Show more");
    expect(more?.classList.contains("max-sm:min-h-11")).toBe(true);
    await click(more);
    expect(calls.some((call) => call.path === "/api/agent-network/destinations?limit=50&cursor=c2")).toBe(true);
    expect(reached().querySelectorAll("li").length).toBe(3);
    expect(reached().textContent).toContain("old.example.test:443");
    expect(buttonText(reached(), "Show more")).toBeNull();
  });

  it("goes away when the policy turns to allowed destinations only", async () => {
    serve(policyGet(), reachedGet(), policyPut);
    await mount(["agents.network"]);
    expect(section()?.querySelector("[data-agent-network-reached]")).not.toBeNull();
    await click(radio("Only allowed destinations"));
    expect(section()?.querySelector("[data-agent-network-reached]")).toBeNull();
  });
});

describe("in Portuguese", () => {
  it("says the section, the empty list and the fixed blocks in pt-br", async () => {
    setLocale("pt-br");
    serve(policyGet(), reachedGet({ destinations: [] }));
    await mount(["agents.network"]);
    expect(section()?.textContent).toContain("Acesso à internet dos agentes");
    expect(section()?.textContent).toContain("Nenhum destino alcançado ainda.");
    expect(radio("Só destinos permitidos")).toBeTruthy();
    expect(radio("Livre").getAttribute("aria-checked")).toBe("true");
  });
});
