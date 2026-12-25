// @vitest-environment happy-dom
// Settings → Audit in server mode: what was recorded as sentences, newest first, narrowed by person, type and period.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsLook } from "@/components/SettingsPrimitives";
import { setLocale } from "@/lib/i18n";
import { buttonText, scriptFetch, settle, typeInto } from "@/testing/identity-dom";
import type { AuditEvent } from "../../shared/identity/types";
import { ADDRESS_USES } from "../../shared/internal-addresses";
import { IdentityAudit } from "./IdentityAudit";

let host: HTMLDivElement;
let root: Root;
const line = (seq: number, over: Partial<AuditEvent> = {}): AuditEvent => ({
  seq, at: Date.parse("2026-03-04T05:06:07Z"), actor: "p1", actorName: "Ada Synthetic", event: "password.changed", target: "p1", targetName: "Ada Synthetic", ipPrefix: "203.0.113", details: {}, ...over,
});
const PEOPLE = { match: "/api/identity/audit/people", body: { people: [{ id: "p1", name: "Ada Synthetic" }, { id: "p2", name: "Bo Synthetic" }] } };
const mount = async () => { flushSync(() => root.render(createElement(SettingsLook.Provider, { value: true }, createElement(IdentityAudit)))); await settle(); };
const choose = async (label: string, value: string) => {
  const select = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
  flushSync(() => { set.call(select, value); select.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle();
};
const pages = (sent: { path: string }[]) => sent.map((one) => one.path).filter((path) => path.startsWith("/api/identity/audit?"));

beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); document.body.innerHTML = ""; vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("the identity events", () => {
  it("lists them as sentences with the address prefix", async () => {
    scriptFetch([PEOPLE, { match: /\/api\/identity\/audit\?/, body: { events: [line(2), line(1, { actor: "system", actorName: null, event: "code.sent", ipPrefix: null })], nextBefore: null } }]);
    await mount();
    expect(host.textContent).toContain("Ada Synthetic changed their password");
    expect(host.textContent).toContain("Code sent to Ada Synthetic");
    expect(host.textContent).not.toContain("password.changed");
    expect(host.textContent).toContain("203.0.113");
    expect(buttonText(host, "Show older")).toBeNull();
  });

  it("opens a line's details where it is", async () => {
    scriptFetch([PEOPLE, { match: /\/api\/identity\/audit\?/, body: { events: [line(1, { event: "profile.changed", targetName: null, details: { added: "usage.manage", removed: "", requiresCode: true } })], nextBefore: null } }]);
    await mount();
    const toggle = buttonText(host, "Details")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    flushSync(() => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(host.textContent).toContain("Usage and limits");
  });

  it("names what a group line changed, in words", async () => {
    scriptFetch([PEOPLE, { match: /\/api\/identity\/audit\?/, body: { events: [line(1, { event: "org.unit-changed", target: "u1", details: { name: "South", previousName: "Sul", label: "Store", level: "view", parent: "u2", unit: "u1", role: "responsible" } })], nextBefore: null } }]);
    await mount();
    flushSync(() => buttonText(host, "Details")!.click());
    const shown = [...host.querySelectorAll("dl dt, dl dd")].map((node) => node.textContent);
    expect(shown).toEqual(["Name", "South", "Previous name", "Sul", "Label", "Store", "Level", "Can view", "Parent group id", "u2", "Group id", "u1", "Role", "Responsible"]);
  });

  it("names which list of internal addresses changed", async () => {
    const events = ADDRESS_USES.map((use, index) => line(index + 1, { event: "agents.address-added", targetName: null, details: { list: use } }));
    scriptFetch([PEOPLE, { match: /\/api\/identity\/audit\?/, body: { events, nextBefore: null } }]);
    await mount();
    for (const toggle of [...host.querySelectorAll("button")].filter((button) => button.textContent === "Details")) flushSync(() => toggle.click());
    const shown = [...host.querySelectorAll("dl dd")].map((node) => node.textContent);
    expect(shown).toEqual(["Apps", "Sites for the bots' browser", "Data", "MCP servers", "Channel polling", "AI providers"]);
  });

  it("asks for the next page with the cursor only while there is one", async () => {
    const { sent } = scriptFetch([
      PEOPLE,
      { match: /before=2/, body: { events: [line(1)], nextBefore: null } },
      { match: /\/api\/identity\/audit\?/, body: { events: [line(3), line(2)], nextBefore: 2 } },
    ]);
    await mount();
    flushSync(() => buttonText(host, "Show older")!.click());
    await settle();
    expect(pages(sent)).toEqual(["/api/identity/audit?limit=50", "/api/identity/audit?limit=50&before=2"]);
    expect(host.querySelectorAll("li").length).toBe(3);
    expect(buttonText(host, "Show older")).toBeNull();
  });

  it("asks again from the start when a filter changes, with the filters in the request", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-03-10T00:00:00Z"));
    const { sent } = scriptFetch([
      PEOPLE,
      { match: /person=p2/, body: { events: [line(9, { actorName: "Bo Synthetic" })], nextBefore: null } },
      { match: /\/api\/identity\/audit\?/, body: { events: [line(3), line(2)], nextBefore: 2 } },
    ]);
    await mount();
    await choose("Person", "p2");
    expect(pages(sent).at(-1)).toBe("/api/identity/audit?limit=50&person=p2");
    expect(host.querySelectorAll("li").length).toBe(1);
    await choose("Type", "profiles");
    expect(pages(sent).at(-1)).toBe("/api/identity/audit?limit=50&person=p2&type=profiles");
    await choose("Period", "7");
    expect(pages(sent).at(-1)).toBe(`/api/identity/audit?limit=50&person=p2&type=profiles&from=${Date.parse("2026-03-03T00:00:00Z")}`);
  });

  it("narrows to a range of days, whole days at both ends", async () => {
    const { sent } = scriptFetch([PEOPLE, { match: /\/api\/identity\/audit\?/, body: { events: [], nextBefore: null } }]);
    await mount();
    await choose("Period", "range");
    typeInto(host.querySelector<HTMLInputElement>('input[aria-label="From"]')!, "2026-03-01");
    typeInto(host.querySelector<HTMLInputElement>('input[aria-label="To"]')!, "2026-03-02");
    await settle();
    const from = new Date(2026, 2, 1).getTime();
    const to = new Date(2026, 2, 3).getTime() - 1;
    expect(pages(sent).at(-1)).toBe(`/api/identity/audit?limit=50&from=${from}&to=${to}`);
    expect(host.textContent).toContain("Nothing matches these filters.");
  });

  it("offers no export of the events", async () => {
    scriptFetch([PEOPLE, { match: /\/api\/identity\/audit\?/, body: { events: [line(1)], nextBefore: null } }]);
    await mount();
    expect(host.textContent).not.toContain("CSV");
    expect(buttonText(host, "Export CSV")).toBeNull();
  });

  it("offers to try again when the list does not load", async () => {
    let fail = true;
    scriptFetch([PEOPLE]);
    const base = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input).startsWith("/api/identity/audit?")) {
        const status = fail ? 500 : 200;
        fail = false;
        return new Response(JSON.stringify(status === 200 ? { events: [line(1)], nextBefore: null } : { error: "boom" }), { status });
      }
      return base(input, init);
    }));
    await mount();
    flushSync(() => buttonText(host, "Try again")!.click());
    await settle();
    expect(host.textContent).toContain("Ada Synthetic changed their password");
  });

  it("says so when there is nothing yet", async () => {
    scriptFetch([PEOPLE, { match: /\/api\/identity\/audit\?/, body: { events: [], nextBefore: null } }]);
    await mount();
    expect(host.textContent).toContain("No identity events yet.");
  });
});
