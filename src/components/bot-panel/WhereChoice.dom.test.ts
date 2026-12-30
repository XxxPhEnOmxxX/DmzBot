// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({ config: {} as object, places: {} as Record<string, [reachable: boolean, short: string]> }));
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreSelector: (pick: (state: unknown) => unknown) => pick({ config: fixture.config }) }));
vi.mock("../PlaceChip", async (original) => ({ ...await original<typeof import("../PlaceChip")>(), usePlaceViews: () => Object.fromEntries(Object.entries(fixture.places).map(([place, [reachable, short]]) =>
  [place, { reachable, view: { state: reachable ? "ready" : "blocked", params: {}, short, line: `${short}.`, action: null } }])) }));

const { usePlaceChoices, WhereChoice } = await import("./ComputerTab");

const bot = (over: Partial<Bot> = {}) => ({ id: "scout", threadId: "t", name: "Scout", title: "", description: "", notifications: true, color: "green", unread: false, messages: [], modelSelection: { instanceId: "claude", model: "opus" }, ...over }) as Bot;

let host: HTMLDivElement, root: Root, using: string | null;
const patch = vi.fn();
function Places({ of }: { of: Bot }) {
  using = usePlaceChoices(of).usingNow;
  return h(WhereChoice, { bot: of, patch });
}
const draw = (of: Bot = bot()) => flushSync(() => root.render(h(Places, { of })));
const radios = () => [...host.querySelectorAll<HTMLButtonElement>("[data-panel-choice]")];
const choice = (value: string) => host.querySelector<HTMLButtonElement>(`[data-panel-choice="${value}"]`)!;
const press = (value: string) => flushSync(() => choice(value).click());
const checked = () => radios().filter((one) => one.getAttribute("aria-checked") === "true").map((one) => one.dataset.panelChoice);
const values = () => radios().map((one) => one.dataset.panelChoice);

beforeEach(() => {
  setLocale("en"); patch.mockReset();
  fixture.config = {};
  fixture.places = { cloud: [true, "Cloud desktop"], browser: [true, "Web pages only"] };
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });

describe("where a bot works", () => {
  it("offers to let it choose, the browser and the cloud desktop, and saves only a change", () => {
    draw();
    expect(values()).toEqual(["auto", "browser", "cloud"]);
    expect(checked()).toEqual(["auto"]);
    press("auto");
    expect(patch).not.toHaveBeenCalled();
    press("cloud");
    expect(patch).toHaveBeenLastCalledWith({ computer: "cloud" });
    press("browser");
    expect(patch).toHaveBeenLastCalledWith({ computer: "browser", browser: true });
    draw(bot({ computer: "cloud" }));
    press("auto");
    expect(patch).toHaveBeenLastCalledWith({ computer: null });
  });

  it("shows a bot kept off as a last choice, checked, that cannot be picked again", () => {
    draw(bot({ computer: "off" }));
    expect(values().at(-1)).toBe("off");
    expect(checked()).toEqual(["off"]);
    expect(choice("off").disabled).toBe(true);
    press("auto");
    expect(patch).toHaveBeenLastCalledWith({ computer: null });
  });

  it("holds a place the bot cannot use, with the reason", () => {
    fixture.places = { cloud: [false, "Not ready"], browser: [false, "Not offered"] };
    draw(bot({ computer: "browser" }));
    expect([choice("auto").disabled, choice("browser").disabled, choice("cloud").disabled]).toEqual([false, true, true]);
    expect(choice("cloud").textContent).toContain("Not ready.");
  });

  it("names the browser My Chrome when the bot's profile is the person's own Chrome", () => {
    fixture.config = { browserEngine: { myChrome: true }, browserProfiles: [{ id: "bank", name: "Bank", browser: "chrome" }] };
    draw(bot({ browserProfile: "bank" }));
    expect(choice("browser").textContent).toContain("My Chrome");
    draw();
    expect(choice("browser").textContent).not.toContain("My Chrome");
  });

  it("tells where the bot works right now only when that is not the place chosen", () => {
    const at = (computer: Bot["computer"]) => bot({ computer, tasks: [{ threadId: "t", title: "Main", createdAt: 1, surface: "browser" }] as Bot["tasks"] });
    draw(at("cloud"));
    expect(using).toBe("Browser");
    draw(at("browser"));
    expect(using).toBeNull();
  });

  it.each([["local", true, "browser"], ["vm", true, "browser"], ["local", false, "off"], ["vm", false, "off"]] as const)("checks a bot saved on %s (browser on: %s) as %s, without saving it again", (computer, browser, shown) => {
    fixture.config = { features: { browser: true } };
    draw(bot({ computer, browser }));
    expect(checked()).toEqual([shown]);
    expect(patch).not.toHaveBeenCalled();
  });
});
