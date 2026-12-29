import { useSyncExternalStore } from "react";
import { randomUuid } from "@/lib/random-uuid";
import { againTo, sendsOf, settled, type Send } from "@/lib/studio/send-summary";
import type { Bot } from "@/state/store";
import { useStoreDispatch } from "@/state/store-select";

/** As long as the border of a bot that was just sent to is lit (`animate-sent-border`). */
const LIT_MS = 1_300;

interface Held {
  who: string;
  sends: readonly Send[];
  /** The summary shows: there were several, or one that did not go. */
  told: boolean;
  /** The bots a message has just reached, and which. */
  lit: ReadonlyMap<string, string>;
}
const NONE: Held = { who: "", sends: [], told: false, lit: new Map() };

// Outside React: a message that fails while another page is open is still there to send again.
let held = NONE;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const hold = (next: Held) => { held = next; for (const listener of listeners) listener(); };

/** The last message sent from the map, to each bot it went to. `who`: whose it is, as another person can sign in. */
export function useStudioSend(who: string) {
  const dispatch = useStoreDispatch(), now = useSyncExternalStore(subscribe, () => held), mine = now.who === who ? now : NONE;
  const isIt = (sendId: string) => held.who === who && held.sends.some((send) => send.sendId === sendId);

  const post = ({ botId, threadId, sendId, text, studioFocus }: Send) => dispatch({
    type: "send", botId, threadId, sendId, text, ...(studioFocus && { studioFocus }),
    onSent: () => {
      if (!isIt(sendId)) return;
      hold({ ...held, sends: settled(held.sends, sendId, true), lit: new Map(held.lit).set(botId, sendId) });
      setTimeout(() => {
        if (held.lit.get(botId) !== sendId) return;
        const lit = new Map(held.lit);
        lit.delete(botId);
        hold({ ...held, lit });
      }, LIT_MS);
    },
    onError: () => { if (isIt(sendId)) hold({ ...held, sends: settled(held.sends, sendId, false), told: true }); },
  });

  return {
    ...mine,
    /** What did not go before stays until it goes or the summary is closed. */
    send(botIds: readonly string[], bots: readonly Pick<Bot, "id" | "threadId">[], text: string, studioFocus?: string[]) {
      const next = sendsOf(botIds, bots, text, randomUuid, studioFocus);
      const left = held.who === who ? held.sends.filter(({ state }) => state === "failed") : [];
      hold({ who, sends: [...left, ...next], told: left.length + next.length > 1, lit: held.who === who ? held.lit : NONE.lit });
      next.forEach(post);
    },
    again(sendId: string) {
      const { sends, send } = againTo(held.sends, sendId);
      if (!send || held.who !== who) return;
      hold({ ...held, sends });
      post(send);
    },
    close: () => hold({ ...held, sends: [], told: false }),
  };
}
