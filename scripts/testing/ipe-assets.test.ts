import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";

import { avatarEntries } from "../../packages/phone-protocol/src/ipe-catalog.generated.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const collection = join(root, "src/assets/bot-avatars/estacao-ipe");
const out = mkdtempSync(join(tmpdir(), "ipe-assets-"));
afterAll(() => rmSync(out, { recursive: true, force: true }));

const webp = (dir: string) => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".webp")).map((path) => join(dir, path));
const packed = new Set<string>();

// The collection's own module, built on its own into a temporary folder: the same loader the app's build uses.
beforeAll(async () => {
  await build({
    root, configFile: false, logLevel: "silent", publicDir: false,
    resolve: { alias: { "@": join(root, "src") } },
    build: {
      outDir: out, emptyOutDir: true, minify: false,
      rollupOptions: { input: join(root, "src/lib/ipe-motion/artwork.ts"), preserveEntrySignatures: "strict" },
    },
  });
  for (const path of webp(out)) packed.add(readFileSync(path).toString("base64"));
  // Vite puts a small picture in the script itself.
  for (const path of readdirSync(out, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".js"))) {
    for (const [, data] of readFileSync(join(out, path), "utf8").matchAll(/data:image\/webp;base64,([A-Za-z0-9+/=]+)/g)) packed.add(data!);
  }
}, 120_000);

it("ships the still picture of each of the 18 avatars", () => {
  expect(avatarEntries).toHaveLength(18);
  for (const { id } of avatarEntries) {
    const [, family, variant] = id.split(".");
    const dir = join(collection, family!, "variants", variant!);
    const { preview } = JSON.parse(readFileSync(join(dir, "variant.json"), "utf8")) as { preview: string };
    expect(packed.has(readFileSync(join(dir, preview)).toString("base64")), id).toBe(true);
  }
});

it("ships the collection's own layers and nothing from the art masters", () => {
  expect([...packed].sort()).toEqual([...new Set(webp(collection).map((path) => readFileSync(path).toString("base64")))].sort());
});

it("keeps the art masters and the development page out of the app and the Docker context", () => {
  const ignored = readFileSync(join(root, ".dockerignore"), "utf8").split(/\r?\n/);
  expect(ignored).toEqual(expect.arrayContaining(["artwork/avatars", "*-preview.html", "src/*-preview.tsx"]));
  const sources = readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" })
    .filter((path) => /\.(ts|tsx|css|json)$/.test(path) && !/\.test\.|-preview\./.test(path));
  expect(sources.filter((path) => readFileSync(join(root, "src", path), "utf8").includes("artwork/avatars"))).toEqual([]);
});
