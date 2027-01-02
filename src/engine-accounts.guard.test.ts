// An AI engine and its account belong to the installation (ADR 0017, item 4): no code or text gives a person an engine
// sign-in of their own. The routes' permissions are held by server/identity/engine-accounts.guard.test.ts.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("an engine's account is the installation's", () => {
  it("has no route or field for a person's own engine sign-in anywhere in the code", () => {
    const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "server", "shared", "src"], { encoding: "utf8" }).trim().split("\n")
      .filter((file) => /\.(ts|tsx)$/.test(file) && !/\.test\.tsx?$/.test(file) && existsSync(file));
    expect(files.length).toBeGreaterThan(500);
    expect(files.filter((file) => /\bown-auth\b|\bownSignIn\??:|\.ownSignIn\b/.test(readFileSync(file, "utf8")))).toEqual([]);
  });

  it("has no mode that keeps a person's engine sign-in apart from the installation's", () => {
    const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "server", "shared", "src"], { encoding: "utf8" }).trim().split("\n")
      .filter((file) => /\.(ts|tsx)$/.test(file) && !/\.test\.tsx?$/.test(file) && existsSync(file));
    expect(files.length).toBeGreaterThan(500);
    expect(files.filter((file) => /\bcommonSignIns\b|\bownSignIns\b|\bsettleOwnSignIns\b|\bown-sign-ins\b/.test(readFileSync(file, "utf8")))).toEqual([]);
  });

  it("has no text that offers a person an engine sign-in of their own", () => {
    const ENGINE = "(?:Claude|ChatGPT|Codex|Gemini|Grok|Qwen|Kimi|Hermes)";
    const offers = [
      new RegExp(`each person's own ${ENGINE}|personal ${ENGINE} (?:plan|account|subscription)|${ENGINE} subscription sign-in is your own|signed in with your own ${ENGINE}`, "i"),
      new RegExp(`assinatura do ${ENGINE} de cada pessoa|plano pessoal do ${ENGINE}|assinatura do ${ENGINE} é só seu|conectado com sua própria conta do ${ENGINE}`, "i"),
    ];
    for (const catalog of ["en", "pt-br"]) {
      const texts = Object.entries(JSON.parse(readFileSync(`src/locales/${catalog}.json`, "utf8")) as Record<string, string>);
      expect(texts.length).toBeGreaterThan(1_000);
      expect(texts.filter(([key, text]) => /^(?:engines|engineSetup|chat\.notice|serverError)\..*ownSignIn/i.test(key) || offers.some((offer) => offer.test(text))).map(([key]) => key), catalog).toEqual([]);
    }
  });
});
