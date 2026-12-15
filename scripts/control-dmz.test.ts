// What crosses from the launching shell into a fixture server: only what a
// test scripted on purpose. A real OpenAI key must never reach a fixture that
// could send it to OpenAI.
import { once } from "node:events";
import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz, verificationServerEnvironment, type VerificationServer } from "./control-dmz.ts";
import { fixtureApi } from "../server/testing/fixture-fetch.ts";
import { prepareUiFixture } from "./testing/control-dmz-ui.ts";

const childEnv = (parentEnv: NodeJS.ProcessEnv) => verificationServerEnvironment(parentEnv, join(tmpdir(), "dmz-fixture-env"), 9100);

describe("a fixture driven from a real browser", () => {
  it("trusts this machine's browsers as `pnpm dev` does, unless the caller tests the sign-in", () => {
    expect(childEnv({}).DMZ_DEV_TRUST_LOCAL_BROWSER).toBe("1");
    expect(childEnv({ DMZ_DEV_TRUST_LOCAL_BROWSER: "0" })).not.toHaveProperty("DMZ_DEV_TRUST_LOCAL_BROWSER");
  });

  it("boots on the bundled model list, never the one published on main", () => {
    expect(childEnv({}).DMZ_DISABLE_MODEL_MANIFEST_FETCH).toBe("1");
    expect(childEnv({ DMZ_DISABLE_MODEL_MANIFEST_FETCH: "0" }).DMZ_DISABLE_MODEL_MANIFEST_FETCH).toBe("1");
  });

  it("checks every narrowed save of bots.json against the whole serialization", () => {
    expect(childEnv({}).DMZ_BOTS_SAVE_CHECK).toBe("1");
  });
});

describe("a fixture in server mode", () => {
  const BOX_KEY = "k".repeat(32);

  it("is chosen by the launcher, never by the parent shell, and leaves the test box hook to the caller", () => {
    const local = childEnv({ DMZ_MODE: "server", DMZ_PUBLIC_URL: "https://elsewhere.example.test" });
    expect(local).not.toHaveProperty("DMZ_MODE");
    expect(local).not.toHaveProperty("DMZ_PUBLIC_URL");
    const server = verificationServerEnvironment({ DMZ_MODE: "local", DMZ_DEV_TRUST_LOCAL_BROWSER: "1" }, join(tmpdir(), "dmz-fixture-env"), 9100, { serverMode: true });
    expect(server).toMatchObject({ DMZ_MODE: "server", DMZ_PUBLIC_URL: "https://dmz.example.test", DMZ_SIGNIN_SMTP_URL: "smtp://127.0.0.1:9" });
    expect(server).not.toHaveProperty("DMZ_DEV_TRUST_LOCAL_BROWSER");
    expect(server).not.toHaveProperty("DMZ_TEST_BOT_BOX_KEY");
    const boxed = (key: string) => verificationServerEnvironment({ DMZ_TEST_BOT_BOX_KEY: key }, join(tmpdir(), "dmz-fixture-env"), 9100, { serverMode: true });
    expect(boxed(BOX_KEY).DMZ_TEST_BOT_BOX_KEY).toBe(BOX_KEY);
    expect(boxed("1")).not.toHaveProperty("DMZ_TEST_BOT_BOX_KEY");
  });

  it("gives up on a request when the launcher's deadline passes, as fetch does in local mode", async () => {
    const stuck = createServer(() => { /* never answers */ });
    stuck.listen(0, "127.0.0.1");
    await once(stuck, "listening");
    try {
      const { port } = stuck.address() as { port: number };
      const started = Date.now();
      await expect(fixtureApi(`http://127.0.0.1:${port}`, null)("GET", "/api/bots", undefined, { signal: AbortSignal.timeout(200) })).rejects.toThrow();
      expect(Date.now() - started).toBeLessThan(5_000);
    } finally {
      stuck.closeAllConnections();
      stuck.close();
    }
  }, 10_000);

  describe("launched", () => {
    let server: VerificationServer;
    beforeAll(async () => { server = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true }); }, 120_000);
    afterAll(async () => { await server?.close(); });

    it("refuses a request without a credential, straight to it or through the proxy", async () => {
      expect([401, 403]).toContain((await fetch(`${server.info.url}/api/config`)).status);
      expect([401, 403]).toContain((await server.api!("GET", "/api/config", undefined, { as: null })).status);
      // The plan's 403 came from the Q313 experiment; today every request without a session is a 401 "sign in".
      expect([401, 403]).toContain((await server.api!("POST", "/api/bots", { name: "x" }, { as: null })).status);
    });

    it("drives the everyday verbs with the handle's token", async () => {
      const env = server.auth!.env;
      const created = await runControlDmz(["new-bot", "--name", "Token Verb Bot"], { env }) as { bot: { id: string } };
      const botId = created.bot.id;
      expect(await runControlDmz(["send", "--bot", botId, "--text", "hello from the token"], { env })).toMatchObject({ success: true, botId });
      expect(await runControlDmz(["wait", "--bot", botId, "--timeout", "60"], { env })).toMatchObject({ status: "settled" });
      expect(JSON.stringify(await runControlDmz(["messages", "--bot", botId], { env }))).toContain("hello from the token");
    }, 120_000);

    it("sets a feature flag through the owner's session, which the token may not", async () => {
      const asToken = await fetch(`${server.info.url}/api/config`, {
        method: "PATCH", headers: { authorization: `Bearer ${server.auth!.token}`, "content-type": "application/json" },
        body: JSON.stringify({ features: { showToolCalls: true } }),
      });
      expect(asToken.status).toBe(403);
      const handlePath = join(server.info.dataDir, "ui.json");
      writeFileSync(handlePath, JSON.stringify({
        url: server.info.url, previewUrl: server.info.url, session: "unused", binary: "unused", home: server.info.dataDir,
        botId: "unused", logPath: server.info.logPath, chrome: null, cookie: server.auth!.cookie,
      }));
      const flagged = await runControlDmz(["ui", "flag", "--ui", handlePath, "--set", "features.showToolCalls=true"]);
      expect(flagged).toMatchObject({ ok: true, features: { showToolCalls: true } });
    });

    it("prepares ui launch's fixture: settings by the owner's session, the seeded bot by the token", async () => {
      const botId = await prepareUiFixture(server);
      expect((await server.api!("GET", "/api/config")).body).toMatchObject({ language: "en" });
      const { bots } = (await server.api!("GET", "/api/bots")).body as { bots: Array<{ id: string; name: string }> };
      expect(bots.find((bot) => bot.id === botId)?.name).toBe("Pepper");
    }, 60_000);

    it("lets the seeded owner in through api()", async () => {
      expect((await server.api!("GET", "/api/config")).status).toBe(200);
      expect(server.auth!.env).toEqual({ DMZBOT_URL: server.info.url, DMZBOT_TOKEN: server.auth!.token });
    });
  });
});

describe("the fixture's fake engine knobs", () => {
  it("lets the Claude fake's knobs and the Codex fake's background-call knobs cross, and nothing else", () => {
    const env = childEnv({
      FAKE_CLAUDE_TEXT_ROUTES: "/tmp/routes.json", FAKE_CODEX_TEXT_ROUTES: "/tmp/codex-routes.json", FAKE_CODEX_TEXT_LOG: "/tmp/codex.jsonl",
      FAKE_CODEX_MODE: "approval", FAKE_CODEX_DUMP: "/tmp/codex-dump.json", SOME_SECRET: "x",
    });
    expect(env).toMatchObject({ FAKE_CLAUDE_TEXT_ROUTES: "/tmp/routes.json", FAKE_CODEX_TEXT_ROUTES: "/tmp/codex-routes.json", FAKE_CODEX_TEXT_LOG: "/tmp/codex.jsonl" });
    for (const key of ["FAKE_CODEX_MODE", "FAKE_CODEX_DUMP", "SOME_SECRET"]) expect(env, key).not.toHaveProperty(key);
  });

  it("lets every fake's scripted stream cross, for a reply that arrives in pieces", () => {
    const env = childEnv({ FAKE_STREAM_SCRIPT: "/tmp/script.json", FAKE_STREAM_CADENCE: "3:90", FAKE_ACP_DUMP: "/tmp/acp.json" });
    expect(env).toMatchObject({ FAKE_STREAM_SCRIPT: "/tmp/script.json", FAKE_STREAM_CADENCE: "3:90" });
    expect(env).not.toHaveProperty("FAKE_ACP_DUMP");
  });
});

describe("the fixture's Composio stand-in", () => {
  it("lets the key cross only with a loopback stand-in", () => {
    expect(childEnv({ DMZ_COMPOSIO_API: "http://127.0.0.1:4010", COMPOSIO_API_KEY: "ak_fake" })).toMatchObject({
      DMZ_COMPOSIO_API: "http://127.0.0.1:4010", DMZ_COMPOSIO_TOOLKITS_API: "http://127.0.0.1:4010", COMPOSIO_API_KEY: "ak_fake",
    });
    expect(childEnv({ DMZ_COMPOSIO_API: "https://composio.example", COMPOSIO_API_KEY: "ak_live" })).not.toHaveProperty("COMPOSIO_API_KEY");
    expect(childEnv({ COMPOSIO_API_KEY: "ak_live" })).not.toHaveProperty("COMPOSIO_API_KEY");
  });
});

describe("the fixture's Netlify stand-in", () => {
  it("lets only a loopback stand-in's API address cross, so a fixture never lists or deletes on Netlify", () => {
    expect(childEnv({ DMZ_NETLIFY_API_URL: " http://127.0.0.1:4010/api/v1 " }).DMZ_NETLIFY_API_URL).toBe("http://127.0.0.1:4010/api/v1");
    for (const url of ["https://api.netlify.com/api/v1", "http://localhost:4010/api/v1", "http://127.0.0.1:4010", "http://127.0.0.1:4010/api/v1@evil.test", "http://192.0.2.1:4010/api/v1", ""]) {
      expect(childEnv({ DMZ_NETLIFY_API_URL: url }), url).not.toHaveProperty("DMZ_NETLIFY_API_URL");
    }
  });
});

describe("the fixture's Live call environment", () => {
  it("passes a loopback fake GPT-Live and its key through", () => {
    expect(childEnv({ DMZ_OPENAI_LIVE_URL: " http://127.0.0.1:4100 ", DMZ_OPENAI_LIVE_KEY: "sk-fake" }))
      .toMatchObject({ DMZ_OPENAI_LIVE_URL: "http://127.0.0.1:4100", DMZ_OPENAI_LIVE_KEY: "sk-fake" });
    const noKey = childEnv({ DMZ_OPENAI_LIVE_URL: "http://127.0.0.1:4100" });
    expect(noKey.DMZ_OPENAI_LIVE_URL).toBe("http://127.0.0.1:4100");
    expect(noKey).not.toHaveProperty("DMZ_OPENAI_LIVE_KEY");
  });

  it("drops any other Live URL, and never lets the key cross without the fake", () => {
    for (const url of ["https://api.openai.com", "http://localhost:4100", "http://127.0.0.1:4100/v1", "http://192.0.2.1:4100", "http://127.0.0.1", ""]) {
      const env = childEnv({ DMZ_OPENAI_LIVE_URL: url, DMZ_OPENAI_LIVE_KEY: "sk-real" });
      expect(env, url).not.toHaveProperty("DMZ_OPENAI_LIVE_URL");
      expect(env, url).not.toHaveProperty("DMZ_OPENAI_LIVE_KEY");
    }
    expect(childEnv({ DMZ_OPENAI_LIVE_KEY: "sk-real" })).not.toHaveProperty("DMZ_OPENAI_LIVE_KEY");
  });
});

describe("the fixture's included app hosting relay", () => {
  it("passes a loopback stand-in and its token through together, and neither for any other address", () => {
    expect(childEnv({ DMZ_CLOUD_HOSTING_URL: " http://127.0.0.1:4400/api/cloud/services/hosting/v1 ", DMZ_CLOUD_HOSTING_TOKEN: "dmz_host_fixture" }))
      .toMatchObject({ DMZ_CLOUD_HOSTING_URL: "http://127.0.0.1:4400/api/cloud/services/hosting/v1", DMZ_CLOUD_HOSTING_TOKEN: "dmz_host_fixture" });
    for (const url of ["https://cloud.dmzbot.example/api/cloud/services/hosting/v1", "http://localhost:4400/api/cloud/services/hosting/v1", "http://192.0.2.1:4400", "http://127.0.0.1:4400/../x?y", ""]) {
      const env = childEnv({ DMZ_CLOUD_HOSTING_URL: url, DMZ_CLOUD_HOSTING_TOKEN: "dmz_host_real" });
      expect(env, url).not.toHaveProperty("DMZ_CLOUD_HOSTING_URL");
      expect(env, url).not.toHaveProperty("DMZ_CLOUD_HOSTING_TOKEN");
    }
    expect(childEnv({ DMZ_CLOUD_HOSTING_URL: "http://127.0.0.1:4400/api/cloud/services/hosting/v1" })).not.toHaveProperty("DMZ_CLOUD_HOSTING_URL");
  });
});

describe("the fixture's X research relay", () => {
  it("passes a loopback relay stub and its token through, the token only with the stub", () => {
    expect(childEnv({ DMZ_CLOUD_X_URL: " http://127.0.0.1:4200/api/cloud/services/x ", DMZ_CLOUD_X_TOKEN: "dmz_x_fixture" }))
      .toMatchObject({ DMZ_CLOUD_X_URL: "http://127.0.0.1:4200/api/cloud/services/x", DMZ_CLOUD_X_TOKEN: "dmz_x_fixture" });
    for (const url of ["https://cloud.dmzbot.example/api/cloud/services/x", "http://localhost:4200/api/cloud/services/x", "http://192.0.2.1:4200", "http://127.0.0.1:4200/../x?y", ""]) {
      const env = childEnv({ DMZ_CLOUD_X_URL: url, DMZ_CLOUD_X_TOKEN: "dmz_x_real" });
      expect(env, url).not.toHaveProperty("DMZ_CLOUD_X_URL");
      expect(env, url).not.toHaveProperty("DMZ_CLOUD_X_TOKEN");
    }
    expect(childEnv({ DMZ_TREG_URL: " http://127.0.0.1:4300 " })).toMatchObject({ DMZ_TREG_URL: "http://127.0.0.1:4300" });
    for (const url of ["https://treg.to", "http://localhost:4300", "http://127.0.0.1:4300/x", ""]) expect(childEnv({ DMZ_TREG_URL: url }), url).not.toHaveProperty("DMZ_TREG_URL");
  });
});
