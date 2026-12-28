// @vitest-environment happy-dom
// The Capabilities card: one switch per capability, what each one costs and was used for.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { BotCapabilities, BotCapability } from "../../../shared/bot-capabilities";
import type { ToolGroup } from "../../../shared/tool-groups";

const fixture = vi.hoisted(() => ({ answer: null as unknown, advanced: true, manages: true as boolean | null, key: true, plan: false, dispatched: [] as unknown[], asked: [] as string[] }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: async (path: string) => { fixture.asked.push(path); if (!fixture.answer) throw new Error("offline"); return fixture.answer; },
}));
vi.mock("@/lib/interface-mode", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/interface-mode")>(), useAdvancedMode: () => fixture.advanced }));
vi.mock("@/state/store-select", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store-select")>(), useStoreDispatch: () => (action: unknown) => { fixture.dispatched.push(action); },
  useStoreSelector: (read: (state: unknown) => unknown) => read({ config: { toolGroups: ["pages"], treg: { configured: fixture.key }, xResearch: { included: fixture.plan } } }),
}));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => fixture.manages }));
const { CapabilitiesCard, toolsOffAfter } = await import("./CapabilitiesCard");

const line = (id: BotCapability["id"], extra: Partial<BotCapability> = {}): BotCapability => ({ id, on: true, tokens: 800, calls: 0, refused: 0, ...extra });
const answer = (capabilities: BotCapability[], extra: Partial<BotCapabilities> = {}): BotCapabilities => ({ capabilities, mcpCalls: {}, ...extra });
const patch = vi.fn();
let host: HTMLDivElement, root: Root;
const render = async (bot: Partial<Bot> = {}) => { await act(async () => root.render(createElement(CapabilitiesCard, { bot: { id: "nib", name: "Nib", ...bot } as Bot, patch }))); };
const row = (id: string) => host.querySelector<HTMLElement>(`[data-capability="${id}"]`);
const toggle = (id: string) => row(id)!.querySelector<HTMLButtonElement>('[role="switch"]')!;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  Object.assign(fixture, { answer: null, advanced: true, manages: true, key: true, plan: false, dispatched: [], asked: [] });
  patch.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("the Capabilities card", () => {
  it("groups the switches, all on", async () => {
    fixture.answer = answer([line("memory"), line("pages"), line("automations"), line("setup")]);
    await render();
    expect(fixture.asked).toEqual(["/api/bots/nib/capabilities", "/api/capability-profiles"]);
    expect([...host.querySelectorAll("[data-capability-block]")].map((block) => block.getAttribute("data-capability-block"))).toEqual(["work", "create", "manage"]);
    expect(toggle("automations").getAttribute("aria-checked")).toBe("true");
    expect(toggle("automations").getAttribute("aria-label")).toBe("Routines and waits");
  });

  it("saves the whole list for a capability, and Memory by its own switch", async () => {
    fixture.answer = answer([line("memory"), line("pages"), line("automations", { on: false })]);
    await render({ toolsOff: ["automations"] });
    await act(async () => toggle("pages").click());
    expect(patch).toHaveBeenLastCalledWith({ toolsOff: ["automations", "pages"] });
    await act(async () => toggle("automations").click());
    expect(patch).toHaveBeenLastCalledWith({ toolsOff: [] });
    await act(async () => toggle("memory").click());
    expect(patch).toHaveBeenLastCalledWith({ memoryEnabled: false });
  });

  it("shows use in words, and since when it counts", async () => {
    fixture.answer = answer([line("pages", { calls: 12 }), line("voice", { calls: 1 }), line("cards")], { since: "2026-12-20" });
    await render();
    expect(row("pages")!.textContent).toContain("Used 12 times");
    expect(row("cards")!.textContent).toContain("Not used");
    expect(row("voice")!.textContent).toContain("Used once");
    expect(host.textContent).toContain("Dec 20");
  });

  it("says when a change takes hold, and the calls it turned away", async () => {
    fixture.answer = answer([line("automations", { on: false, refused: 3 })]);
    await render({ toolsOff: ["automations"] });
    expect(host.textContent).toContain("Changes apply from its next message, in every conversation. That message may take a few seconds longer.");
    expect(row("automations")!.textContent).toContain("Asked for 3 times while off");
  });

  it.each([
    ["en", "set up entry channels", "can no longer set up or change entry channels. Channels already on still wake it."],
    ["pt-br", "montar canais de entrada", "não monta nem muda mais canais de entrada. Os canais já ligados continuam a acordá-lo."],
  ] as const)("says in %s that routines bring the entry channels a bot sets up, and what stays without them", async (locale, hint, lost) => {
    setLocale(locale);
    fixture.answer = answer([line("automations")]);
    await render();
    expect(row("automations")!.textContent).toContain(hint);
    expect(row("automations")!.querySelector("[data-capability-warning]")).toBeNull();
    fixture.answer = answer([line("automations", { on: false })]);
    await render({ toolsOff: ["automations"] });
    expect(row("automations")!.querySelector("[data-capability-warning]")!.textContent).toContain(lost);
  });

  it("holds Memory's switch while the bot works, since the server refuses it then", async () => {
    fixture.answer = answer([line("memory"), line("pages")]);
    await render({ busy: true });
    expect(toggle("memory").disabled).toBe(true);
    expect(row("memory")!.textContent).toContain("Stop this bot's turn");
    expect(toggle("pages").disabled).toBe(false);
  });

  describe("research, one line over two switches", () => {
    const research = async (bot: Partial<Bot>, extra: Partial<typeof fixture> = {}) => {
      Object.assign(fixture, { answer: answer([line("research")]) }, extra);
      patch.mockReset();
      await render(bot);
      const before = { on: toggle("research").getAttribute("aria-checked") === "true", locked: toggle("research").disabled };
      await act(async () => toggle("research").click());
      return { ...before, saved: patch.mock.calls[0]?.[0] };
    };

    it("is the permission for whoever manages bots, at once, and turning it on clears both", async () => {
      expect(await research({})).toEqual({ on: true, locked: false, saved: { xResearch: false } });
      expect(row("research")!.textContent).toContain("at once");
      expect(await research({ xResearch: false })).toEqual({ on: false, locked: false, saved: { xResearch: true } });
      expect(await research({ xResearch: false, toolsOff: ["research", "pages"] })).toEqual({ on: false, locked: false, saved: { xResearch: true, toolsOff: ["pages"] } });
      expect(await research({ toolsOff: ["research"] })).toEqual({ on: false, locked: false, saved: { toolsOff: [] } });
      expect(row("research")!.textContent, "a trim comes back in a new conversation").not.toContain("at once");
    });

    it("is a trim for the owner, locked with the reason once the permission is taken away", async () => {
      expect(await research({}, { manages: false })).toEqual({ on: true, locked: false, saved: { toolsOff: ["research"] } });
      expect(row("research")!.textContent).not.toContain("at once");
      expect(await research({ toolsOff: ["research"] }, { manages: false })).toEqual({ on: false, locked: false, saved: { toolsOff: [] } });
      for (const toolsOff of [[], ["research"]] as ToolGroup[][]) {
        expect(await research({ xResearch: false, toolsOff }, { manages: false })).toEqual({ on: false, locked: true, saved: undefined });
        expect(row("research")!.textContent).toContain("Whoever manages bots took this away");
      }
    });

    it("offers the way to add the key where there is none", async () => {
      expect(await research({}, { key: false, answer: answer([line("pages")]) })).toEqual({ on: false, locked: true, saved: undefined });
      await act(async () => row("research")!.querySelector<HTMLButtonElement>("button.ui-button")!.click());
      expect(fixture.dispatched).toEqual([{ type: "toggleAppSettings", open: true, section: "connections" }]);
    });

    it("says what its calls spend: the person's treg balance or the plan's allowance", async () => {
      await research({});
      expect(row("research")!.textContent).toContain("billed to your treg balance");
      expect(await research({}, { key: false, plan: true })).toMatchObject({ on: true, locked: false });
      expect(row("research")!.textContent).toContain("monthly allowance");
    });
  });

  it("warns under the one that is off, without a dialog", async () => {
    fixture.answer = answer([line("data", { on: false }), line("pages"), line("teamwork", { on: false })]);
    await render({ toolsOff: ["data", "teamwork"] });
    expect(row("data")!.textContent).toContain("Pages lose the tables they read.");
    expect(row("teamwork")!.textContent).toContain("no longer hands work to other bots");
    expect(row("pages")!.querySelector("[data-capability-warning]")).toBeNull();
    await render({ toolsOff: ["data", "teamwork", "pages"] });
    expect(row("data")!.querySelector("[data-capability-warning]"), "nothing left to weaken").toBeNull();
  });

  it("has a block for Claude's own tools when the server lists them, and says what is lost before anyone cuts the terminal", async () => {
    fixture.answer = answer([line("memory")]);
    await render();
    expect(host.querySelector('[data-capability-block="claude"]')).toBeNull();
    fixture.answer = answer([line("memory"), line("files"), line("web"), line("subagents")]);
    await render({ id: "claude-bot" });
    expect([...host.querySelectorAll('[data-capability-block="claude"] [data-capability]')].map((one) => one.getAttribute("data-capability"))).toEqual(["files", "web", "subagents"]);
    expect(row("files")!.querySelector("[data-capability-warning]")!.textContent, "while it is still on").toContain("can't run commands");
    expect(row("web")!.querySelector("[data-capability-warning]")).toBeNull();
    await act(async () => toggle("files").click());
    expect(patch).toHaveBeenLastCalledWith({ toolsOff: ["files"] });
  });

  it("says a line is held by the advanced selection", async () => {
    fixture.answer = answer([line("pages", { restricted: "whole" }), line("automations", { restricted: "part" })]);
    await render();
    expect(row("pages")!.textContent).toContain("Restricted by the advanced selection");
    expect(row("automations")!.textContent).toContain("Partly restricted by the advanced selection");
  });

  it("gives the weight in Advanced mode only", async () => {
    fixture.answer = answer([line("automations", { tokens: 3_312 })]);
    await render();
    expect(row("automations")!.textContent).toContain("about 3,300 tokens");
    fixture.advanced = false;
    await render();
    expect(row("automations")!.textContent).not.toContain("tokens");
  });

  it("keeps the switches in reach when the numbers cannot be read, with a way to try again", async () => {
    await render({ toolsOff: ["pages", "data"] });
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("Couldn't load");
    expect(toggle("pages").getAttribute("aria-checked")).toBe("false");
    expect(row("memory")).not.toBeNull();
    expect(row("cards"), "nothing says this server has it").toBeNull();
    await render({ toolsOff: ["data"] });
    expect(row("data")!.textContent, "Pages is on").toContain("Pages lose the tables they read.");
    await render({ toolsOff: ["pages"] });
    fixture.answer = answer([line("pages", { on: false })]);
    await act(async () => host.querySelector<HTMLButtonElement>('[role="alert"] button')!.click());
    expect(toggle("pages").getAttribute("aria-checked")).toBe("false");
  });
});

it("switches one capability, keeps the others that are off and drops a saved name the server refuses", () => {
  const saved = ["meetings", "automations", "data"] as unknown as ToolGroup[];
  expect(toolsOffAfter(saved, "pages")).toEqual(["automations", "data", "pages"]);
  expect(toolsOffAfter(saved, "data")).toEqual(["automations"]);
});
