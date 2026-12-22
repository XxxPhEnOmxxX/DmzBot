import { isRecord } from "./schema.ts";

/** What a body has at a dotted path; undefined when it has nothing there. Security: only what the body itself holds is
 * read, never what every object or list inherits. A null on the way is null. */
export function valueAt(root: unknown, path: string): unknown {
  let value = root;
  for (const step of path.split(".")) {
    if (value === null) return null;
    if (Array.isArray(value) ? !/^\d+$/.test(step) : !isRecord(value)) return undefined;
    if (!Object.hasOwn(value as object, step)) return undefined;
    value = (value as Record<string, unknown>)[step];
  }
  return value;
}
