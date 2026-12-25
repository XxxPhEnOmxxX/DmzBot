// The names on a channel's card, the same on the page and in the chat. Security: `openToAll` errs on the open side, so a
// card never promises that fewer people read a bot than do.
import type { SlotFilling } from "../../shared/event-channel-edits.ts";
import type { CardNames } from "./card.ts";

/** `open`: everyone in the workspace reads it. */
export interface CardParty { name: string; open: boolean }

export function createCardNames({ bot, team, unit }: { bot(id: string): CardParty | null; team(key: string): CardParty | null; unit(id: string): CardParty | null }): CardNames {
  const parties = (filling: SlotFilling | undefined) => (!filling ? [] : "team" in filling ? [{ id: filling.team, known: team(filling.team) }] : "unit" in filling ? [{ id: filling.unit, known: unit(filling.unit) }] : filling.bots.map((id) => ({ id, known: bot(id) })));
  return {
    who: (filling) => parties(filling).map(({ id, known }) => known?.name ?? id).join(", ") || "–",
    openToAll: (filling) => { const all = parties(filling); return !all.length || all.some(({ known }) => known?.open !== false); },
  };
}
