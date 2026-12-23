// @vitest-environment happy-dom
// The capability profiles in Settings, for who manages bots: applying one to several bots at once, and adjusting it.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

type Call = { path: string; method: string; body?: Record<string, unknown> };
const fixture = vi.hoisted(() => ({ profiles: [] as unknown[], bots: [] as unknown[], manages: true as boolean | null, refuse: "", calls: [] as unknown[] }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: async (path: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? "GET", body = init?.body ? JSON.parse(init.body) as { off?: string[] } : undefined;
    fixture.calls.push({ path, method, ...(body ? { body } : {}) });
    if (method === "GET") return { profiles: fixture.profiles };
    if (path === fixture.refuse) throw new Error("offline");
    if (path.startsWith("/api/bots/")) return { bot: {} };
    const row = (fixture.profiles as { id: string }[]).find((one) => path.endsWith(`/${one.id}`))!;
    return { profile: { ...row, off: body!.off, altered: true } };
  },
}));
vi.mock("@/state/store-select", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store-select")>(), useStoreDispatch: () => () => undefined,
  useStoreSelector: (read: (state: unknown) => unknown) => read({ bots: fixture.bots, config: {}, instances: [] }),
}));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => fixture.manages }));
const { CapabilityProfilesSettings } = await import("./CapabilityProfilesSettings");

const profile = (id: string, extra: Record<string, unknown> = {}) => ({ id, off: ["pages", "voice"], measured: true, altered: false, bots: [], ...extra });
const bot = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, color: "#888888", ...extra });
let host: HTMLDivElement, root: Root;
const render = async () => { await act(async () => root.render(createElement(CapabilityProfilesSettings))); };
const row = (id: string) => host.querySelector<HTMLElement>(`[data-profile="${id}"]`);
const button = (text: string, within: ParentNode = host) => [...within.querySelectorAll("button")].find((one) => one.textContent === text);
const press = async (target: HTMLElement | null | undefined) => { expect(target, "the button is there").toBeTruthy(); await act(async () => target!.click()); };
const pick = (name: string) => [...host.querySelectorAll<HTMLElement>('[role="checkbox"]')].find((one) => one.textContent!.includes(name));
const changes = () => (fixture.calls as Call[]).filter((call) => call.method !== "GET").map(({ path, body }) => [path, body]);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  Object.assign(fixture, {
    profiles: [profile("support"), profile("analyst"), profile("chief", { measured: false })], refuse: "", manages: true, calls: [],
    bots: [bot("nib", "Nib"), bot("ada", "Ada", { capabilityProfile: "analyst", toolsOn: ["voice"] }), bot("bo", "Bo")],
  });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("which profiles Settings shows", () => {
  it("lists the measured ones only", async () => {
    await render();
    expect([row("support"), row("analyst"), row("chief")].map(Boolean)).toEqual([true, true, false]);
  });

  it("shows nothing, not even a title, while none is measured, and asks nothing for who does not manage bots", async () => {
    fixture.manages = false;
    await render();
    expect(fixture.calls).toEqual([]);
    fixture.manages = true; fixture.profiles = [profile("support", { measured: false })];
    await render();
    expect(fixture.calls, "who manages bots is answered").toHaveLength(1);
    expect(host.textContent).toBe("");
  });

  it("says one not measured is in use, and only offers the way out", async () => {
    fixture.profiles = [profile("chief", { measured: false, bots: [{ id: "bo", name: "Bo", keeps: [] }] })];
    fixture.bots = [bot("bo", "Bo", { capabilityProfile: "chief" })];
    await render();
    expect(row("chief")!.textContent).toContain("Not measured");
    expect([button("Adjust the profile"), button("Choose bots")]).toEqual([undefined, undefined]);
    await press(button("Remove the profile"));
    expect(changes()).toEqual([["/api/bots/bo", { capabilityProfile: null }]]);
  });
});

describe("applying a profile to several bots", () => {
  const applyToBoth = async () => {
    await render();
    await press(button("Choose bots", row("support")!));
    expect(pick("Ada")!.textContent, "what it would replace").toContain("Data analyst");
    await press(pick("Nib")); await press(pick("Ada"));
    expect(changes(), "nothing before the confirmation").toEqual([]);
    await press(button("Apply to 2 bots"));
  };

  it("changes only the chosen ones, keeping their own exceptions", async () => {
    await applyToBoth();
    expect(changes()).toEqual([["/api/bots/nib", { capabilityProfile: "support" }], ["/api/bots/ada", { capabilityProfile: "support" }]]);
    expect(row("support")!.textContent).toContain("new conversations");
  });

  it("undoes it for all, each back to the profile and exceptions it had", async () => {
    await applyToBoth();
    fixture.calls = [];
    await press(button("Undo"));
    expect(changes()).toEqual([["/api/bots/nib", { capabilityProfile: null }], ["/api/bots/ada", { capabilityProfile: "analyst", toolsOn: ["voice"] }]]);
  });

  it("names the bot that could not change, and undoes only the others", async () => {
    fixture.refuse = "/api/bots/ada";
    await applyToBoth();
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("Ada");
    fixture.calls = [];
    await press(button("Undo"));
    expect(changes()).toEqual([["/api/bots/nib", { capabilityProfile: null }]]);
  });

  it("suggests the browser off for those that have it, and changes it only on the click", async () => {
    fixture.profiles = [profile("support", { suggests: { browser: false } })];
    fixture.bots = [bot("nib", "Nib"), bot("ada", "Ada", { browser: false, capabilityProfile: "analyst" })];
    await applyToBoth();
    expect(changes().some(([, body]) => "browser" in (body as object))).toBe(false);
    fixture.calls = [];
    await press(button("Turn off the browser"));
    expect(changes()).toEqual([["/api/bots/nib", { browser: false }]]);
    expect(row("support")!.textContent).toContain("Browser turned off.");
    fixture.calls = [];
    await press(button("Undo"));
    expect(changes(), "the browser comes back with it").toEqual([["/api/bots/nib", { capabilityProfile: null, browser: true }], ["/api/bots/ada", { capabilityProfile: "analyst" }]]);
  });
});

describe("adjusting a profile from Settings", () => {
  it("says how many bots it reaches and what each keeps, and saves at each switch", async () => {
    fixture.profiles = [profile("support", { bots: [{ id: "nib", name: "Nib", keeps: ["voice"] }, { id: "bo", name: "Bo", keeps: [] }] })];
    await render();
    await press(button("Adjust the profile"));
    expect(host.textContent).toContain("Applies to 2 bots, in new conversations");
    expect(host.textContent).toContain("Nib keeps Voice");
    await press(host.querySelector<HTMLElement>('[data-profile-capability="pages"] [role="switch"]'));
    expect(changes()).toEqual([["/api/capability-profiles/support", { off: ["voice"] }]]);
    expect(button("Undo")).toBeTruthy();
  });

  it("says what its bots lose with each one off", async () => {
    await render();
    await press(button("Adjust the profile", row("support")!));
    expect(host.querySelector('[data-profile-capability="pages"]')!.textContent).toContain("The bot reads data but can't publish it as a page.");
    expect(host.querySelector('[data-profile-capability="files"]')!.textContent, "before it is turned off").toContain("can't run commands");
  });

  it("does not claim a bot while the profile has none", async () => {
    await render();
    await press(button("Adjust the profile", row("support")!));
    expect(host.textContent).toContain("No bot uses it yet");
  });
});
