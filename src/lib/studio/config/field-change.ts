// A change that holds at once and can be taken back (2026-12-27-87): undoing writes the value from before by the same route,
// and only while the field still has what the person put there. Someone who writes between a reading and its writing is
// caught only by a route that takes what was `seen`.

export type Undone = "undone" | "changed-since" | { failed: string };
/** `value` is what the server has after refusing; absent when that could not be read either. */
export type Changed<T> = { undo(): Promise<Undone> } | { refused: string; value?: T };

export interface FieldChange<T> {
  /** Names the field across the page (`<bot>:<field>`): changes to the same one wait for each other. */
  field: string;
  /** What the server has now, not what the screen last heard. */
  read(): Promise<T>;
  /** `seen` is what the server had when read. May answer the value as the server kept it, when it is not the one sent. */
  write(value: T, seen: T): Promise<T | void>;
  /** The value, or how to work it out from what the server has now, for a list that goes whole. */
  to: T | ((now: T) => T);
}

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function same(one: unknown, other: unknown): boolean {
  if (Object.is(one, other)) return true;
  if (typeof one !== "object" || typeof other !== "object" || one === null || other === null || Array.isArray(one) !== Array.isArray(other)) return false;
  const a = one as Record<string, unknown>, b = other as Record<string, unknown>;
  if (Array.isArray(one) && one.length !== (other as unknown[]).length) return false;
  // A key with no value is no key, as in what travels.
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => same(a[key], b[key]));
}

const last = new Map<string, Promise<unknown>>();
/** One at a time for each field, in the order they were asked. `work` never rejects. */
function inTurn<R>(field: string, work: () => Promise<R>): Promise<R> {
  const turn = (last.get(field) ?? Promise.resolve()).then(work);
  last.set(field, turn);
  void turn.then(() => { if (last.get(field) === turn) last.delete(field); });
  return turn;
}

export function changeField<T>({ field, read, write, to }: FieldChange<T>): Promise<Changed<T>> {
  return inTurn(field, async (): Promise<Changed<T>> => {
    let before: T, put: T, next: T;
    try { before = await read(); next = typeof to === "function" ? (to as (now: T) => T)(before) : to; } catch (error) { return { refused: words(error) }; }
    try { put = (await write(next, before)) ?? next; } catch (error) {
      try { return { refused: words(error), value: await read() }; } catch { return { refused: words(error) }; }
    }
    let undone = false, asked: Promise<Undone> | null = null;
    const undo = async (): Promise<Undone> => {
      if (undone) return "undone";
      try {
        const now = await read();
        if (!same(now, put)) return "changed-since";
        await write(before, now);
        undone = true;
        return "undone";
      } catch (error) { return { failed: words(error) }; }
    };
    return { undo: () => (asked ??= inTurn(field, undo).finally(() => { asked = null; })) };
  });
}
