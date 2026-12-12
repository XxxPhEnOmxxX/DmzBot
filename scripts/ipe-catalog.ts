import { createHash } from "node:crypto";
import { readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ZodType } from "zod";
import { createAvatarCatalog } from "../shared/ipe-avatar.ts";
import { actions, character, collection, composeParts, variant } from "../src/lib/ipe-motion/catalog.ts";

function check(valid: unknown, path: string): asserts valid {
  if (!valid) throw new Error(`Invalid avatar resource: ${path}`);
}

function validateWebp(data: Buffer, file: string) {
  check(data.length > 25 && data.toString("ascii", 0, 4) === "RIFF" && data.readUInt32LE(4) + 8 === data.length, file);
  check(data.toString("ascii", 8, 16) === "WEBPVP8L" && data[20] === 0x2f, file);
  const length = data.readUInt32LE(16);
  const header = data.readUInt32LE(21);
  check(20 + length + (length % 2) === data.length && header >>> 29 === 0, file);
  check((header & 0x3fff) === 511 && ((header >>> 14) & 0x3fff) === 511, file);
}

function readCollection(root: string, folder: string) {
  const dir = join(root, folder);
  check(realpathSync(dir) === dir, folder);
  const digests = new Map<string, string>();
  function read(path: string) {
    check(/^(?:[a-z0-9-]+\/)*[a-z0-9-]+\.(json|webp)$/.test(path), path);
    const file = join(dir, path);
    check(realpathSync(file) === file, path);
    return readFileSync(file);
  }
  function json<T>(path: string, schema: ZodType<T>): T {
    const data = schema.safeParse(JSON.parse(read(path).toString("utf8")));
    if (!data.success) throw new Error(`Invalid avatar manifest: ${path}: ${data.error.message}`);
    digests.set(path, createHash("sha256").update(JSON.stringify(data.data)).digest("hex"));
    return data.data;
  }
  function image(path: string) {
    check(path.endsWith(".webp"), path);
    if (digests.has(path)) return;
    const data = read(path);
    validateWebp(data, path);
    digests.set(path, createHash("sha256").update(data).digest("hex"));
  }
  const group = json("collection.json", collection);
  check(group.id === folder, folder);
  const entries = group.families.flatMap(({ id, variants }) => {
    const base = json(`${id}/character.json`, character);
    check(base.id === id && base.actions.endsWith(".json"), id);
    json(`${id}/${base.actions}`, actions);
    composeParts(base.parts, []);
    for (const part of base.parts) image(`${id}/${part.texture}`);
    return variants.map((key) => {
      const prefix = `${id}/variants/${key}/`;
      const style = json(prefix + "variant.json", variant);
      check(style.id === key && style.base === id, prefix);
      composeParts(base.parts, style.parts);
      for (const part of style.parts) {
        check(part.texture !== style.preview, prefix);
        image(prefix + part.texture);
      }
      image(prefix + style.preview);
      return { id: `${group.id}.${id}.${key}`, collection: group.name, family: base.name, variant: style.name };
    });
  });
  const revision = createHash("sha256").update(JSON.stringify([...digests])).digest("hex");
  return { entries, revision };
}

function inspect(root: string) {
  const parent = realpathSync(root);
  const groups = readdirSync(parent, { withFileTypes: true }).filter((dir) => dir.isDirectory() || dir.isSymbolicLink())
    .map((dir) => dir.name).sort().map((folder) => readCollection(parent, folder));
  check(groups.length > 0, root);
  const entries = groups.flatMap((group) => group.entries);
  createAvatarCatalog(entries.map((entry) => entry.id));
  return { entries, revisions: groups.map((group) => group.revision) };
}

export function buildIndex(root: string) {
  return inspect(root).entries;
}

export function syncIndex(root: string, output: string, mode: "--write" | "--check") {
  const { entries, revisions } = inspect(root);
  const source = `export const avatarRevisions = ${JSON.stringify(revisions)} as const;\n\nexport const avatarEntries = [\n${entries.map((entry) => "  " + JSON.stringify(entry) + ",").join("\n")}\n] as const;\n`;
  if (mode === "--write") writeFileSync(output, source);
  else if (readFileSync(output, "utf8").replaceAll("\r\n", "\n") !== source) throw new Error("Stale avatar index");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  if (mode !== "--check" && mode !== "--write") throw new Error("Use --check or --write");
  syncIndex("src/assets/bot-avatars", "packages/phone-protocol/src/ipe-catalog.generated.ts", mode);
}
