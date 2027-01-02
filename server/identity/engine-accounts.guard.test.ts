// An AI engine and its account belong to the installation (ADR 0017, item 4): nobody signs in to an engine, or sets one
// up, for themselves. A person's own connections (apps, mail, GitHub) are another matter and stay with connections.own.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { judgeRoute, type Caller } from "./route-gate.ts";
import { ROUTE_PERMISSIONS } from "./route-permissions.ts";

const person = (permissions: readonly Permission[]): Caller => ({ kind: "person", permissions: new Set(permissions), credential: "browser" });
const EVERYTHING_ELSE = person(PERMISSIONS.filter((permission) => permission !== "providers.manage"));
const PROVIDERS = person(["providers.manage"]);

const ACCOUNT_ROUTES = [
  ["POST", "/api/instances/claude/auth/start"], ["POST", "/api/instances/claude/auth/complete"], ["POST", "/api/instances/claude/auth/cancel"],
  ["POST", "/api/instances/claude/auth/sign-out"], ["GET", "/api/instances/claude/auth/status"],
  ["PUT", "/api/instances/claude/credential"], ["DELETE", "/api/instances/claude/credential"],
  ["POST", "/api/instances/claude/credential/start"], ["POST", "/api/instances/claude/credential/complete"],
  ["PUT", "/api/instances/qwen/declaration"], ["DELETE", "/api/instances/qwen/declaration"],
  ["POST", "/api/instances/claude-accounts"], ["DELETE", "/api/instances/claude"], ["GET", "/api/instances/hidden"],
  // Asked for under any name, a sign-in of a person's own is an engine's like the others.
  ["POST", "/api/instances/claude/own-auth/start"],
] as const;

describe("an engine's account is the installation's", () => {
  it.each(ACCOUNT_ROUTES)("%s %s is for providers.manage only, whatever else a person holds", (method, path) => {
    expect(judgeRoute(method, path, EVERYTHING_ELSE)).toMatchObject({ allow: false, status: 403, permission: "providers.manage" });
    expect(judgeRoute(method, path, PROVIDERS).allow).toBe(true);
  });

  it("has no route to an engine under another permission: a member reads the list and nothing more", () => {
    const others = ROUTE_PERMISSIONS.filter((route) => route.path.startsWith("/api/instances") && route.rule !== "providers.manage");
    expect(others.map((route) => [route.path, route.methods, route.rule])).toEqual([["/api/instances", ["GET"], "base"]]);
  });

  it("has no route or field for a person's own engine sign-in anywhere in the code", () => {
    const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "server", "shared", "src"], { encoding: "utf8" }).trim().split("\n")
      .filter((file) => /\.(ts|tsx)$/.test(file) && !/\.test\.tsx?$/.test(file) && existsSync(file));
    expect(files.length).toBeGreaterThan(500);
    expect(files.filter((file) => /\bown-auth\b|\bownSignIn\??:|\.ownSignIn\b/.test(readFileSync(file, "utf8")))).toEqual([]);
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
