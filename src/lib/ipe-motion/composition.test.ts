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

it("lists the official Joca styles in order", () => {
  const names = ["Original", "Obra", "Correio", "Chef", "Broto", "Festa"];
  const entries = buildIndex("src/assets/bot-avatars").filter(({ family }) => family === "Joca");
  expect(entries.map(({ id, variant }) => [id, variant])).toEqual(
    names.map((name) => ["estacao-ipe.joca." + name.toLowerCase(), name]),
  );
});

it.each([
  ["obra", "helmet", "crest", "head"],
  ["correio", "mail-cap", "satchel", "body"],
  ["chef", "toque", "crest", "head"],
  ["broto", "straw-hat", "leaves", "crest"],
  ["festa", "party-hat", "crest", "head"],
] as const)("fits the %s hat and keeps its accessories anchored", (key, hat, detail, parent) => {
  const art = loadArtwork("estacao-ipe.joca." + key);
  expect(art.preview).toContain(key + "/preview.webp");
  const crest = art.parts.find((part) => part.id === "crest")!;
  expect(crest.parent).toBe("head");
  expect(crest.texture).toContain(key + "/" + hat + ".webp");
  const part = art.parts.find((item) => item.id === detail)!;
  expect(part.parent).toBe(parent);
  for (const activity of ["waiting", "working", "success"] as const) {
    for (const time of [440, 1340]) {
      const input = { ...art, activity, time, started: 0, seed: 2, look: { x: 1, y: -1 } };
      const pose = poseAt(input);
      const matrix = (id: string) => pose.find((item) => item.id === id)!.matrix;
      const [x,y] = part.pivot;
      const anchor = ([a,b,c,d,u,v]: readonly number[]) => [a*x+c*y+u,b*x+d*y+v];
      expect(anchor(matrix(detail))).toEqual(anchor(matrix(parent)).map((v) => expect.closeTo(v, 6)));
      if (key === "obra" || key === "festa") expect(matrix(detail)).toEqual(matrix(parent));
      else expect(matrix(detail)).not.toEqual(matrix(parent));
      const reduced = poseAt({ ...input, reduced: true });
      expect(reduced.find((item) => item.id === detail)?.matrix).toEqual(
        reduced.find((item) => item.id === parent)?.matrix,
      );
    }
  }
});

it("shows moving confetti only during a full-motion Festa celebration", () => {
  const art = loadArtwork("estacao-ipe.joca.festa");
  const input = { ...art, seed: 2, started: 0, activity: "success" as const };
  const confetti = (time: number, reduced = false) =>
    poseAt({ ...input, time, reduced }).filter((p) => p.id.startsWith("confetti-") && p.visible);
  expect(confetti(450).length).toBeGreaterThan(1);
  expect(confetti(450)[0].matrix).not.toEqual(confetti(1150)[0].matrix);
  expect(confetti(-1)).toEqual([]);
  expect(confetti(750, true)).toEqual([]);
  expect(confetti(1800)).toEqual([]);
});

it("ships all eighteen unique Estação Ipê IDs with independent previews in official order", () => {
  const entries = buildIndex("src/assets/bot-avatars").filter((entry) => entry.collection === "Estação Ipê");
  expect(entries.map(({ id }) => id.split(".")[1])).toEqual(
    ["luma","joca","lupi"].flatMap((family) => Array(6).fill(family)),
  );
  expect(entries.slice(12).map(({ id, variant }) => [id.split(".")[2], variant])).toEqual([
    ["original","Original"], ["farol","Farol"], ["trilha","Trilha"], ["piloto","Piloto"], ["mare","Maré"], ["neve","Neve"],
  ]);
  expect(new Set(entries.map(({ id }) => id)).size).toBe(18);
  const previews = entries.map(({ id }) => {
    const art = loadArtwork(id);
    expect(art.preview).toContain(id.split(".")[2] + "/preview.webp");
    expect(art.parts.map((part) => part.texture)).not.toContain(art.preview);
    return art.preview;
  });
  expect(new Set(previews).size).toBe(18);
});

it.each([
  ["farol", "light", "lamp", "glow"],
  ["trilha", "trail-hat", "head", "fixed"],
  ["piloto", "reflection", "goggles", "shine"],
  ["mare", "sailor-cap", "head", "sway"],
  ["neve", "pompom", "beanie", "sway"],
  ["neve", "scarf-end", "scarf", "sway"],
] as const)("animates Lupi %s with %s attached to %s", (key, detail, parent, effect) => {
  const art = loadArtwork("estacao-ipe.lupi." + key);
  const layer = art.parts.find((p) => p.id === detail)!;
  expect(layer.parent).toBe(parent);
  expect(layer.texture).toBeTruthy();
  if (parent !== "head") {
    expect(art.parts.find((p) => p.id === parent)?.parent).toBe(parent === "scarf" ? "body" : "head");
  }
  for (const activity of ["waiting", "working", "success"] as const) {
    const input = { ...art, seed: 1, time: 700, activity, started: 0, look: { x: 1, y: -1 } };
    const pose = poseAt(input);
    const child = pose.find((p) => p.id === detail)!;
    const joint = pose.find((p) => p.id === parent)!;
    const [x,y] = layer.pivot;
    const point = ([a,b,c,d,u,v]: readonly number[]) => [a*x+c*y+u,b*x+d*y+v];
    expect(child.visible).toBe(true);
    expect(point(child.matrix)).toEqual(point(joint.matrix).map((v) => expect.closeTo(v, 6)));
    if (effect === "sway") expect(child.matrix).not.toEqual(joint.matrix);
    else expect(child.matrix).toEqual(joint.matrix);
    if (effect === "glow" || effect === "shine") {
      expect(child.opacity).not.toBe(poseAt({ ...input, time: 1300 }).find((p) => p.id === detail)?.opacity);
    }
    const reduced = poseAt({ ...input, reduced: true });
    const still = reduced.find((p) => p.id === detail)!;
    expect(still.matrix).toEqual(reduced.find((p) => p.id === parent)?.matrix);
    expect(still).toEqual(poseAt({ ...input, time: 1300, reduced: true }).find((p) => p.id === detail));
  }
});
