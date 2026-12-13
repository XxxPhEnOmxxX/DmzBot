import { z } from "zod";

const slug = z.string().max(40).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const unique = (values: string[]) => new Set(values).size === values.length;
const record = { version: z.literal(1), id: slug, name: z.string().trim().min(1).max(80) };
const coord = z.number().min(0).max(1);
const point = z.tuple([coord, coord]);
const layer = z.strictObject({
  id: slug, parent: slug.nullable(), position: point, pivot: point,
  z: z.int(), limit: z.number().min(0).max(180), texture: z.string(),
});
const layers = z.array(layer).max(80).refine((parts) => unique(parts.map((part) => part.id)));
export const actions = z.array(z.enum([
  "breathe", "blink", "look", "tilt", "jump", "double-jump", "flap", "wag", "sway", "glow", "shine", "confetti",
])).refine(unique);
export const collection = z.strictObject({
  ...record, families: z.array(z.strictObject({ id: slug, variants: z.array(slug).min(1).refine(unique) })).min(1)
    .refine((families) => unique(families.map(({ id }) => id))),
});
export const character = z.strictObject({ ...record, size: z.literal(512), parts: layers, actions: z.string() });
export const variant = z.strictObject({ ...record, base: slug, preview: z.string(), parts: layers, actions });
export type Part = z.infer<typeof layer>;
export type Action = z.infer<typeof actions>[number];

export function composeParts(base: Part[], overrides: Part[]) {
  const parts = new Map([...base, ...overrides].map((part) => [part.id, part]));
  const ordered: Part[] = [];
  const done = new Set<string>();
  const visiting = new Set<string>();
  function visit(id: string) {
    if (done.has(id)) return;
    const part = parts.get(id);
    if (!part || visiting.has(id)) throw new Error(`Invalid avatar parent chain at ${id}`);
    visiting.add(id);
    if (part.parent !== null) visit(part.parent);
    visiting.delete(id);
    done.add(id);
    ordered.push(part);
  }
  for (const id of parts.keys()) visit(id);
  if (ordered.filter((part) => part.parent === null).length !== 1) throw new Error("Invalid avatar root");
  return ordered;
}
