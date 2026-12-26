// The local model each engine injected by itself (Ollama, LM Studio and the like on the server's own machine) was retired
// in 2026-12-14-27 (F13, Q832): a model inside the company is a declared provider with an internal address, which only
// the sandbox's broker reaches. The "Other (OpenAI-compatible)" engine, which runs in the server, is not part of it.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const SELF = "scripts/testing/local-inject-retired.test.ts";
const NAMES = ["local-inject", "local-models-once", "mergeLocalInject", "decodeInjectId", "applyClaudeInject", "codexLocalProviderArgs", "withLocalContext", "InjectModel(", "InjectProvider(", "InjectAlias(", "InjectSlug("];

const files = (): string[] => execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "server", "src", "shared", "scripts"], { cwd: ROOT, encoding: "utf8" })
  .split("\n").filter((file) => file !== "" && file !== SELF && /\.(ts|tsx|mjs)$/.test(file));

describe("the retired local model injection", () => {
  it("is named by no code", () => {
    const left = files().filter((file) => existsSync(new URL(file, ROOT))).flatMap((file) => {
      const text = readFileSync(new URL(file, ROOT), "utf8");
      return NAMES.filter((name) => text.includes(name)).map((name) => `${file}: ${name}`);
    });
    expect(left).toEqual([]);
  });
});
