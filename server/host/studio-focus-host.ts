// The selection of the map on a message (studio-focus.ts), over this server's reading of the Studio. Security invariant: a
// message keeps ids alone, and only its sender's own reading resolves them for the bot; each reader's copy carries what
// they see today, and the ids go out to nobody.
import type { StudioView } from "../../shared/studio.ts";
import type { BotRecord, Message } from "../store.ts";
import { focusIds, focusLabels, STUDIO_FOCUS_BAD, studioFocusBlock } from "../studio-focus.ts";
import type { StudioViewer } from "../studio/structure.ts";

export interface StudioFocusHostDeps {
  /** What a person may see now; null for one with no active account. */
  viewer(person: string): StudioViewer | null;
  read(viewer: StudioViewer): StudioView;
}

export type StudioFocus = { ok: true; ids: string[]; block: string } | { ok: false; status: number; error: string };
type Sent = Message | Record<string, unknown>;

export function createStudioFocusHost({ viewer, read }: StudioFocusHostDeps) {
  const viewOf = (person: string | null | undefined): StudioView | null => {
    const who = person ? viewer(person) : null;
    return who && read(who);
  };
  const withLabels = (view: StudioView | null, ids: readonly string[] | undefined, sent: Sent): Sent => {
    const { studioFocus: _ids, ...rest } = sent as Message, labels = view && ids?.length ? focusLabels(view, ids) : [];
    return labels.length ? { ...rest, studioNodes: labels } : rest;
  };

  return {
    /** The selection a person sends to their own main bot; null when they sent none. */
    accept(person: string | null, bot: Pick<BotRecord, "id" | "defaultBot">, value: unknown): StudioFocus | null {
      const ids = focusIds(value);
      if (ids === null) return null;
      if (ids === false) return { ok: false, status: 400, error: STUDIO_FOCUS_BAD };
      if (!person || bot.defaultBot?.person !== person) return { ok: false, status: 400, error: "only a message to your own DmzBot can carry a selection of the map" };
      const view = viewOf(person), seen = view ? focusLabels(view, ids).map(({ id }) => id) : [];
      return { ok: true, ids: seen, block: (view && studioFocusBlock(view, seen)) ?? "" };
    },

    /** The block of a message that runs now, by what its sender sees now; empty when that is nothing. */
    lead(person: string | undefined, ids: readonly string[]): string {
      const view = ids.length ? viewOf(person) : null;
      return (view && studioFocusBlock(view, ids)) ?? "";
    },

    /** A message as this reader is answered with it. */
    label: <T extends Message>(person: string | null, message: T): Sent => (message.studioFocus ? withLabels(viewOf(person), message.studioFocus, message) : message),

    /** A page of a conversation (`page`, made of `rows`) as this reader sees it; their reading is made once, and only when one needs it. */
    labelled(person: string | null, rows: readonly Message[], page: readonly Sent[]): Sent[] {
      const shown = new Set(page.map(({ id }) => id)), focused = new Map(rows.flatMap((row) => (row.studioFocus?.length && shown.has(row.id) ? [[row.id, row.studioFocus]] : [])));
      if (!focused.size) return [...page];
      const view = viewOf(person);
      return page.map((sent) => (focused.has(sent.id as string) ? withLabels(view, focused.get(sent.id as string), sent) : sent));
    },
  };
}

export type StudioFocusHost = ReturnType<typeof createStudioFocusHost>;
