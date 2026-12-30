// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AVATAR_FOCUS_CENTER, AVATAR_ZOOM_MIN } from "../../../shared/bot-avatar";
import { setLocale } from "@/lib/i18n";
import type { Bot } from "@/state/store";

const seen = vi.hoisted(() => ({ label: "" }));
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreActions: () => ({ dispatch: vi.fn(), flushBotPatches: vi.fn() }) }));
vi.mock("../Avatar", async (original) => ({ ...await original<typeof import("../Avatar")>(), BotAvatar: () => null }));
vi.mock("../IpeGallery", () => ({ IpeGallery: () => null }));
vi.mock("../AvatarImageGenerator", () => ({ AvatarImageGenerator: ({ botLabel }: { botLabel: string }) => { seen.label = botLabel; return null; } }));

const { AvatarEditorCard } = await import("./AvatarEditorCard");

const bot = (over: Partial<Bot> = {}) => ({ id: "scout", threadId: "t", name: "Scout", title: "Researcher", description: "", notifications: true, color: "green", unread: false, messages: [], modelSelection: { instanceId: "claude", model: "opus" }, ...over }) as Bot;
const PICTURED = bot({ avatarUrl: "/api/attachments/cat.webp", avatarCrop: "circle" });

let host: HTMLDivElement, root: Root;
const patch = vi.fn();
const draw = (of: Bot = bot()) => flushSync(() => root.render(h(AvatarEditorCard, { key: of.avatarUrl ?? "none", bot: of, inModal: true, onPatch: patch, onClose: vi.fn() })));
const $ = (selector: string) => host.querySelector<HTMLButtonElement>(selector)!;
const press = (selector: string) => flushSync(() => $(selector).click());

beforeEach(() => { vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {}))); setLocale("en"); patch.mockReset(); seen.label = ""; host = document.body.appendChild(document.createElement("div")); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("the avatar editor", () => {
  it("shows twelve colors, each saved on its own, and keeps the picture of a bot that has one", () => {
    draw();
    expect(host.querySelectorAll('[aria-label^="Use "][aria-label$=" mascot color"]')).toHaveLength(12);
    for (const color of ["blue", "silver", "chrome"]) {
      press(`[aria-label="Use ${color} mascot color"]`);
      expect(patch).toHaveBeenLastCalledWith({ color });
    }
    draw(PICTURED);
    press('[data-avatar-tab="bot"]');
    press('[aria-label="Use blue mascot color"]');
    expect(patch).toHaveBeenLastCalledWith({ color: "blue" });
  });

  it("goes back to the first mascot with Reset", () => {
    draw();
    press("[data-avatar-reset]");
    expect(patch).toHaveBeenLastCalledWith({ avatarCrop: "mascot", color: "green" });
  });

  it("draws with the shared generator, under the bot's title", () => {
    draw();
    press('[data-avatar-tab="generate"]');
    expect(seen.label).toBe("Researcher");
  });

  it("offers an upload, with the shapes held until there is a picture", () => {
    draw();
    press('[data-avatar-tab="upload"]');
    expect(host.textContent).toContain("Drop a picture here, or choose one");
    expect(host.textContent).toContain("PNG, JPEG, GIF, or WebP · up to 10 MB");
    const shapes = [...host.querySelectorAll<HTMLButtonElement>("[data-avatar-crop] button, button[data-avatar-crop]")];
    expect(shapes.map((one) => one.disabled)).toEqual([true, true, true]);
    expect(host.querySelector('input[type="range"]')).toBeNull();
  });

  it("opens on the picture it has, frames it, changes its shape and removes it", () => {
    draw(PICTURED);
    expect($('[data-avatar-tab="upload"]').getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector('input[type="range"]')).not.toBeNull();
    flushSync(() => [...host.querySelectorAll("button")].find((one) => one.textContent === "Square")!.click());
    expect(patch).toHaveBeenLastCalledWith({ avatarCrop: "square" });
    press('[aria-label="Remove custom avatar image"]');
    expect(patch).toHaveBeenLastCalledWith({ avatarUrl: null, avatarCrop: "mascot", avatarZoom: AVATAR_ZOOM_MIN, avatarFocusX: AVATAR_FOCUS_CENTER, avatarFocusY: AVATAR_FOCUS_CENTER });
  });
});
