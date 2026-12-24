import { describe, expect, it } from "vitest";

import { BUILT_IN_DRIVERS } from "./drivers/builtIn.ts";
import { CREDENTIAL_DECLARATIONS, declarationOf, declarationProblem, isCredentialEnvName, serverModeRefusalOf, type CredentialDeclaration } from "./credential-declaration.ts";

const token = `dmz_t0_${"a".repeat(48)}`;
const of = (driver: string, environment: Record<string, string> = {}, config?: unknown) => ({ driver, instanceId: `${driver}-test`, environment, ...(config === undefined ? {} : { config }) });

describe("every driver declares how its instances sign in", () => {
  it("each driver in the registry has a declaration, and no declaration names a driver that is gone", () => {
    const registered = BUILT_IN_DRIVERS.map((driver) => driver.driverKind).sort();
    expect(Object.keys(CREDENTIAL_DECLARATIONS).sort()).toEqual(registered);
  });

  it("a driver with no declaration is undeclared, and refused", () => {
    expect(declarationOf({ driver: "someNewEngine", instanceId: "x", environment: {} })).toBeNull();
    expect(serverModeRefusalOf({ driver: "someNewEngine", instanceId: "x", environment: {} })).toBe("undeclared");
  });

  it("without the instance's environment, each driver gets the worst class it admits", () => {
    const worst: Record<string, CredentialDeclaration> = {
      claudeAgent: "subscription-login", codex: "subscription-login", geminiAgent: "subscription-login", opencodeGo: "subscription-login",
      piAgent: "subscription-login", ompAgent: "subscription-login", grokBuild: "unbrokered-key", qwenAgent: "unbrokered-key",
      "openai-compat": "server-held-key", groq: "server-held-key",
    };
    for (const [driver, declaration] of Object.entries(worst)) expect(declarationOf({ driver, instanceId: driver }), driver).toBe(declaration);
  });
});

describe("the class of an instance (inventory part A, Q180 to Q187)", () => {
  it("Claude: a subscription by default, a covered key on the API key, an endpoint or the organization's models, and Bedrock refused (Q180)", () => {
    expect(declarationOf(of("claudeAgent"))).toBe("subscription-login");
    expect(declarationOf(of("claudeAgent", { CLAUDE_CODE_OAUTH_TOKEN: "oauth-test" }, { requireApiKey: true }))).toBe("subscription-login");
    expect(declarationOf(of("claudeAgent", { ANTHROPIC_API_KEY: "sk-ant-test" }, { requireApiKey: true }))).toBe("brokered-key");
    expect(declarationOf(of("claudeAgent", { ANTHROPIC_API_KEY: "sk-ant-test", ANTHROPIC_BASE_URL: "https://llm.acme.test" }, { requireApiKey: true, endpointModels: ["claude-x"] }))).toBe("brokered-key");
    expect(declarationOf(of("claudeAgent", { ANTHROPIC_AUTH_TOKEN: "hosted-test", ANTHROPIC_BASE_URL: "https://llm.acme.test" }, { managed: true }))).toBe("brokered-key");
    expect(declarationOf(of("claudeAgent", { AWS_PROFILE: "acme", CLAUDE_CODE_USE_BEDROCK: "1" }, { bedrock: true, endpointModels: ["claude-x"] }))).toBe("unbrokered-key");
    // A subscription instance with a key beside it is still a subscription: the worst decides.
    expect(declarationOf(of("claudeAgent", { ANTHROPIC_API_KEY: "sk-ant-test" }))).toBe("subscription-login");
  });

  it("Codex: its own sign-in and the ChatGPT plan are subscriptions; the direct endpoint and the organization's models are keys the broker covers", () => {
    expect(declarationOf(of("codex"))).toBe("subscription-login");
    expect(declarationOf(of("codex", {}, { authMode: "chatgpt-plan" }))).toBe("subscription-login");
    expect(declarationOf(of("codex", { DMZBOT_CODEX_API_KEY: "sk-test" }, { endpoint: { url: "https://llm.acme.test/v1" } }))).toBe("brokered-key");
    expect(declarationOf(of("codex", { DMZBOT_COMPANY_API_KEY: "sk-test" }, { managed: { url: "https://llm.acme.test/v1" } }))).toBe("brokered-key");
    expect(declarationOf(of("codex", { DMZBOT_CHATGPT_TOKEN: "plan-test" }, { endpoint: { url: "https://llm.acme.test/v1" } }))).toBe("subscription-login");
  });

  it("Gemini: GEMINI_API_KEY is covered; GOOGLE_API_KEY (Vertex, Q183) is not; no key is the Google sign-in", () => {
    expect(declarationOf(of("geminiAgent", { GEMINI_API_KEY: "gm-test" }))).toBe("brokered-key");
    expect(declarationOf(of("geminiAgent", { GOOGLE_API_KEY: "gm-test" }))).toBe("unbrokered-key");
    expect(declarationOf(of("geminiAgent", { GEMINI_API_KEY: "gm-test", GOOGLE_GENAI_USE_VERTEXAI: "true" }))).toBe("unbrokered-key");
    expect(declarationOf(of("geminiAgent"))).toBe("subscription-login");
  });

  it("OpenCode, omp and Pi: no key is no credential, and any key makes the whole instance one the broker does not cover (Q184)", () => {
    for (const driver of ["opencodeGo", "ompAgent", "piAgent"]) {
      expect(declarationOf(of(driver)), driver).toBe("none");
      expect(declarationOf(of(driver, { OPENCODE_API_KEY: "oc-test" })), driver).toBe("unbrokered-key");
      expect(declarationOf(of(driver, { OPENAI_API_KEY: "sk-test" })), driver).toBe("unbrokered-key");
    }
  });

  it("engines that sign in or take a key of their own: the key is not covered, no key is a subscription", () => {
    const keys: Record<string, string> = {
      droidAgent: "FACTORY_API_KEY", clineAgent: "CLINE_API_KEY", copilotAgent: "COPILOT_GITHUB_TOKEN", commandCodeAgent: "COMMAND_CODE_API_KEY",
      qoderAgent: "QODER_PERSONAL_ACCESS_TOKEN", kiroAgent: "KIRO_API_KEY", devinAgent: "WINDSURF_API_KEY", mistralVibeAgent: "MISTRAL_API_KEY", museCode: "META_API_KEY",
    };
    for (const [driver, key] of Object.entries(keys)) {
      expect(declarationOf(of(driver, { [key]: "key-test" })), driver).toBe("unbrokered-key");
      expect(declarationOf(of(driver)), driver).toBe("subscription-login");
    }
    expect(declarationOf(of("copilotAgent", { GH_TOKEN: "gh-test" }))).toBe("unbrokered-key");
    expect(declarationOf(of("copilotAgent", { GITHUB_TOKEN: "gh-test" }))).toBe("unbrokered-key");
  });

  it("sign-in only engines are subscriptions", () => {
    for (const driver of ["grokAgent", "kimiAgent", "antigravityAgent", "minimaxCodeAgent"]) expect(declarationOf(of(driver)), driver).toBe("subscription-login");
  });

  it("refused always: Grok Build and Devin (key by the ACP authenticate), DeepSeek, Qwen, Hermes and a custom ACP (Q185)", () => {
    for (const driver of ["grokBuild", "deepseekAgent", "qwenAgent", "hermesAgent", "customAcp"]) {
      expect(declarationOf(of(driver)), driver).toBe("unbrokered-key");
      expect(serverModeRefusalOf(of(driver)), driver).toBe("unbrokered-key");
    }
    expect(serverModeRefusalOf(of("devinAgent", { WINDSURF_API_KEY: "key-test" }))).toBe("unbrokered-key");
  });

  it("providers by API keep their key in the server's process (Q186); Ollama without a key has none", () => {
    for (const driver of ["grok", "mistral", "cerebras", "groq", "greenference", "modelgo", "meta", "minimax"]) {
      expect(declarationOf(of(driver, { GROQ_API_KEY: "key-test" })), driver).toBe("server-held-key");
    }
    expect(declarationOf(of("openai-compat", { DMZ_OPENAI_API_KEY: "sk-test" }, { url: "https://api.openai.com/v1", apiKeyEnv: "DMZ_OPENAI_API_KEY" }))).toBe("server-held-key");
    expect(declarationOf(of("openai-compat", {}, { url: "http://127.0.0.1:11434/v1" }))).toBe("none");
  });

  it("a credential is known by its name in any case and by every usual suffix, and its value makes the instance one the broker does not cover", () => {
    const credentials = ["openai_api_key", "Gitlab_Token", "GITLAB_PAT", "DB_PASSWD", "SERVICE_AUTH", "GITHUB_OAUTH", "R2_ACCESS_KEY_ID", "GCP_KEYFILE",
      "SSH_KEY_FILE", "SSH_PRIVATE_KEY", "db_password", "claude_code_oauth_token"];
    for (const name of credentials) {
      expect(isCredentialEnvName(name), name).toBe(true);
      expect(declarationOf(of("opencodeGo", { [name]: "value-test" })), name).not.toBe("none");
    }
    expect(declarationOf(of("opencodeGo", { openai_api_key: "sk-test" }))).toBe("unbrokered-key");
    // The broker rewrites only the exact name the CLI reads: the same key in lower case stays raw, so it is not covered.
    expect(declarationOf(of("claudeAgent", { anthropic_api_key: "sk-ant-test" }, { requireApiKey: true }))).toBe("unbrokered-key");
    expect(declarationOf(of("openai-compat", { my_api_key: "sk-test" }, { url: "https://llm.acme.test/v1" }))).toBe("server-held-key");
  });

  it("a common setting is no credential", () => {
    const settings = ["NODE_ENV", "LANG", "PATH", "HOME", "CODEX_HOME", "CLAUDE_CONFIG_DIR", "ANTHROPIC_BASE_URL", "OPENAI_COMPAT", "DMZ_EXTRA_PATH", "GIT_AUTHOR_NAME", "CLAUDE_CODE_MAX_OUTPUT_TOKENS"];
    for (const name of settings) expect(isCredentialEnvName(name), name).toBe(false);
    expect(declarationOf(of("opencodeGo", Object.fromEntries(settings.map((name) => [name, "value-test"]))))).toBe("none");
  });

  it("a broker token is not a key, and a blank value is none", () => {
    expect(declarationOf(of("opencodeGo", { OPENAI_API_KEY: token, OPENCODE_API_KEY: "  " }))).toBe("none");
  });
});

describe("serverModeRefusalOf", () => {
  it("passes no credential, a covered key and a key the server keeps; refuses a key the broker does not cover and a subscription", () => {
    expect(serverModeRefusalOf(of("opencodeGo"))).toBeNull();
    expect(serverModeRefusalOf(of("claudeAgent", { ANTHROPIC_API_KEY: "sk-ant-test" }, { requireApiKey: true }))).toBeNull();
    expect(serverModeRefusalOf(of("groq", { GROQ_API_KEY: "key-test" }))).toBeNull();
    expect(serverModeRefusalOf(of("droidAgent", { FACTORY_API_KEY: "key-test" }))).toBe("unbrokered-key");
    expect(serverModeRefusalOf(of("claudeAgent"))).toBe("subscription-login");
    expect(serverModeRefusalOf(of("codex", {}, { authMode: "chatgpt-plan" }))).toBe("subscription-login");
  });

  it("an engine instance by key, or with no credential, is refused when its engine's sign-in file is in the server's HOME", () => {
    const signedIn = { loginFilePresent: (driver: string) => driver === "claudeAgent" || driver === "opencodeGo" };
    expect(serverModeRefusalOf(of("claudeAgent", { ANTHROPIC_API_KEY: "sk-ant-test" }, { requireApiKey: true }), signedIn)).toBe("subscription-login");
    expect(serverModeRefusalOf(of("opencodeGo"), signedIn)).toBe("subscription-login");
    expect(serverModeRefusalOf(of("geminiAgent", { GEMINI_API_KEY: "gm-test" }), signedIn)).toBeNull();
  });

  it("a provider by API never asks for a sign-in file: its key stays in the server", () => {
    const asked: string[] = [];
    expect(serverModeRefusalOf(of("groq", { GROQ_API_KEY: "key-test" }), { loginFilePresent: (driver) => { asked.push(driver); return true; } })).toBeNull();
    expect(asked).toEqual([]);
  });
});

const declaration = { keyEnv: "ACME_API_KEY", header: "authorization", baseUrlEnv: "ACME_BASE_URL", baseUrl: "https://llm.acme.test/v1", models: ["m1"] };

describe("an instance with a provider declaration (ADR 0024 §1)", () => {
  const declared = (driver: string, value: unknown = declaration, environment: Record<string, string> = {}, config: Record<string, unknown> = {}) =>
    of(driver, environment, { ...config, declaration: value });

  it("a complete declaration is a key the broker covers, on every engine that admits one", () => {
    for (const driver of ["customAcp", "qwenAgent", "hermesAgent", "codex"]) {
      expect(declarationOf(declared(driver)), driver).toBe("brokered-key");
      expect(serverModeRefusalOf(declared(driver)), driver).toBeNull();
    }
    // The key the server put in the environment is the one the broker takes over.
    expect(declarationOf(declared("customAcp", declaration, { ACME_API_KEY: "key-test" }))).toBe("brokered-key");
    expect(declarationOf(declared("kimiAgent", { ...declaration, keyEnv: "KIMI_MODEL_API_KEY", baseUrlEnv: "KIMI_MODEL_BASE_URL" }, { KIMI_MODEL_API_KEY: "key-test" }))).toBe("brokered-key");
  });

  it("an engine that reads the address from a file needs no base URL variable; any other does", () => {
    const { baseUrlEnv: _, ...noEnv } = declaration;
    for (const driver of ["qwenAgent", "hermesAgent", "codex"]) expect(declarationOf(declared(driver, noEnv)), driver).toBe("brokered-key");
    for (const driver of ["customAcp", "kimiAgent"]) expect(declarationOf(declared(driver, noEnv)), driver).toBe("unbrokered-key");
  });

  it("Codex takes only a declaration it can send: its models and a Bearer key", () => {
    expect(declarationProblem("codex", { ...declaration, header: "x-api-key" })).toBe("serverError.provider.codexHeader");
    expect(declarationOf(declared("codex", { ...declaration, header: "x-api-key" }))).toBe("unbrokered-key");
    expect(declarationOf(declared("codex", { ...declaration, models: undefined }))).toBe("unbrokered-key");
  });

  it("Kimi takes only the names it reads", () => {
    const names = { ...declaration, keyEnv: "KIMI_MODEL_API_KEY", baseUrlEnv: "KIMI_MODEL_BASE_URL" };
    expect(declarationOf(declared("kimiAgent", names))).toBe("brokered-key");
    for (const value of [declaration, { ...names, keyEnv: "ACME_API_KEY" }, { ...names, baseUrlEnv: "ACME_BASE_URL" }]) {
      expect(declarationOf(declared("kimiAgent", value))).toBe("unbrokered-key");
      expect(declarationProblem("kimiAgent", value)).toBe("serverError.provider.kimiNames");
    }
    expect(declarationProblem("kimiAgent", names)).toBeNull();
    expect(declarationProblem("customAcp", declaration)).toBeNull();
  });

  it("an engine that lists no models of its own needs them in the declaration", () => {
    const { models: _, ...none } = declaration;
    for (const driver of ["qwenAgent", "hermesAgent", "kimiAgent"]) {
      for (const value of [none, { ...none, models: [] }, { ...none, models: ["has space"] }]) expect(declarationOf(declared(driver, value)), driver).toBe("unbrokered-key");
    }
    for (const driver of ["customAcp"]) expect(declarationOf(declared(driver, none)), driver).toBe("brokered-key");
  });

  it("an incomplete or unusable declaration is a key the broker does not cover", () => {
    const bad: Array<[string, unknown]> = [
      ["no keyEnv", { ...declaration, keyEnv: undefined }],
      ["a keyEnv that is no credential's name", { ...declaration, keyEnv: "ACME_HOST" }],
      ["a keyEnv that is a subscription's", { ...declaration, keyEnv: "CLAUDE_CODE_OAUTH_TOKEN" }],
      ["a keyEnv that switches the engine to an uncovered sign-in", { ...declaration, keyEnv: "AWS_ACCESS_KEY_ID" }],
      ["no header", { ...declaration, header: "" }],
      ["a header that is no header name", { ...declaration, header: "x api\r\nkey" }],
      ["no baseUrl", { ...declaration, baseUrl: undefined }],
      ["a baseUrl that is no address", { ...declaration, baseUrl: "llm.acme.test" }],
      ["a baseUrl with a password", { ...declaration, baseUrl: "https://a:b@llm.acme.test" }],
      ["a baseUrl of another scheme", { ...declaration, baseUrl: "file:///etc/passwd" }],
      ["a baseUrlEnv that is a credential's name", { ...declaration, baseUrlEnv: "OTHER_API_KEY" }],
      ["a baseUrlEnv that is the keyEnv", { ...declaration, baseUrlEnv: "ACME_API_KEY" }],
      ["an internal that is no boolean", { ...declaration, internal: "yes" }],
      ["no object", "https://llm.acme.test"],
    ];
    for (const [what, value] of bad) expect(serverModeRefusalOf(declared("customAcp", value)), what).toBe("unbrokered-key");
  });

  it("another key in the environment, a subscription and a sign-in file still refuse it", () => {
    expect(declarationOf(declared("customAcp", declaration, { OTHER_API_KEY: "key-test" }))).toBe("unbrokered-key");
    expect(declarationOf(declared("codex", declaration, { DMZBOT_CHATGPT_TOKEN: "plan-test" }))).toBe("subscription-login");
    expect(declarationOf(declared("codex", declaration, {}, { authMode: "chatgpt-plan" }))).toBe("subscription-login");
    expect(serverModeRefusalOf(declared("customAcp"), { loginFilePresent: () => true })).toBe("subscription-login");
  });

  it("an engine that admits none ignores it", () => {
    expect(declarationOf(declared("droidAgent"))).toBe("subscription-login");
    expect(declarationOf(declared("grokBuild"))).toBe("unbrokered-key");
  });
});

describe("a subscription the server holds (ADR 0017, F8 and F9)", () => {
  const held = { serverSubscription: () => true };
  const plan = of("codex", {}, { authMode: "chatgpt-plan" });

  it("is accepted for Claude and the ChatGPT plan, only when the server says it holds the credential", () => {
    for (const instance of [of("claudeAgent"), plan]) {
      expect(declarationOf(instance, held), instance.driver).toBe("brokered-subscription");
      expect(serverModeRefusalOf(instance, held), instance.driver).toBeNull();
      expect(serverModeRefusalOf(instance), instance.driver).toBe("subscription-login");
      expect(serverModeRefusalOf(instance, { serverSubscription: () => false }), instance.driver).toBe("subscription-login");
    }
  });

  it("is not Codex's own sign-in, nor any other engine's", () => {
    for (const instance of [of("codex"), of("grokAgent"), of("kimiAgent"), of("geminiAgent")]) expect(serverModeRefusalOf(instance, held), instance.driver).toBe("subscription-login");
  });

  it("a raw token or key beside it still refuses it, and so does a sign-in file in HOME", () => {
    expect(serverModeRefusalOf(of("claudeAgent", { CLAUDE_CODE_OAUTH_TOKEN: "oauth-test" }), held)).toBe("subscription-login");
    expect(serverModeRefusalOf(of("claudeAgent", { XAI_API_KEY: "key-test" }), held)).toBe("unbrokered-key");
    expect(serverModeRefusalOf(of("claudeAgent", { CLAUDE_CODE_OAUTH_TOKEN: token }), held)).toBeNull();
    expect(serverModeRefusalOf(of("claudeAgent"), { ...held, loginFilePresent: () => true })).toBe("subscription-login");
  });

  it("changes nothing about a key the broker covers, or one it does not", () => {
    expect(declarationOf(of("claudeAgent", { ANTHROPIC_API_KEY: "sk-ant-test" }, { requireApiKey: true }), held)).toBe("brokered-key");
    expect(declarationOf(of("claudeAgent", {}, { bedrock: true }), held)).toBe("unbrokered-key");
  });
});
