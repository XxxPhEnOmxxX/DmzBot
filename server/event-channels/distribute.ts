/** One bot of a group, as it is when a new subject comes. `free`: it could start a turn now. */
export interface Candidate {
  id: string;
  free: boolean;
  /** Subjects of this channel still open with it. */
  open: number;
  /** When it last got a new subject of this channel; null: never. */
  lastAt: number | null;
}

/** The entries of registry/distribute.ts. A name this build does not know shares as the default does. */
const load: Record<string, (bot: Candidate) => number> = { "round-robin": () => 0 };

/** Who gets a new subject; null when nobody could start a turn. A tie goes to whoever has waited longest. */
export function pickBot(how: string, bots: readonly Candidate[]): string | null {
  const weight = load[how] ?? (({ open }: Candidate) => open), since = ({ lastAt }: Candidate) => lastAt ?? -Infinity;
  let best: Candidate | null = null;
  for (const bot of bots) {
    if (!bot.free) continue;
    if (!best || weight(bot) < weight(best) || (weight(bot) === weight(best) && since(bot) < since(best))) best = bot;
  }
  return best?.id ?? null;
}
