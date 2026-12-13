import { describe, expect, it } from "vitest";

import { DEFAULT_MASCOT_BODY } from "../shared/mascot-bodies.ts";
import { avatarIds } from "../shared/ipe-avatar.ts";
import { pickAvatarId, freshLook, STARTER_COLORS } from "./bot-look.ts";

it("Ipê counts only active local mascots, retaining the official tie order", () => {
  const bots = avatarIds.map(avatarId => ({ avatarId }));
  for (let i = 0; i <= bots.length; i++) expect(pickAvatarId(bots.slice(0, i))).toBe(avatarIds[i % 18]);
  expect(pickAvatarId([{ hidden: true }, { home: {} }, { movedTo: {} }, { avatarUrl: "photo", avatarCrop: "circle" }])).toBe(avatarIds[0]);
  expect(pickAvatarId([{ avatarUrl: "photo", avatarCrop: "mascot" }, { mascotBody: "classic" }])).toBe(avatarIds[1]);
  expect(pickAvatarId([...bots, ...bots.slice(0, 4)])).toBe(avatarIds[4]);
});

describe("a new bot's first look", () => {
  it("is always the mascot's own shape, never a metal colour", () => {
    expect(STARTER_COLORS).not.toContain("silver");
    expect(STARTER_COLORS).not.toContain("chrome");
    for (const roll of [0, 0.5, 0.999]) expect(freshLook([], () => roll).mascotBody).toBe(DEFAULT_MASCOT_BODY);
  });

  it("picks its colour at random, preferring one no bot here wears yet", () => {
    expect(freshLook([], () => 0).color).not.toBe(freshLook([], () => 0.999).color);
    const worn = [{ color: "red" as const }, { color: "blue" as const }];
    for (const roll of [0, 0.3, 0.6, 0.999]) expect(["red", "blue"]).not.toContain(freshLook(worn, () => roll).color);
  });
});
