// @vitest-environment happy-dom
// The Capabilities card of a bot with a profile: what the profile turns off, what this bot keeps, and, for who manages
// bots, choosing and adjusting the profile.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { menuOptions, openSelect, pickOption, selectTrigger } from "@/testing/select";
import type { BotCapabilities, BotCapability } from "../../../shared/bot-capabilities";

type Row = { id: string; off: string[]; original: string[]; measured: boolean; altered: boolean; suggests?: { browser: false }; bots: { id: string; name: string; keeps: string[] }[] };
const fixture = vi.hoisted(() => ({ answer: null as unknown, profiles: [] as unknown[], refuse: false, manages: true as boolean | null, calls: [] as { path: string; method: string; body?: unknown }[] }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: async (path: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? "GET", body = init?.body ? JSON.parse(init.body) as { off: string[] | null } : undefined;
    fixture.calls.push({ path, method, ...(body ? { body } : {}) });
    if (path.endsWith("/capabilities")) { if (!fixture.answer) throw new Error("offline"); return fixture.answer; }
    if (method === "GET" && !fixture.profiles) throw new Error("offline");
    if (method === "GET") return { profiles: fixture.profiles };
    if (fixture.refuse) throw new Error("offline");
    const row = (fixture.profiles as Row[]).find((one) => path.endsWith(`/${one.id}`))!;
    return { profile: { ...row, off: body!.off ?? row.original, altered: body!.off !== null } };
  },
}));
vi.mock("@/lib/interface-mode", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/interface-mode")>(), useAdvancedMode: () => false }));
vi.mock("@/state/store-select", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store-select")>(), useStoreDispatch: () => () => undefined,
  useStoreSelector: (read: (state: unknown) => unknown) => read({ config: { toolGroups: ["pages"], treg: { configured: true } } }),
}));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => fixture.manages }));
const { CapabilitiesCard, capabilitiesOffCount } = await import("./CapabilitiesCard");

const line = (id: BotCapability["id"], extra: Partial<BotCapability> = {}): BotCapability => ({ id, on: true, tokens: 800, calls: 0, refused: 0, ...extra });
const answer = (off: BotCapability["id"][] = ["pages", "voice"]): BotCapabilities => ({
  capabilities: [line("memory"), line("research"), line("automations"), line("pages"), line("voice")], mcpCalls: {}, profile: { id: "support", off },
});
const profile = (id: string, extra: Partial<Row> = {}): Row => ({ id, off: ["pages", "voice"], original: ["pages", "voice"], measured: true, altered: false, bots: [], ...extra });
const patch = vi.fn();
let host: HTMLDivElement, root: Root;
const render = async (bot: Partial<Bot> = {}) => { await act(async () => root.render(createElement(CapabilitiesCard, { bot: { id: "nib", name: "Nib", ...bot } as Bot, patch }))); };
const row = (id: string) => host.querySelector<HTMLElement>(`[data-capability="${id}"]`)!;
const toggle = (id: string) => row(id).querySelector<HTMLButtonElement>('[role="switch"]')!;
const on = (id: string) => toggle(id).getAttribute("aria-checked") === "true";
const picker = () => host.querySelector<HTMLElement>("[data-capability-profile]");
const button = (text: string) => [...host.querySelectorAll("button")].find((one) => one.textContent === text);
const tied = { capabilityProfile: "support" } as const;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  Object.assign(fixture, { answer: answer(), profiles: [], refuse: false, manages: false, calls: [] });
  patch.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("the switches of a bot with a profile", () => {
  it("shows what the profile turns off, and who did it", async () => {
    await render({ ...tied, toolsOff: ["voice"] });
    expect([on("pages"), on("voice"), on("automations")]).toEqual([false, false, true]);
    expect(row("pages").textContent).toContain("Turned off by this bot's profile");
    expect(row("voice").textContent, "the bot's own switch comes first").not.toContain("profile");
  });

  it("keeps one on as this bot's exception, and gives it back to the profile", async () => {
    await render(tied);
    await act(async () => toggle("pages").click());
    expect(patch).toHaveBeenLastCalledWith({ toolsOn: ["pages"] });
    await render({ ...tied, toolsOn: ["pages"] });
    expect(on("pages"), "at the click, without asking the server again").toBe(true);
    expect(row("pages").textContent).toContain("Kept on for this bot");
    await act(async () => toggle("pages").click());
    expect(patch).toHaveBeenLastCalledWith({ toolsOn: [] });
  });

  it("clears both when the bot and its profile have it off, and leaves the profile alone for the others", async () => {
    await render({ ...tied, toolsOff: ["voice"] });
    await act(async () => toggle("voice").click());
    expect(patch).toHaveBeenLastCalledWith({ toolsOff: [], toolsOn: ["voice"] });
    await act(async () => toggle("automations").click());
    expect(patch).toHaveBeenLastCalledWith({ toolsOff: ["voice", "automations"] });
  });

  it("puts the research permission above the profile", async () => {
    fixture.answer = answer(["research"]);
    await render({ ...tied, xResearch: false, toolsOn: ["research"] });
    expect([on("research"), toggle("research").disabled], "an exception gives no permission").toEqual([false, true]);
    fixture.manages = true;
    await render({ ...tied, xResearch: false });
    await act(async () => toggle("research").click());
    expect(patch).toHaveBeenLastCalledWith({ xResearch: true, toolsOn: ["research"] });
    await render({ ...tied, toolsOn: ["research"] });
    await act(async () => toggle("research").click());
    expect(patch).toHaveBeenLastCalledWith({ xResearch: false });
  });

  it("vouches only for Memory while the profile cannot be read", async () => {
    fixture.answer = null;
    await render(tied);
    expect([...host.querySelectorAll("[data-capability]")].map((one) => one.getAttribute("data-capability"))).toEqual(["memory"]);
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
  });

  it("counts them", () => {
    expect(capabilitiesOffCount({ toolsOff: ["voice"], toolsOn: ["pages"] }, ["pages", "voice", "images"])).toBe(2);
    expect(capabilitiesOffCount({ toolsOff: ["voice"] })).toBe(1);
    expect(capabilitiesOffCount({ toolsOff: ["web"] }, ["pages", "files"], "claudeAgent"), "Claude's own tools").toBe(3);
    expect(capabilitiesOffCount({ toolsOff: ["web"] }, ["pages", "files"], "codex"), "no other AI has them").toBe(1);
  });
});

describe("choosing the profile", () => {
  beforeEach(() => { fixture.manages = true; });

  it("is for who manages bots, and asks nothing for anyone else", async () => {
    fixture.profiles = [profile("support")];
    fixture.manages = false;
    await render(tied);
    expect(picker()).toBeNull();
    expect(fixture.calls.map(({ path }) => path)).toEqual(["/api/bots/nib/capabilities"]);
  });

  it("offers no profile that was not measured", async () => {
    fixture.profiles = [profile("support", { measured: false }), profile("analyst", { measured: false })];
    await render();
    expect(picker()).toBeNull();
    fixture.profiles = [profile("support"), profile("analyst", { measured: false })];
    await act(async () => root.unmount()); root = createRoot(host);
    await render();
    await openSelect(picker()!);
    expect(menuOptions().map((one) => one.textContent)).toEqual(["No profile", "Customer support"]);
  });

  it("names an unmeasured one on its own bot only, with the way out and not in a list", async () => {
    fixture.profiles = [profile("support", { measured: false }), profile("analyst")];
    await render({ ...tied, toolsOn: ["pages"] });
    expect(picker()!.textContent).toContain("Customer support · Not measured");
    expect([selectTrigger(picker()), button("Adjust the profile")]).toEqual([null, undefined]);
    await act(async () => button("Remove the profile")!.click());
    expect(patch).toHaveBeenLastCalledWith({ capabilityProfile: null, toolsOn: [] });
    await render();
    await openSelect(picker()!);
    expect(menuOptions().map((one) => one.textContent)).toEqual(["No profile", "Data analyst"]);
  });

  it("takes the bot off its profile with its exceptions", async () => {
    fixture.profiles = [profile("support")];
    await render({ ...tied, toolsOn: ["pages"] });
    await pickOption(picker()!, "");
    expect(patch).toHaveBeenLastCalledWith({ capabilityProfile: null, toolsOn: [] });
  });

  it("says the profiles could not be read on a bot that has one, with a way to try again", async () => {
    fixture.profiles = null as unknown as unknown[];
    await render(tied);
    expect(picker()!.textContent).toContain("Couldn't load the profiles");
    expect(on("pages"), "the bot's own answer still has its list").toBe(false);
    fixture.profiles = [profile("support")];
    await act(async () => button("Try again")!.click());
    expect(selectTrigger(picker())).not.toBeNull();
  });

  it("shows the new profile's switches at once and keeps the exceptions", async () => {
    fixture.profiles = [profile("support"), profile("analyst", { off: ["automations"], original: ["automations"] })];
    await render({ ...tied, toolsOn: ["pages"] });
    await pickOption(picker()!, "analyst");
    expect(patch).toHaveBeenLastCalledWith({ capabilityProfile: "analyst" });
    await render({ capabilityProfile: "analyst", toolsOn: ["pages"] });
    expect([on("automations"), on("pages"), on("voice")]).toEqual([false, true, true]);
  });

  it("suggests turning the browser off, and does it only when told", async () => {
    fixture.profiles = [profile("support", { suggests: { browser: false } })];
    await render({ browser: true });
    expect(button("Turn off the browser")).toBeUndefined();
    await pickOption(picker()!, "support");
    expect(patch.mock.calls).toEqual([[{ capabilityProfile: "support" }]]);
    await render({ ...tied, browser: true });
    await act(async () => button("Turn off the browser")!.click());
    expect(patch).toHaveBeenLastCalledWith({ browser: false });
    await render({ ...tied, browser: false });
    expect(button("Turn off the browser")).toBeUndefined();
  });
});

describe("adjusting the profile", () => {
  const open = async () => { await act(async () => button("Adjust the profile")!.click()); };
  const adjust = (id: string) => host.querySelector<HTMLButtonElement>(`[data-profile-capability="${id}"] [role="switch"]`)!;
  beforeEach(() => {
    fixture.manages = true;
    fixture.profiles = [profile("support", { bots: [{ id: "nib", name: "Nib", keeps: [] }, { id: "dot", name: "Dot", keeps: ["voice"] }] })];
  });

  it("changes it for all its bots, says how many, and marks it as altered", async () => {
    await render(tied);
    expect(button("Adjust the profile")!.getAttribute("aria-expanded")).toBe("false");
    await open();
    expect(picker()!.textContent).toContain("2 bots");
    expect(picker()!.textContent, "what another bot keeps").toContain("Dot keeps Voice");
    expect(adjust("pages").getAttribute("aria-checked")).toBe("false");
    await act(async () => adjust("pages").click());
    expect(fixture.calls.at(-1)).toEqual({ path: "/api/capability-profiles/support", method: "PATCH", body: { off: ["voice"] } });
    expect(patch, "the bot itself did not change").not.toHaveBeenCalled();
    expect(on("pages")).toBe(true);
    expect(picker()!.textContent).toContain("Altered, not measured");
  });

  it("undoes the last change for all its bots", async () => {
    await render(tied);
    await open();
    expect(button("Undo")).toBeUndefined();
    await act(async () => adjust("pages").click());
    await act(async () => button("Undo")!.click());
    expect(fixture.calls.at(-1)).toEqual({ path: "/api/capability-profiles/support", method: "PATCH", body: { off: ["pages", "voice"] } });
    expect([on("pages"), button("Undo")]).toEqual([false, undefined]);
  });

  it("goes back to the original list", async () => {
    fixture.profiles = [profile("support", { off: ["voice"], altered: true })];
    await render(tied);
    await open();
    await act(async () => button("Restore the original")!.click());
    expect(fixture.calls.at(-1)).toMatchObject({ method: "PATCH", body: { off: null } });
    expect(on("pages")).toBe(false);
    expect(picker()!.textContent).not.toContain("Altered");
    expect(button("Restore the original")).toBeUndefined();
  });

  it("keeps the keyboard's place when the button used goes away", async () => {
    fixture.profiles = [profile("support", { suggests: { browser: false } })];
    await render({ browser: true });
    await pickOption(picker()!, "support");
    await render({ ...tied, browser: true });
    const use = async (text: string) => { button(text)!.focus(); await act(async () => button(text)!.click()); expect(document.activeElement, text).toBe(button("Adjust the profile")); };
    await use("Turn off the browser");
    await open();
    await act(async () => adjust("pages").click());
    await use("Undo");
    await act(async () => adjust("pages").click());
    await use("Restore the original");
  });

  it("puts the switch back and says so when it could not save", async () => {
    fixture.refuse = true;
    await render(tied);
    await open();
    await act(async () => adjust("pages").click());
    expect(adjust("pages").getAttribute("aria-checked")).toBe("false");
    expect(picker()!.querySelector('[role="alert"]')!.textContent).toContain("Couldn't save");
  });
});
