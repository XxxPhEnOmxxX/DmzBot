export type SampleType = "text" | "number" | "switch" | "null" | "object" | "list";

export interface SampleField {
  /** Written as a flow writes it; inside a list, from the item. */
  path: string;
  /** The lists it is inside of, outermost first. */
  in?: string[];
  types: SampleType[];
  /** In how many of the bodies, or of the items of its list, it was. */
  present: number;
  of: number;
}

/** What bodies look like, without a value of any: names, types and how often each is there. */
export interface Sample {
  events: number;
  fields: SampleField[];
  /** Names left out, since they look like someone's data or a flow could not name them. */
  hiddenNames: number;
  /** Fields past the limit. */
  leftOut: number;
}

export const MAX_SAMPLE_EVENTS = 50;
export const MAX_SAMPLE_FIELDS = 300;

/** Longer paths than a flow can write. */
const MAX_PATH = 300;
const MAX_LISTS = 5;
/** What every request has and says nothing of the event. */
const COMMON_HEADERS = new Set(["accept", "accept-encoding", "connection", "content-length", "content-type", "host", "user-agent", "transfer-encoding"]);

/** Security: a name may itself be someone's data, as in an object with one key for each person. */
const plainName = (name: string): boolean => name.length <= 80 && /^[^\s.@[\](){}*?]+$/.test(name) && !/^\d+$/.test(name) && (name.match(/\d/g)?.length ?? 0) < 8;

const typeOf = (value: unknown): SampleType =>
  value === null ? "null" : Array.isArray(value) ? "list" : typeof value === "object" ? "object" : typeof value === "string" ? "text" : typeof value === "number" ? "number" : "switch";
const keyOf = (path: string, lists: readonly string[]) => JSON.stringify([lists, path]);

/** `headers`: names only. */
export function sampleOf(body: unknown, headers: readonly string[] = []): Sample {
  const fields = new Map<string, SampleField>(), hidden = new Set<string>(), past = new Set<string>();
  /** The fields of one unit, a body or an item, seen in it already. */
  const note = (path: string, lists: readonly string[], value: unknown, seen: Set<string>): boolean => {
    const key = keyOf(path, lists), type = typeOf(value);
    let field = fields.get(key);
    if (!field) {
      if (fields.size >= MAX_SAMPLE_FIELDS || path.length > MAX_PATH) { past.add(path.length > MAX_PATH ? "" : key); return false; }
      fields.set(key, field = { path, ...(lists.length ? { in: [...lists] } : {}), types: [], present: 0, of: 0 });
    }
    if (!field.types.includes(type)) field.types.push(type);
    if (!seen.has(key)) { seen.add(key); field.present += 1; }
    return true;
  };
  const units = new Map<string, number>();
  const items = (list: readonly unknown[], lists: readonly string[]) => {
    if (lists.length > MAX_LISTS) return;
    units.set(JSON.stringify(lists), (units.get(JSON.stringify(lists)) ?? 0) + list.length);
    for (const item of list) if (typeOf(item) === "object") walk(item as object, "", lists, new Set());
  };
  const walk = (value: object, base: string, lists: readonly string[], seen: Set<string>) => {
    for (const [name, inside] of Object.entries(value)) {
      const path = base ? `${base}.${name}` : name;
      if (!plainName(name)) { hidden.add(keyOf(path, lists)); continue; }
      if (!note(path, lists, inside, seen)) continue;
      if (Array.isArray(inside)) items(inside, [...lists, path]);
      else if (typeOf(inside) === "object") walk(inside as object, path, lists, seen);
    }
  };
  for (const header of new Set(headers.map((name) => name.toLowerCase()))) {
    if (COMMON_HEADERS.has(header)) continue;
    if (plainName(header) && /^[a-z0-9-]+$/.test(header)) note(`@header.${header}`, [], "", new Set());
    else hidden.add(header);
  }
  if (Array.isArray(body)) { note("@body", [], body, new Set()); items(body, ["@body"]); }
  else if (typeOf(body) === "object") walk(body as object, "", [], new Set());
  for (const field of fields.values()) field.of = field.in ? units.get(JSON.stringify(field.in))! : 1;
  return { events: 1, fields: [...fields.values()], hiddenNames: hidden.size, leftOut: past.size };
}

export function joinSamples(one: Sample, other: Sample): Sample {
  const unitsOf = (sample: Sample, lists: string[] | undefined): number =>
    lists ? sample.fields.find((field) => JSON.stringify(field.in) === JSON.stringify(lists))?.of ?? 0 : sample.events;
  const all = new Map(one.fields.map((field) => [keyOf(field.path, field.in ?? []), field]));
  for (const field of other.fields) {
    const key = keyOf(field.path, field.in ?? []), same = all.get(key);
    all.set(key, same ? { ...same, types: [...new Set([...same.types, ...field.types])], present: same.present + field.present } : field);
  }
  const fields = [...all.values()].map((field) => ({ ...field, of: unitsOf(one, field.in) + unitsOf(other, field.in) }));
  return {
    events: one.events + other.events, fields: fields.slice(0, MAX_SAMPLE_FIELDS), hiddenNames: Math.max(one.hiddenNames, other.hiddenNames),
    leftOut: Math.max(one.leftOut, other.leftOut) + Math.max(0, fields.length - MAX_SAMPLE_FIELDS),
  };
}
