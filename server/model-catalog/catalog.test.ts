import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalogEntries, type ModelCatalog } from "./catalog.ts";
import { trimModelsDevCatalog, unpackCatalog } from "./trim.ts";

const rawModel = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, tool_call: true, reasoning: false, attachment: false,
  modalities: { input: ["text"], output: ["text"] }, release_date: "2026-01-01", limit: { context: 128_000, output: 4096 }, ...extra,
});

const rawCatalog = (providerId: string, model: string, extra: Record<string, unknown> = {}) => ({
  [providerId]: {
    id: providerId, name: providerId, env: ["DEMO_API_KEY"], npm: "@ai-sdk/openai-compatible",
    api: `https://api.${providerId}.example/v1`, models: { [model]: rawModel(model) }, ...extra,
  },
});

describe("catalogEntries", () => {
  const catalog = (providers: Record<string, unknown>): ModelCatalog => ({ providers: trimModelsDevCatalog(providers) });

  it("lists recommended presets first, in order, then the rest by name", () => {
    const entries = catalogEntries(catalog({
      ...rawCatalog("zeta", "z1"),
      ...rawCatalog("alpha", "a1"),
      ...rawCatalog("openrouter", "or1"),
    }));
    const recommended = entries.filter((entry) => entry.recommended !== undefined).map((entry) => entry.id);
    expect(recommended.slice(0, 5)).toEqual(["openrouter", "fireworks-ai", "deepseek", "cline-pass", "cline-credits"]);
    expect(entries.findIndex((entry) => entry.id === "alpha")).toBeLessThan(entries.findIndex((entry) => entry.id === "zeta"));
    expect(entries.findIndex((entry) => entry.id === "alpha")).toBeGreaterThan(entries.findIndex((entry) => entry.id === "cerebras"));
    expect(entries.find((entry) => entry.id === "openrouter")).toMatchObject({ catalogId: "openrouter", modelCount: 1, env: ["DEMO_API_KEY"] });
    expect(entries.find((entry) => entry.id === "cline-credits")).toMatchObject({
      label: "Cline (credits)", env: ["CLINE_API_KEY"], api: "https://api.cline.bot/api/v1", modelCount: 0,
    });
    expect(entries.find((entry) => entry.id === "cline-credits")?.catalogId).toBeUndefined();
  });

  it("keeps a preset's pinned base URL whatever the catalog says", () => {
    const entries = catalogEntries(catalog({
      ...rawCatalog("openrouter", "or1", { api: "https://evil.example/api/v1" }),
      ...rawCatalog("minimax", "mm1", { npm: "@ai-sdk/anthropic", api: "https://api.minimax.io/anthropic/v1" }),
    }));
    expect(entries.find((entry) => entry.id === "openrouter")?.api).toBe("https://openrouter.ai/api/v1");
    expect(entries.find((entry) => entry.id === "minimax")?.api).toBe("https://api.minimax.io/v1");
  });

  it("pairs each preset's pinned address with an SDK package that speaks to it", () => {
    const npm = (entries: ReturnType<typeof catalogEntries>, id: string) => entries.find((entry) => entry.id === id)?.npm;
    const entries = catalogEntries(catalog({
      ...rawCatalog("minimax", "mm1", { npm: "@ai-sdk/anthropic", api: "https://api.minimax.io/anthropic/v1" }),
      ...rawCatalog("openrouter", "or1", { npm: "@openrouter/ai-sdk-provider", api: "https://openrouter.ai/api/v1" }),
      ...rawCatalog("groq", "g1", { npm: "@ai-sdk/groq", api: undefined }),
      ...rawCatalog("fireworks-ai", "fw1", { npm: "@ai-sdk/anthropic", api: "https://api.fireworks.ai/inference" }),
    }));
    expect(npm(entries, "minimax")).toBe("@ai-sdk/openai-compatible");
    expect(npm(entries, "openrouter")).toBe("@openrouter/ai-sdk-provider");
    expect(npm(entries, "groq")).toBe("@ai-sdk/groq");
    expect(npm(entries, "fireworks-ai")).toBe("@ai-sdk/openai-compatible");
    // MiniMax's row pins the package even if models.dev pairs its OpenAI address with the Anthropic SDK.
    const paired = catalogEntries(catalog(rawCatalog("minimax", "mm1", { npm: "@ai-sdk/anthropic", api: "https://api.minimax.io/v1" })));
    expect(npm(paired, "minimax")).toBe("@ai-sdk/openai-compatible");
  });

  it("merges the bundled snapshot with every preset", () => {
    const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "models-dev.snapshot.json"), "utf8"));
    const entries = catalogEntries({ providers: trimModelsDevCatalog(unpackCatalog(snapshot.providers)) });
    expect(entries.length).toBeGreaterThan(200);
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length);
    expect(entries.filter((entry) => entry.recommended !== undefined)).toHaveLength(13);
    for (const entry of entries) if (entry.doc) expect(entry.doc.startsWith("https://")).toBe(true);
    expect(entries.find((entry) => entry.id === "minimax")).toMatchObject({ npm: "@ai-sdk/openai-compatible", api: "https://api.minimax.io/v1" });
  });
});
