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

it("lists the Luma variants in official order with permanent IDs", () => {
  const variants = buildIndex("src/assets/bot-avatars").filter(({ family }) => family === "Luma");
  const names = ["Original", "Escuta", "Mestra", "Flor", "Lua", "Lente"];
  expect(variants.map(({ id, variant }) => [id, variant])).toEqual(
    names.map((name) => ["estacao-ipe.luma." + name.toLowerCase(), name]),
  );
});

it.each([
  ["escuta", "microphone", "headset"],
  ["mestra", "tassel", "cap"],
  ["flor", "flowers", "head"],
  ["lua", "stars", "nightcap"],
  ["lente", "reflection", "glasses"],
] as const)("keeps %s accessories attached in motion and in reduced mode", (key, detail, parent) => {
  const art = loadArtwork("estacao-ipe.luma." + key);
  expect(art.preview).toContain(key + "/preview.webp");
  const layer = art.parts.find((part) => part.id === detail)!;
  expect(layer.parent).toBe(parent);
  if (parent !== "head") expect(art.parts.find((part) => part.id === parent)?.parent).toBe("head");
  for (const activity of ["idle", "working", "success"] as const) {
    const input = { ...art, activity, time: 820, started: 0, seed: 1, look: { x: 1, y: -1 } };
    const pose = poseAt(input);
    const accessory = pose.find((part) => part.id === detail)!;
    const anchor = pose.find((part) => part.id === parent)!;
    expect(accessory.visible).toBe(true);
    expect(accessory.texture).toBeTruthy();
    expect(accessory.texture).not.toEqual(art.preview);
    if (detail === "tassel") {
      const [x, y] = layer.pivot;
      const point = ([a,b,c,d,u,v]: readonly number[]) => [a*x+c*y+u, b*x+d*y+v];
      expect(accessory.matrix).not.toEqual(anchor.matrix);
      expect(point(accessory.matrix)).toEqual(point(anchor.matrix).map((value) => expect.closeTo(value, 6)));
    } else {
      expect(accessory.matrix).toEqual(anchor.matrix);
    }
    if (detail === "stars" || detail === "reflection") {
      const exposure = (time: number, reduced: boolean) =>
        poseAt({ ...input, time, reduced }).find((part) => part.id === detail)?.opacity;
      expect(exposure(400, false)).not.toEqual(exposure(820, false));
      expect(exposure(400, true)).toEqual(exposure(820, true));
    }
  }
});
