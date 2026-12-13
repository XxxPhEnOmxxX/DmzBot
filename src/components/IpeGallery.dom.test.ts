// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { avatarEntries } from "../../packages/phone-protocol/src/ipe-catalog.generated";
import { setLocale } from "@/lib/i18n";
import type { Bot } from "@/state/store";

const capability = vi.hoisted(() => ({ value: true as boolean | undefined }));
vi.mock("@/state/ipe-capability", () => ({ useIpeCapability: () => capability.value }));
import { IpeGallery, type IpeGalleryProps } from "./IpeGallery";

let host: HTMLDivElement, root: Root;
const onPatch = vi.fn();
const bot = { id: "b", name: "Scout", color: "green", avatarId: "estacao-ipe.luma.escuta" } as Bot;
const show = (props: Partial<IpeGalleryProps> = {}) => act(async () => root.render(createElement(IpeGallery, { bot, onPatch, ...props })));
const tabs = () => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
const options = () => [...host.querySelectorAll<HTMLButtonElement>("[data-ipe-avatar-option]")];
const option = (name: string) => options().find((one) => one.getAttribute("aria-label") === name)!;
const press = (key: string) => act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
const pressed = () => options().filter((one) => one.getAttribute("aria-pressed") === "true").map((one) => one.getAttribute("aria-label"));
const preview = () => host.querySelector("[data-ipe-preview]")!.getAttribute("data-ipe-preview");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  capability.value = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it("offers the three families and the six variants of the one in focus, in catalogue order", async () => {
  await show();
  expect(tabs().map((tab) => tab.textContent)).toEqual(["Luma", "Joca", "Lupi"]);
  const seen: string[] = [];
  for (const family of ["Luma", "Joca", "Lupi"]) {
    await act(async () => tabs().find((tab) => tab.textContent === family)!.click());
    expect(options()).toHaveLength(6);
    seen.push(...options().map((one) => one.dataset.ipeAvatarOption!));
  }
  expect(seen).toEqual(avatarEntries.map(({ id }) => id));
  expect(onPatch).not.toHaveBeenCalled();
});

it("changes only the preview between families, and saves the variant with the mascot mode in one patch", async () => {
  await show();
  expect(pressed()).toEqual(["Luma Escuta"]);
  expect(preview()).toBe("estacao-ipe.luma.escuta");
  await act(async () => tabs()[2]!.click());
  expect(preview()).toBe("estacao-ipe.lupi.original");
  expect(pressed()).toEqual([]);
  expect(onPatch).not.toHaveBeenCalled();
  await act(async () => option("Lupi Maré").click());
  expect(onPatch.mock.calls).toEqual([[{ avatarId: "estacao-ipe.lupi.mare", avatarCrop: "mascot" }]]);
});

it("moves by arrow keys without saving, keeping one stop in each group", async () => {
  await show();
  tabs()[0]!.focus();
  await press("ArrowRight");
  expect(document.activeElement).toBe(tabs()[1]);
  expect(tabs().map((tab) => tab.tabIndex)).toEqual([-1, 0, -1]);
  await press("End");
  expect(tabs()[2]!.getAttribute("aria-selected")).toBe("true");
  options()[0]!.focus();
  await press("ArrowRight");
  expect(document.activeElement).toBe(options()[1]);
  expect(preview()).toBe(options()[1]!.dataset.ipeAvatarOption);
  expect(options().filter((one) => one.tabIndex === 0)).toHaveLength(1);
  expect(onPatch).not.toHaveBeenCalled();
});

it("follows the bot back when a refused choice is undone", async () => {
  await show({ bot: { ...bot, avatarId: "estacao-ipe.joca.chef" } });
  expect(tabs()[1]!.getAttribute("aria-selected")).toBe("true");
  expect(pressed()).toEqual(["Joca Chef"]);
  await show();
  expect(tabs()[0]!.getAttribute("aria-selected")).toBe("true");
  expect(pressed()).toEqual(["Luma Escuta"]);
});

it("marks nothing over a picture, and reads a bot from before the collection", async () => {
  await show({ bot: { ...bot, avatarUrl: "/api/attachments/cat.webp", avatarCrop: "circle" } });
  expect(pressed()).toEqual([]);
  await show({ bot: { ...bot, avatarId: undefined, mascotBody: "blob" } });
  expect(pressed()).toEqual(["Joca Original"]);
});

it("leaves the choice to the server in a new bot until a variant is picked", async () => {
  const draft = { ...bot, avatarId: undefined };
  await show({ bot: draft, automatic: true });
  const automatic = () => host.querySelector<HTMLButtonElement>("[data-ipe-automatic]")!;
  expect(automatic().getAttribute("aria-pressed")).toBe("true");
  expect(pressed()).toEqual([]);
  await show({ automatic: true });
  expect(automatic().getAttribute("aria-pressed")).toBe("false");
  await act(async () => automatic().click());
  expect(onPatch).toHaveBeenLastCalledWith({ avatarId: undefined, avatarCrop: "mascot" });
});

it("says so and saves nothing when the server cannot keep the choice", async () => {
  capability.value = false;
  await show();
  expect(host.querySelector('[role="status"]')?.textContent).toBe("Update the server to choose a collection avatar.");
  expect(options().every((one) => one.disabled)).toBe(true);
  capability.value = undefined;
  await show({ busy: false });
  expect(host.querySelector('[role="status"]')).toBeNull();
  expect(options().every((one) => one.disabled)).toBe(true);
});

it("shows the collection picker only with two collections, and translates the controls", async () => {
  await show();
  expect(host.querySelector("select")).toBeNull();
  const entries = avatarEntries.map((entry) => entry.family === "Lupi" ? { ...entry, collection: "Cerrado" } : entry);
  setLocale("pt-br");
  await show({ entries });
  const select = host.querySelector("select")!;
  expect(select.getAttribute("aria-label")).toBe("Coleção");
  expect(tabs().map((tab) => tab.textContent)).toEqual(["Luma", "Joca"]);
  expect(host.querySelector('[role="tablist"]')!.getAttribute("aria-label")).toBe("Família");
});
