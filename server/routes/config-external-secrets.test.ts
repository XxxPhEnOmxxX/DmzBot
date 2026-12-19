// "Save with the keys kept outside config.json" (PUT /api/config?secretStorage=external) must never leave a secret in
// config.json: every credential field the save knows is written back as an empty tombstone, so no older plaintext copy
// survives the merge. This was proved by electron/workspace-credentials-save.node-test.mjs, which goes with the desktop
// app (2026-12-14-26, passo 6); the list below is the one that test read from the desktop's credential table.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const configRoutes = readFileSync(new URL("./config.ts", import.meta.url), "utf8");

const SECRET_FIELDS: [section: string, field: string][] = [
  ["openai", "key"],
  ["anthropic", "key"],
  ["openrouter", "key"],
  ["mistral", "key"],
  ["minimax", "key"],
  ["cerebras", "key"],
  ["groq", "key"],
  ["greenference", "key"],
  ["modelgo", "key"],
  ["meta", "key"],
  ["deepseek", "key"],
  ["openaiCompat", "key"],
  ["xai", "key"],
  ["box", "token"],
  ["tts", "key"],
  ["tts", "fishKey"],
  ["tts", "geminiKey"],
  ["tts", "cartesiaKey"],
  ["decider", "key"],
  ["decider", "openrouterKey"],
  ["decider", "workersAiToken"],
  ["decider", "customKey"],
  ["imageGen", "key"],
  ["imageGen", "customApiKey"],
  ["imageGen", "geminiKey"],
  ["live", "key"],
  ["treg", "key"],
  ["postiz", "key"],
  ["opencodeGo", "apiKey"],
  ["composio", "apiKey"],
];

describe("the external secret save", () => {
  it.each(SECRET_FIELDS)("never leaves %s.%s in config.json", (section, field) => {
    expect(
      configRoutes.includes(`if (persisted.${section}?.${field} !== undefined) persisted.${section}.${field} = "";`),
      `${section}.${field} has no tombstone in the secretStorage=external save`,
    ).toBe(true);
  });
});
