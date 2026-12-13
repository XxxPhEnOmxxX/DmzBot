import { describe, expect, it } from "vitest";

import { createAvatarCatalog, resolveAvatarId, legacyAvatarIds } from "./ipe-avatar.ts";

const luma = "estacao-ipe.luma.original";
const joca = "estacao-ipe.joca.original";
const lupi = "estacao-ipe.lupi.original";
const flower = "estacao-ipe.luma.flor";

// Every body a bot could be saved with before the collection. Nothing here may leave: old records still name them.
const HISTORICAL = [
  "cursor", "blob", "circle", "squircle", "capsule", "drop", "shield", "hexagon", "diamond", "star",
  "pumpkin", "ghost", "witch", "bat", "cat", "skull", "monster", "mummy", "vampire", "spider",
  "rocket", "anaar", "chakri", "sparkler", "bomb", "laddu", "chakli", "jalebi", "katli", "karanji",
  "obj-controller", "obj-barbell", "obj-mug", "obj-lightbulb", "obj-chat", "obj-sprout", "obj-watering-can",
  "obj-book", "obj-brain", "obj-bull", "obj-bunny", "obj-camera", "obj-cat", "obj-cloud", "obj-egg", "obj-ghost",
  "obj-magnifier", "obj-paint-brush", "obj-palette", "obj-rocket", "obj-witch-hat",
];

describe("avatar catalog", () => {
  it("retains the declared order and only allows registered ids on write", () => {
    const ids = [lupi, luma, flower, joca];
    const catalog = createAvatarCatalog(ids);
    ids.reverse();
    expect(catalog.ids).toEqual([lupi, luma, flower, joca]);
    expect(catalog.isAvatarId(flower)).toBe(true);
    for (const bad of [null, undefined, {}, "classic", "estacao-ipe.joca.obra", [flower]]) {
      expect(catalog.isAvatarId(bad)).toBe(false);
    }
  });

  it("requires unique ids with three segments and at most forty characters", () => {
    const limit = "a.b." + "1".repeat(36);
    expect(createAvatarCatalog([limit]).isAvatarId(limit)).toBe(true);
    expect(() => createAvatarCatalog([luma, luma])).toThrow();
    for (const id of [limit + "1", "", "a.b", "a.b.c.d", ".b.c", "a..c", "a.b.", "a.b.C", "a.b.c\n",
      "a.b./c", "a.b.c_d", "a.-b.c", "a.b-.c", "a.b.maré"]) {
      expect(() => createAvatarCatalog([id]), id).toThrow();
    }
  });

  it("prioritizes a known choice, then the previous body, then the display default", () => {
    const catalog = createAvatarCatalog([luma, joca, lupi, flower]);
    expect(catalog.resolveAvatarId(flower, "blob")).toBe(flower);
    expect(catalog.resolveAvatarId("future.joca.flor", "blob")).toBe(joca);
    expect(catalog.resolveAvatarId(joca, "cursor")).toBe(joca);
    for (const unknown of [undefined, null, "toString", "__proto__", {}, ["blob"], "not-a-body"]) {
      expect(resolveAvatarId("unknown", unknown)).toBe(luma);
    }
  });

  it("keeps all historical shapes, costumes, objects and aliases across catalog extensions", () => {
    expect(Object.keys(legacyAvatarIds).sort()).toEqual([...HISTORICAL, "classic"].sort());
    const extended = createAvatarCatalog([flower, lupi, joca, luma]);
    for (const id of HISTORICAL) {
      const original = resolveAvatarId(undefined, id);
      expect([luma, joca, lupi]).toContain(original);
      expect(extended.resolveAvatarId(undefined, id)).toBe(original);
    }
    expect(resolveAvatarId(undefined, "classic")).toBe(luma);
    expect(resolveAvatarId(undefined, "circle")).toBe(lupi);
    expect(resolveAvatarId(undefined, "pumpkin")).toBe(joca);
    expect(resolveAvatarId(undefined, "ghost")).toBe(lupi);
    expect(resolveAvatarId(undefined, "laddu")).toBe(joca);
    expect(resolveAvatarId(undefined, "obj-ghost")).toBe(luma);
    expect(resolveAvatarId(undefined, "obj-bull")).toBe(lupi);
  });
});
