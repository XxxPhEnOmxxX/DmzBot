// Text typed and not saved, by bot and field (2026-12-27-87). It outlives the node, the zoom and the bot it was typed on, and
// lasts as long as the page. Security invariant: only in memory. It may be a bot's memory or instructions, which never
// reach the browser's storage.

export interface Draft {
  text: string;
  /** What the server had when the person began (a hash or a revision), so that saving later still finds a conflict. */
  base?: string;
}

export interface Drafts {
  get(bot: string, field: string): Draft | null;
  set(bot: string, field: string, draft: Draft): void;
  clear(bot: string, field: string): void;
  /** The fields of a bot with a draft: the same list until one comes or goes. */
  fields(bot: string): readonly string[];
  /** The fields with a draft, by bot: the same map until one comes or goes. */
  all(): ReadonlyMap<string, readonly string[]>;
  /** Whether leaving the page would lose something. */
  any(): boolean;
  /** Called on every change. Returns how to stop. */
  subscribe(listener: () => void): () => void;
}

const NONE: readonly string[] = [];

export function createDrafts(): Drafts {
  const kept = new Map<string, Map<string, Draft>>(), listeners = new Set<() => void>();
  let named: ReadonlyMap<string, readonly string[]> = new Map();
  const name = (bot: string, fields: Map<string, Draft>) => { named = new Map([...named].filter(([one]) => one !== bot)); if (fields.size) named = new Map(named).set(bot, [...fields.keys()]); };
  const notify = () => { for (const listener of listeners) listener(); };
  return {
    get: (bot, field) => kept.get(bot)?.get(field) ?? null,
    set: (bot, field, draft) => {
      const fields = kept.get(bot) ?? new Map<string, Draft>(), known = fields.has(field);
      kept.set(bot, fields.set(field, draft));
      if (!known) name(bot, fields);
      notify();
    },
    clear: (bot, field) => {
      const fields = kept.get(bot);
      if (!fields?.delete(field)) return;
      if (!fields.size) kept.delete(bot);
      name(bot, fields);
      notify();
    },
    fields: (bot) => named.get(bot) ?? NONE,
    all: () => named,
    any: () => kept.size > 0,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
