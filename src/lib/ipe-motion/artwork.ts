import { actions, character, composeParts, variant, type Part } from "./catalog";
import type { Artwork } from "./types";

const definitions = import.meta.glob("../../assets/bot-avatars/**/*.json", { eager: true, import: "default" });
const images = import.meta.glob<string>("../../assets/bot-avatars/**/*.webp", { eager: true, query: "?url", import: "default" });

const loaded = new Map<string, Artwork>();

/** One artwork object per avatar, so every place that draws it shares the same parts. */
export function artworkFor(id: string): Artwork {
  let art = loaded.get(id);
  if (!art) loaded.set(id, art = loadArtwork(id));
  return art;
}

export function loadArtwork(id: string): Artwork {
  const [collection, family, key] = id.split(".");
  const folder = `../../assets/bot-avatars/${collection}/${family}/`;
  const prefix = folder + "variants/" + key + "/";
  const base = character.parse(definitions[folder + "character.json"]);
  const style = variant.parse(definitions[prefix + "variant.json"]);
  const layers = (dir: string, parts: Part[]) => parts.map((part) => ({ ...part, texture: images[dir + part.texture] }));
  return {
    parts: composeParts(layers(folder, base.parts), layers(prefix, style.parts)),
    actions: [...actions.parse(definitions[folder + base.actions]), ...style.actions],
    preview: images[prefix + style.preview],
  };
}
