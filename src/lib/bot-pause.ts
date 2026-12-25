// Pausing a bot or every bot (a group is paused on the Groups page): it takes no new work, and what it is doing now stops, until it is resumed. The
// server sends the new state to every open app in its config frame.
import type { ConfigStatus } from "@/state/store";
import { api } from "@/state/api";

export interface PausedByPerson {
  bots: string[];
  /** Paused groups, by id; a group is paused and resumed on the Groups page. */
  units?: string[];
  all?: true;
}

const NONE: PausedByPerson = { bots: [] };

export const pausedByPerson = (config: Pick<ConfigStatus, "pausedByPerson"> | null | undefined): PausedByPerson => config?.pausedByPerson ?? NONE;

/** Paused by name; a bot paused only with its group is resumed from there. */
export function isPausedHere(config: Pick<ConfigStatus, "pausedByPerson"> | null | undefined, botId: string): boolean {
  return pausedByPerson(config).bots.includes(botId);
}

export const isEveryBotPaused = (config: Pick<ConfigStatus, "pausedByPerson"> | null | undefined): boolean => pausedByPerson(config).all === true;

/** Taking no new work, by itself, with its group or with every bot. */
export const isBotHeld = (config: Pick<ConfigStatus, "heldBots"> | null | undefined, botId: string): boolean => config?.heldBots?.includes(botId) === true;

export async function setPaused(botId: string, paused: boolean): Promise<{ stopped: number }> {
  return api<{ stopped: number }>("/api/paused", { method: "POST", body: JSON.stringify({ kind: "bot", id: botId, paused }), timeoutMs: 60_000 });
}

export async function setEveryBotPaused(paused: boolean): Promise<{ stopped: number }> {
  return api<{ stopped: number }>("/api/paused", { method: "POST", body: JSON.stringify({ kind: "all", paused }), timeoutMs: 60_000 });
}
