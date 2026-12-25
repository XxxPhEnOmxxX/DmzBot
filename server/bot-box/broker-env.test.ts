import { describe, expect, it } from "vitest";

import { BROKERED_PROVIDERS, brokerRewrite, declaredRewrite, usableUpstream, type DeclaredCredential } from "./broker-env.ts";

const token = `dmz_t0_${"a".repeat(48)}`;

describe("the broker's rewrite of a spawn's environment", () => {
  it("replaces each provider key with the token and points its base URL at the broker, keeping the real key in the grant", () => {
    const { env, grants, unbrokered } = brokerRewrite({
      PATH: "/usr/bin", ANTHROPIC_API_KEY: "sk-ant-real", OPENAI_API_KEY: "sk-openai-real", OPENAI_BASE_URL: "https://openrouter.ai/api/v1/",
      GEMINI_API_KEY: "gm-real", XAI_API_KEY: "xai-real", DMZ_COMMS_TOKEN: "cap",
    }, token, 18080);
    expect(env).toEqual({
      PATH: "/usr/bin", DMZ_COMMS_TOKEN: "cap", XAI_API_KEY: "xai-real",
      ANTHROPIC_API_KEY: token, ANTHROPIC_BASE_URL: `http://127.0.0.1:18080/b/${token}/anthropic`,
      OPENAI_API_KEY: token, OPENAI_BASE_URL: `http://127.0.0.1:18080/b/${token}/openai`,
      GEMINI_API_KEY: token, GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:18080/b/${token}/gemini`,
    });
    expect(grants).toEqual({
      anthropic: { upstream: "https://api.anthropic.com", headers: { "x-api-key": "sk-ant-real" } },
      openai: { upstream: "https://openrouter.ai/api/v1", headers: { authorization: "Bearer sk-openai-real" } },
      gemini: { upstream: "https://generativelanguage.googleapis.com", headers: { "x-goog-api-key": "gm-real" } },
    });
    expect(unbrokered).toEqual(["XAI_API_KEY"]);
    for (const key of ["sk-ant-real", "sk-openai-real", "gm-real"]) expect(JSON.stringify(env)).not.toContain(key);
  });

  it("changes nothing without a key, and leaves a token or a broker address alone", () => {
    expect(brokerRewrite({ PATH: "/usr/bin", ANTHROPIC_BASE_URL: "https://proxy.example" }, token, 1)).toEqual({ env: { PATH: "/usr/bin", ANTHROPIC_BASE_URL: "https://proxy.example" }, grants: {}, unbrokered: [] });
    const already = { ANTHROPIC_API_KEY: token, ANTHROPIC_BASE_URL: `http://127.0.0.1:18080/b/${token}/anthropic` };
    expect(brokerRewrite(already, `dmz_t0_${"b".repeat(48)}`, 18080)).toEqual({ env: already, grants: {}, unbrokered: [] });
    const looped = { ANTHROPIC_API_KEY: "sk-real", ANTHROPIC_BASE_URL: `http://127.0.0.1:18080/b/${token}/anthropic` };
    expect(brokerRewrite(looped, token, 18080).grants).toEqual({});
  });

  it("a bearer-style Anthropic token and a bad base URL", () => {
    const { env, grants } = brokerRewrite({ ANTHROPIC_AUTH_TOKEN: "oauth-real", ANTHROPIC_BASE_URL: "ftp://x" }, token, 2);
    expect(grants).toEqual({ "anthropic-token": { upstream: "https://api.anthropic.com", headers: { authorization: "Bearer oauth-real" } } });
    expect(env.ANTHROPIC_AUTH_TOKEN).toBe(token);
    expect(usableUpstream("https://u:p@host/", "https://d")).toBe("https://d");
    expect(usableUpstream("https://host/v1/", "https://d")).toBe("https://host/v1");
    expect(usableUpstream(undefined, "https://d")).toBe("https://d");
    expect(BROKERED_PROVIDERS.map((provider) => provider.name)).toEqual(["anthropic", "anthropic-token", "openai", "gemini", "google"]);
  });

  it("two keys behind one base URL share one grant with both headers, and neither stays raw in the box", () => {
    // A Claude endpoint for a non-Anthropic address sets both; Ollama answers only the bearer.
    const { env, grants } = brokerRewrite({
      ANTHROPIC_API_KEY: "ol-real", ANTHROPIC_AUTH_TOKEN: "ol-real", ANTHROPIC_BASE_URL: "https://ollama.com",
      GEMINI_API_KEY: "gm-real", GOOGLE_API_KEY: "gg-real",
    }, token, 3);
    expect(grants.anthropic).toEqual({ upstream: "https://ollama.com", headers: { "x-api-key": "ol-real", authorization: "Bearer ol-real" } });
    expect(grants.gemini).toEqual({ upstream: "https://generativelanguage.googleapis.com", headers: { "x-goog-api-key": "gm-real" } });
    expect(Object.keys(grants).sort()).toEqual(["anthropic", "gemini"]);
    expect(env).toEqual({
      ANTHROPIC_API_KEY: token, ANTHROPIC_AUTH_TOKEN: token, ANTHROPIC_BASE_URL: `http://127.0.0.1:3/b/${token}/anthropic`,
      GEMINI_API_KEY: token, GOOGLE_API_KEY: token, GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:3/b/${token}/gemini`,
    });
  });

  it("names every key the inventory found the broker does not cover (2026-12-13-05, Q205)", () => {
    const keys = ["DEEPSEEK_API_KEY", "COMMAND_CODE_API_KEY", "KIRO_API_KEY", "WINDSURF_API_KEY", "COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN",
      "DMZBOT_CODEX_API_KEY", "DMZBOT_COMPANY_API_KEY", "DMZBOT_CHATGPT_TOKEN"];
    const { env, unbrokered } = brokerRewrite(Object.fromEntries(keys.map((name) => [name, "key-test"])), token, 4);
    expect([...unbrokered].sort()).toEqual([...keys].sort());
    expect(env).toEqual(Object.fromEntries(keys.map((name) => [name, "key-test"])));
  });
});

describe("the rewrite for declared providers", () => {
  const current = async () => "the-real-secret";
  const qwen: DeclaredCredential = { name: "declared", keyEnv: "QWEN_KEY", header: "authorization", baseUrl: "https://model.example/v1/", current };
  const kimi: DeclaredCredential = { name: "declared-kimi", keyEnv: "KIMI_MODEL_API_KEY", header: "X-Api-Key", baseUrlEnv: "KIMI_MODEL_BASE_URL", baseUrl: "http://models.local:8000", internal: true, current };

  it("puts the token under the key's name, the broker under the address's name, and keeps the secret out of both", () => {
    const { env, grants } = declaredRewrite({ PATH: "/usr/bin", QWEN_KEY: "stale-real-value" }, [qwen, kimi], token, 18080);
    expect(env).toEqual({ PATH: "/usr/bin", QWEN_KEY: token, KIMI_MODEL_API_KEY: token, KIMI_MODEL_BASE_URL: `http://127.0.0.1:18080/b/${token}/declared-kimi` });
    expect(grants).toEqual({
      declared: { upstream: "https://model.example/v1", headers: {}, header: "authorization", current: expect.any(Function) },
      "declared-kimi": { upstream: "http://models.local:8000", headers: {}, header: "x-api-key", current: expect.any(Function), internal: { host: "models.local", port: 8000 } },
    });
    expect(JSON.stringify([env, grants])).not.toContain("the-real-secret");
  });

  it("asks for the key with the declaration the grant sends to, so a key saved for another destination is not given", async () => {
    const asked: unknown[] = [];
    const current: DeclaredCredential["current"] = async (declaration) => { asked.push(declaration); return "the-real-secret"; };
    const { grants } = declaredRewrite({}, [{ ...kimi, current }], token, 1);
    await grants["declared-kimi"]!.current!();
    expect(asked).toEqual([{ keyEnv: "KIMI_MODEL_API_KEY", header: "X-Api-Key", baseUrlEnv: "KIMI_MODEL_BASE_URL", baseUrl: "http://models.local:8000", internal: true }]);
  });

  it("derives the internal port from the scheme when the address names none, and unbrackets an IPv6 host", () => {
    const at = (baseUrl: string) => declaredRewrite({}, [{ ...kimi, baseUrl }], token, 1).grants["declared-kimi"]!.internal;
    expect(at("https://models.local/v1")).toEqual({ host: "models.local", port: 443 });
    expect(at("http://[fd12::1]/v1")).toEqual({ host: "fd12::1", port: 80 });
  });

  it.each([
    ["a name the broker already uses", { name: "openai" }],
    ["the github grant's name", { name: "github" }],
    ["an address that is no http address", { baseUrl: "file:///etc/passwd" }],
    ["an address that carries a credential", { baseUrl: "http://a:b@models.local" }],
  ])("refuses %s", (_label, change) => {
    expect(() => declaredRewrite({}, [{ ...qwen, ...change }], token, 1)).toThrow();
  });

  it("refuses two declarations under one grant name", () => {
    expect(() => declaredRewrite({}, [qwen, { ...qwen, keyEnv: "OTHER_KEY" }], token, 1)).toThrow();
  });
});
