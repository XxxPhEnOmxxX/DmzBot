// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RuntimeEvent } from "../../shared/runtime-events";
import type { IpeAvatarProps } from "./IpeAvatar";

const drawn = vi.hoisted(() => ({ props: [] as unknown[] }));
vi.mock("./IpeAvatar", () => ({ IpeAvatar: (props: unknown) => { drawn.props.push(props); return null; } }));
import { BotAvatar, type BotAvatarProps } from "./Avatar";
import { artworkFor } from "@/lib/ipe-motion/artwork";
import { noteIpe, resetIpe } from "@/state/ipe-activity";

let host: HTMLDivElement, root: Root, seq = 0;
const bot = { id: "b", threadId: "t", name: "Scout", color: "green" as const, avatarId: "estacao-ipe.lupi.mare" };
const show = (props: Partial<BotAvatarProps> = {}) => act(async () => root.render(createElement(BotAvatar, { bot, ...props })));
const last = () => drawn.props.at(-1) as IpeAvatarProps;
const send = (type: RuntimeEvent["type"], fields = {}) => act(async () => noteIpe({ type, eventId: String(++seq), threadId: "t", turnId: "one", ...fields } as RuntimeEvent, false));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => { await act(async () => { root.unmount(); resetIpe(); }); drawn.props = []; vi.unstubAllGlobals(); });

it("draws the saved avatar, or the fixed match of a bot from before the collection", async () => {
  await show();
  expect(last().art).toBe(artworkFor("estacao-ipe.lupi.mare"));
  expect(last().label).toBe("Scout");
  await show({ bot: { ...bot, avatarId: undefined, mascotBody: "blob" } });
  expect(last().art).toBe(artworkFor("estacao-ipe.joca.original"));
  await show({ bot: { ...bot, avatarId: "future.family.look" } });
  expect(last().art).toBe(artworkFor("estacao-ipe.luma.original"));
});

it("keeps history still, and moves the places that name their surface even at rest", async () => {
  await show({ animated: false });
  expect(last().surface).toBe("history");
  await show({ animated: false, surface: "list" });
  expect(last().surface).toBe("list");
  await show({ size: 24 });
  expect(last().surface).toBe("list");
  await show({ size: 64 });
  expect(last().surface).toBe("full");
});

it("follows the live turn of the bot, and celebrates from the moment it finished", async () => {
  await show({ surface: "full" });
  expect(last().activity).toBe("idle");
  await send("turn.started");
  expect(last().activity).toBe("thinking");
  await send("turn.completed", { ok: true, completionSucceeded: true });
  expect(last()).toMatchObject({ activity: "success", started: expect.any(Number) });
});

it("reads the place's own state when no turn says more", async () => {
  for (const [state, activity] of [["working", "working"], ["thinking", "thinking"], ["alerting", "error"], ["curious", "waiting"], ["happy", "idle"]] as const) {
    await show({ bot: { name: "Former", color: "blue" }, state });
    expect(last().activity).toBe(activity);
  }
  await show({ bot: { name: "Former", color: "blue" }, state: "sleeping" });
  expect(last().expression).toBe("sleepy");
});

it("gives each bot its own rhythm and keeps it between places", async () => {
  await show();
  const seed = last().seed;
  await show({ size: 20 });
  expect(last().seed).toBe(seed);
  await show({ bot: { ...bot, id: "other" } });
  expect(last().seed).not.toBe(seed);
});
