import { expect, it } from "vitest";
import { buildIndex, syncIndex } from "../../../scripts/ipe-catalog.ts";
import { poseAt } from "./pose.ts";
import { loadArtwork } from "./artwork.ts";

it("ships the approved Luma with separate details and an independent preview", () => {
  const root = "src/assets/bot-avatars";
  expect(buildIndex(root)[0].id).toBe("estacao-ipe.luma.original");
  syncIndex(root, "packages/phone-protocol/src/ipe-catalog.generated.ts", "--check");
  const art = loadArtwork("estacao-ipe.luma.original");
  expect(art.preview).toContain("original/preview.webp");
  expect(art.parts.map(({ id }) => id)).toEqual(expect.arrayContaining([
    "head", "body", "face", "eye-l", "eye-r", "wing-l", "wing-r", "foot-l", "foot-r", "beak", "mouth", "feathers",
  ]));
  const pose = poseAt({ ...art, seed: 1, time: 0, reference: true });
  for (const part of pose) {
    expect(part.texture).not.toBe(art.preview);
    expect(part.matrix).toEqual([1,0,0,1,0,0]);
  }
});

it.each([
  ["joca", ["wing-l", "wing-r", "beak", "crest", "scarf"], "double-jump"],
  ["lupi", ["ear-l", "ear-r", "tail", "nose", "muzzle"], "wag"],
] as const)("assembles %s with its own anatomy and a still preview", (family, specific, action) => {
  const id = `estacao-ipe.${family}.original`;
  expect(buildIndex("src/assets/bot-avatars").map((entry) => entry.id)).toContain(id);
  const art = loadArtwork(id);
  expect(art.preview).toContain(family + "/variants/original/preview.webp");
  expect(art.actions).toContain(action);
  expect(art.parts.map(({ id }) => id)).toEqual(expect.arrayContaining([
    "body", "head", "eye-l", "eye-r", "foot-l", "foot-r", "mouth", ...specific,
  ]));
  const pose = poseAt({ ...art, seed: 2, time: 1100, reference: true });
  for (const part of pose) {
    expect(part.texture).toBeTruthy();
    expect(part.texture).not.toBe(art.preview);
    expect(part.visible).toBe(part.id !== "tail");
    expect(part.matrix).toEqual([1,0,0,1,0,0]);
  }
});
