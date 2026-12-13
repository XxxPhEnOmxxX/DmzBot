import { avatarIds, resolveAvatarId, type AvatarId } from "../shared/ipe-avatar.ts";
import type { BotRecord } from "./store.ts";
import type { MascotMaterial } from "../shared/bot-avatar.ts";
import { DEFAULT_MASCOT_BODY, type MascotBodyId } from "../shared/mascot-bodies.ts";
import { MASCOT_COLOR_NAMES, type MascotColor } from "../shared/wire.ts";

export const STARTER_COLORS: readonly MascotColor[] = MASCOT_COLOR_NAMES.filter((color) => color !== "silver" && color !== "chrome");
const ROTATION: readonly MascotColor[] = ["green", "blue", "red", "orange", "purple", "cyan", "pink", "yellow", "teal", "coral"];

/** The colour of the bot made `index`-th when nothing else picks one. */
export const rotationColor = (index: number): MascotColor => ROTATION[index % ROTATION.length]!;

/** A new bot's first look: always the mascot's own shape, in a random colour no bot here wears yet when one is left. */
export function freshLook(
  bots: ReadonlyArray<{ color: MascotColor }>,
  random: () => number = Math.random,
): { color: MascotColor; mascotBody: MascotBodyId } {
  const unworn = STARTER_COLORS.filter((color) => !bots.some((bot) => bot.color === color));
  const pool = unworn.length ? unworn : STARTER_COLORS;
  return { color: pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!, mascotBody: DEFAULT_MASCOT_BODY };
}

/** The finish a new bot wears when neither its template nor its request names one. */
export const NEW_BOT_FINISH: MascotMaterial = "matte";

type Look = { hidden?: boolean; home?: unknown; movedTo?: unknown; avatarId?: unknown; mascotBody?: unknown; avatarUrl?: string; avatarCrop?: string };

export function pickAvatarId(bots: readonly Look[]): AvatarId {
  const counts = new Map<AvatarId, number>();
  for (const bot of bots) {
    if (bot.hidden || bot.home || bot.movedTo || (bot.avatarUrl && bot.avatarCrop && bot.avatarCrop !== "mascot")) continue;
    const id = resolveAvatarId(bot.avatarId, bot.mascotBody);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return avatarIds.reduce((best, id) => (counts.get(id) ?? 0) < (counts.get(best) ?? 0) ? id : best);
}

export function withImageCrop(bot: BotRecord, patch: Partial<BotRecord>): Partial<BotRecord> {
  if (!Object.hasOwn(patch, "avatarUrl") && !patch.avatarCrop) return patch;
  const url = Object.hasOwn(patch, "avatarUrl") ? patch.avatarUrl : bot.avatarUrl;
  const crop = patch.avatarCrop ?? bot.avatarCrop;
  const previous = bot.avatarCrop && bot.avatarCrop !== "mascot" ? bot.avatarCrop : bot.lastImageCrop;
  const lastImageCrop = !url ? undefined : crop && crop !== "mascot" ? crop
    : (url === bot.avatarUrl ? previous : patch.lastImageCrop) ?? "circle";
  return { ...patch, lastImageCrop };
}
