// The place of a bot's configuration somebody asked to be taken to, until they are there (2026-12-27-87).
import type { ConfigTarget } from "./targets";

/** A new object each time, so that the same link followed again goes there again. */
export interface Asked { bot: string; target: ConfigTarget }

export interface Asks {
  now(): Asked | null;
  ask(bot: string, target: ConfigTarget): void;
  /** They are there, or went on to something else. One that was replaced stays replaced. */
  done(asked: Asked): void;
  subscribe(listener: () => void): () => void;
}

export function createAsks(): Asks {
  let current: Asked | null = null;
  const listeners = new Set<() => void>();
  const put = (next: Asked | null) => { current = next; for (const listener of listeners) listener(); };
  return {
    now: () => current,
    ask: (bot, target) => put({ bot, target }),
    done: (asked) => { if (current === asked) put(null); },
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
