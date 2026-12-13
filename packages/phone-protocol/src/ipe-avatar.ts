import { avatarEntries } from "./ipe-catalog.generated.ts";

const luma = "estacao-ipe.luma.original";
const joca = "estacao-ipe.joca.original";
const lupi = "estacao-ipe.lupi.original";

export const legacyAvatarIds = Object.freeze({
  classic: luma,
  cursor: luma, blob: joca, circle: lupi, squircle: luma, capsule: joca,
  drop: lupi, shield: luma, hexagon: joca, diamond: lupi, star: luma,
  pumpkin: joca, ghost: lupi, witch: luma, bat: joca, cat: lupi,
  skull: luma, monster: joca, mummy: lupi, vampire: luma, spider: joca,
  rocket: lupi, anaar: luma, chakri: joca, sparkler: lupi, bomb: luma,
  laddu: joca, chakli: lupi, jalebi: luma, katli: joca, karanji: lupi,
  "obj-controller": luma, "obj-barbell": joca, "obj-mug": lupi,
  "obj-lightbulb": luma, "obj-chat": joca, "obj-sprout": lupi,
  "obj-watering-can": luma, "obj-book": joca, "obj-brain": lupi,
  "obj-bull": lupi, "obj-bunny": joca, "obj-camera": luma,
  "obj-cat": luma, "obj-cloud": joca, "obj-egg": lupi,
  "obj-ghost": luma, "obj-magnifier": joca, "obj-paint-brush": lupi,
  "obj-palette": luma, "obj-rocket": joca, "obj-witch-hat": lupi,
} as const);

const segment = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function createAvatarCatalog<const Id extends string>(entries: readonly Id[]) {
  const registered = new Set<string>();
  for (const id of entries) {
    const parts = typeof id === "string" && id.length <= 40 ? id.split(".") : [];
    if (parts.length !== 3 || !parts.every((part) => segment.test(part))) throw new Error("Invalid avatar id");
    if (registered.has(id)) throw new Error(`Duplicate avatar id: ${id}`);
    registered.add(id);
  }

  function isAvatarId(value: unknown): value is Id {
    return typeof value === "string" && registered.has(value);
  }

  function resolveAvatarId(avatarId: unknown, mascotBody: unknown) {
    if (isAvatarId(avatarId)) return avatarId;
    if (typeof mascotBody === "string" && Object.hasOwn(legacyAvatarIds, mascotBody)) {
      return legacyAvatarIds[mascotBody as keyof typeof legacyAvatarIds];
    }
    return luma;
  }

  return { ids: Object.freeze([...entries]), isAvatarId, resolveAvatarId };
}

export const { ids: avatarIds, isAvatarId, resolveAvatarId } = createAvatarCatalog(avatarEntries.map(({ id }) => id));
export type AvatarId = (typeof avatarIds)[number];
