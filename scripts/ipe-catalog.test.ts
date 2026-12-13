import { symlinkSync, rmSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { buildIndex, syncIndex } from "./ipe-catalog.ts";

const webp = Buffer.from("UklGRiwAAABXRUJQVlA4TCAAAAAv/8F/AAcQ9Y/+BwQCyf7eMxTR/4z//Oc///nPf/7zfw==", "base64");
const body = { id: "body", parent: null, pivot: [0.5, 0.6], position: [0.5, 0.6], z: 1, limit: 12, texture: "layers/body.webp" };
const head = { ...body, id: "head", parent: "body", z: 2, texture: "layers/head.webp" };
const character = { version: 1, id: "owl", name: "Owl", size: 512, parts: [head, body], actions: "actions/default.json" };
const original = { version: 1, id: "original", name: "Original", base: "owl", preview: "preview.webp", parts: [], actions: [] };

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "ipe-test-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "assets");
  const save = (path: string, value: unknown) => {
    const dest = join(root, "demo", path);
    mkdirSync(join(dest, ".."), { recursive: true });
    writeFileSync(dest, Buffer.isBuffer(value) ? value : JSON.stringify(value));
  };
  save("collection.json", { version: 1, id: "demo", name: "Demo", families: [{ id: "owl", variants: ["original", "blue"] }] });
  save("owl/character.json", character);
  save("owl/actions/default.json", ["breathe", "blink"]);
  save("owl/layers/body.webp", webp);
  save("owl/layers/head.webp", webp);
  save("owl/variants/original/variant.json", original);
  save("owl/variants/original/preview.webp", webp);
  save("owl/variants/blue/variant.json", { ...original, id: "blue", name: "Blue" });
  save("owl/variants/blue/preview.webp", webp);
  return { root, save, output: join(dir, "index.ts") };
}

describe("offline avatar catalog", () => {
  it("writes deterministic ids in selector order and detects index and asset drift", () => {
    const { root, save, output } = fixture();
    expect(buildIndex(root).map((entry) => entry.id)).toEqual(["demo.owl.original", "demo.owl.blue"]);
    syncIndex(root, output, "--write");
    const first = readFileSync(output, "utf8");
    syncIndex(root, output, "--check");
    syncIndex(root, output, "--write");
    expect(readFileSync(output, "utf8")).toBe(first);
    writeFileSync(output, "stale");
    expect(() => syncIndex(root, output, "--check")).toThrow(/stale/i);
    writeFileSync(output, first);
    save("owl/character.json", { ...character, name: "New owl" });
    expect(() => syncIndex(root, output, "--check")).toThrow(/stale/i);
  });

  it("rejects noncanonical layer paths through directory links", () => {
    const { root, save } = fixture();
    symlinkSync(join(root, "demo", "owl", "layers"), join(root, "demo", "owl", "alias"), "junction");
    save("owl/character.json", { ...character, parts: [body, { ...head, texture: "alias/head.webp" }] });
    expect(() => buildIndex(root)).toThrow(/Invalid avatar/);
  });

  it.each([
    ["missing layer", { ...head, texture: "layers/missing.webp" }],
    ["directory traversal", { ...head, texture: "layers/../layers/head.webp" }],
    ["absolute URL", { ...head, texture: "https://example.invalid/a.webp" }],
    ["unknown parent", { ...head, parent: "missing" }],
    ["duplicate id", { ...head, id: "body" }],
    ["nonfinite position", { ...head, position: [Infinity, 0] }],
    ["out of range pivot", { ...head, pivot: [2, 1] }],
    ["cycle", { ...head, parent: "head" }],
  ])("rejects %s", (_, part) => {
    const { root, save } = fixture();
    save("owl/character.json", { ...character, parts: [body, part] });
    expect(() => buildIndex(root)).toThrow(/Invalid avatar|ENOENT/);
  });

  it.each([
    ["unknown action", "owl/actions/default.json", ["execute"]],
    ["corrupt layer", "owl/layers/body.webp", Buffer.from("RIFF0000WEBP")],
    ["truncated stream", "owl/layers/body.webp", webp.subarray(0, -2)],
    ["missing preview", "owl/variants/original/variant.json", { ...original, preview: "missing.webp" }],
    ["wrong family", "owl/variants/original/variant.json", { ...original, base: "other" }],
    ["cycle through override", "owl/variants/original/variant.json", { ...original, parts: [{ ...body, parent: "head", texture: "preview.webp" }] }],
    ["unsupported version", "owl/character.json", { ...character, version: 2 }],
  ] as const)("rejects %s", (_, path, value) => {
    const { root, save } = fixture();
    save(path, value);
    expect(() => buildIndex(root)).toThrow(/Invalid avatar|ENOENT/);
  });
});
