// The people of one identity.db by the key the other contexts know them by. A key is made from the id alone, so the pair
// never goes stale and is all that is kept, for this database only; whether the person is still there is asked each time.
import type { DatabaseSync } from "node:sqlite";

import { personKeyOf } from "../person-key.ts";

export function createPersonIds(db: DatabaseSync) {
  let keys = new Map<string, string>(), ids = new Map<string, string>();
  const keyOf = (id: string): string => {
    let key = keys.get(id);
    if (key === undefined) { key = personKeyOf(id); keys.set(id, key); ids.set(key, id); }
    return key;
  };
  /** The id this key is made from, if anyone here had it: they may be gone since, so the caller reads their row. */
  const idBehind = (key: string): string | null => {
    if (!ids.has(key)) {
      // Someone new: made again from who is there, so nobody removed stays.
      keys = new Map(); ids = new Map();
      for (const { id } of db.prepare("SELECT id FROM people").all()) keyOf(String(id));
    }
    return ids.get(key) ?? null;
  };
  return {
    keyOf, idBehind,
    /** Who has this key now, or null. */
    idOf(key: string): string | null {
      const id = idBehind(key);
      return id !== null && db.prepare("SELECT id FROM people WHERE id = ?").get(id) ? id : null;
    },
  };
}
