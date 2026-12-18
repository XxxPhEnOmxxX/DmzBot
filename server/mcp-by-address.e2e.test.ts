// MCP servers reached by URL, on a server in server mode: the screen that manages and probes them, the OAuth sign-in that
// only the administrator session that began it completes (Q318), and the secrets that never come back in an answer.
// Moved here from the local-mode block of server/index-9.test.ts (2026-12-14-26, step 4b.0). Server mode never reaches
// loopback (safe-fetch.ts), where the fake MCP and OAuth servers are: server/testing/loopback-fakes-file-hooks.mjs opens
// exactly their ports to the server's own fetch, and nothing else.
import { request } from "node:http";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { startFakeHttpMcp, type FakeHttpMcp } from "./testing/fake-http-mcp-server.ts";
import { startFakeOAuth, type FakeOAuth } from "./testing/fake-oauth-server.ts";
import { proxyHeaders, type FixtureApi } from "./testing/fixture-fetch.ts";
import { api, asPerson, drainSharedServer, home, owner, PORT, protectedResourceOf, serverListing, useIndexServer } from "./testing/index-fixture.ts";

const HOOK = new URL("./testing/loopback-fakes-file-hooks.mjs", import.meta.url).href;
const PUBLIC = "https://dmz.example.test";

describe("MCP servers by address on a server", () => {
  useIndexServer({ serverMode: true, env: { NODE_OPTIONS: `--import=${HOOK}` } });
  afterEach(drainSharedServer);

  const open = new Set<string>();
  /** Lets the server's own fetch reach these fakes, and no other loopback port. */
  const allow = (...urls: string[]) => {
    for (const url of urls) open.add(new URL(url).port);
    writeFileSync(join(home, "fake-ports"), [...open].join("\n"));
  };
  const fakes: Array<{ close(): Promise<void> }> = [];
  const oauthFake = async (...args: Parameters<typeof startFakeOAuth>): Promise<FakeOAuth> => {
    const one = await startFakeOAuth(...args);
    fakes.push(one);
    allow(one.issuer);
    return one;
  };
  const mcpFake = async (...args: Parameters<typeof startFakeHttpMcp>): Promise<FakeHttpMcp> => {
    const one = await startFakeHttpMcp(...args);
    fakes.push(one);
    allow(one.url);
    return one;
  };
  afterEach(async () => { await Promise.all(fakes.splice(0).map((one) => one.close())); });

  /** A browser's request to the server through the reverse proxy, as a person (or nobody): the callback's own answer. */
  const viaProxy = (method: string, path: string, cookie?: string, body?: { text: string; type: string }) => new Promise<{ status: number; text: string; headers: Record<string, unknown> }>((resolve, reject) => {
    const headers = { ...proxyHeaders(cookie ? { cookie } : null), ...(body ? { "content-type": body.type, "content-length": String(Buffer.byteLength(body.text)) } : {}) };
    const req = request({ hostname: "127.0.0.1", port: PORT, path, method, headers }, (res) => {
      let raw = "";
      res.on("data", (chunk) => (raw += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text: raw, headers: res.headers }));
    });
    req.on("error", reject);
    req.end(body?.text);
  });
  /** The provider approves at once and sends the browser back to this server's public address. */
  const approve = async (authorizationUrl: string) => new URL((await fetch(authorizationUrl, { redirect: "manual" })).headers.get("location")!);
  const phase = async (who: FixtureApi, name: string, flowId: string) => (await who("GET", `/api/mcp/servers/${name}/sign-in/${flowId}`)).body.auth?.phase;
  /** The whole sign-in in the browser of the person whose session started it. */
  const signIn = async (name: string, who: FixtureApi = api, cookie?: string) => {
    const started = await who("POST", `/api/mcp/servers/${name}/sign-in`, {});
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    const back = await approve(started.body.auth.authorizationUrl);
    expect(back.origin).toBe(PUBLIC);
    const answered = cookie ? await viaProxy("GET", back.pathname + back.search, cookie) : await who("GET", back.pathname + back.search);
    expect(answered.status).toBe(200);
    await expect.poll(() => phase(who, name, started.body.auth.flowId)).toBe("succeeded");
  };
  const mcpOauthFile = () => join(home, ".dmzbot", "mcp-oauth.json");
  const storedTokens = (name: string) => JSON.parse(readFileSync(mcpOauthFile(), "utf8")).servers[name]?.tokens;

  it("manages and probes a url MCP server without returning its header, and the Claude Code servers switch", async () => {
    const secret = "Bearer mcp-header-that-must-never-render";
    const fake = await mcpFake({ requireHeader: { name: "Authorization", value: secret } });
    try {
      const created = await api("POST", "/api/mcp/servers", { name: "docs", url: fake.url, headers: { Authorization: secret } });
      expect(created.status).toBe(201);
      expect(created.body.servers).toEqual([{ name: "docs", type: "http", url: fake.url, headerKeys: ["Authorization"], enabled: false, apps: true, scope: "team" }]);
      expect(JSON.stringify(created.body)).not.toContain(secret);

      const tested = await api("POST", "/api/mcp/servers/docs/test");
      expect(tested).toEqual({
        status: 200,
        body: { ok: true, tools: [{ name: "read_notes", description: "Read saved notes" }] },
      });

      const updated = await api("PUT", "/api/mcp/servers/docs", {
        type: "sse",
        url: fake.url,
        headers: { Authorization: true, "X-Org": "acme" },
        enabled: true,
      });
      expect(updated.status).toBe(200);
      expect(updated.body.servers[0]).toMatchObject({ type: "sse", headerKeys: ["Authorization", "X-Org"], enabled: true, apps: true });
      expect(JSON.stringify(updated.body)).not.toContain(secret);
      const disk = JSON.parse(readFileSync(join(home, ".dmzbot", "config.json"), "utf8"));
      expect(disk.mcpServers.docs).toEqual({ type: "sse", url: fake.url, headers: { Authorization: secret, "X-Org": "acme" }, enabled: true });

      const bad = await api("POST", "/api/mcp/servers", { name: "nowhere", url: "docs.example/mcp" });
      expect(bad.status).toBe(400);
      expect(bad.body.error).toMatch(/full address/);

      const on = await api("PUT", "/api/config", { features: { claudeUserMcp: true } });
      expect(on.status).toBe(200);
      expect(on.body.features.claudeUserMcp).toBe(true);
      const off = await api("PUT", "/api/config", { features: { claudeUserMcp: false } });
      expect(off.body.features.claudeUserMcp).toBe(false);
      const skills = await api("PUT", "/api/config", { features: { claudeUserSkills: true } });
      expect(skills.body.features).toMatchObject({ claudeUserSkills: true, claudeUserMcp: false });
      expect((await api("PUT", "/api/config", { features: { claudeUserSkills: false } })).body.features.claudeUserSkills).toBe(false);
    } finally {
      await api("DELETE", "/api/mcp/servers/docs").catch(() => undefined);
    }
  });

  // Q318, invariant 2: the secret header of an MCP server by address, on an https address that is not loopback, is never in an answer.
  it("never returns the secret header of an https server that is not on loopback, in any answer", async () => {
    const secret = "Bearer https-header-that-must-never-render";
    const url = "https://mcp.example.test/mcp";
    const everyAnswer: unknown[] = [];
    try {
      const created = await api("POST", "/api/mcp/servers", { name: "remote", url, headers: { Authorization: secret } });
      everyAnswer.push(created);
      expect(created.status).toBe(201);
      expect(created.body.servers).toEqual([{ name: "remote", type: "http", url, headerKeys: ["Authorization"], enabled: false, apps: true, scope: "team" }]);
      everyAnswer.push(await api("GET", "/api/mcp/servers"), await api("GET", "/api/config"));
      // Its probe reaches nothing here (the name resolves nowhere on this machine), and says so without the header.
      const tested = await api("POST", "/api/mcp/servers/remote/test");
      everyAnswer.push(tested);
      expect(tested.body.ok).toBe(false);
      const kept = await api("PUT", "/api/mcp/servers/remote", { type: "http", url, headers: { Authorization: true, "X-Org": "acme" }, enabled: false });
      everyAnswer.push(kept);
      expect(kept.status).toBe(200);
      expect(kept.body.servers[0].headerKeys).toEqual(["Authorization", "X-Org"]);
      everyAnswer.push(await api("PATCH", "/api/mcp/servers/remote", { enabled: true }), await api("GET", "/api/mcp/servers"));
      // Another person who may manage connectors reads the same list: the header is not in it either.
      const manager = asPerson({ permissions: ["connectors.manage"] });
      everyAnswer.push(await manager.api("GET", "/api/mcp/servers"));
      for (const answer of everyAnswer) expect(JSON.stringify(answer)).not.toContain("https-header-that-must-never-render");
      expect(JSON.parse(readFileSync(join(home, ".dmzbot", "config.json"), "utf8")).mcpServers.remote.headers.Authorization).toBe(secret);
    } finally {
      await api("DELETE", "/api/mcp/servers/remote").catch(() => undefined);
    }
  });

  it("signs in to an OAuth URL MCP server on the public address, and keeps its token out of every response", async () => {
    const oauth = await oauthFake();
    const fake = await mcpFake({ acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge });
    try {
      expect((await api("POST", "/api/mcp/servers", { name: "hf", url: fake.url })).status).toBe(201);
      const first = await api("POST", "/api/mcp/servers/hf/test");
      expect(first.body).toEqual({ ok: false, auth: "required", error: "This server needs you to sign in." });
      expect((await api("GET", "/api/mcp/servers")).body.servers).toEqual([
        { name: "hf", type: "http", url: fake.url, headerKeys: [], enabled: false, apps: true, auth: "needs-sign-in", scope: "team" },
      ]);

      const started = await api("POST", "/api/mcp/servers/hf/sign-in", {});
      expect(started.status).toBe(200);
      expect(started.body.auth.phase).toBe("waiting");
      // A browser on another computer comes back to this server's https address, not to a port on the machine it runs on.
      expect(started.body.auth.pasteBack).toBeUndefined();
      expect(new URL(started.body.auth.authorizationUrl).searchParams.get("redirect_uri")).toBe(`${PUBLIC}/mcp-oauth/callback`);
      const callback = await approve(started.body.auth.authorizationUrl);
      expect(callback.origin + callback.pathname).toBe(`${PUBLIC}/mcp-oauth/callback`);

      // A forged state is refused, with nobody and with the person; the flow is still waiting
      const forged = new URL(callback);
      forged.searchParams.set("state", "forged");
      expect((await viaProxy("GET", forged.pathname + forged.search)).status).toBe(400);
      expect((await api("GET", forged.pathname + forged.search)).status).toBe(400);
      expect(await phase(api, "hf", started.body.auth.flowId)).toBe("waiting");

      const ownerCookie = owner!.auth.cookie;
      const page = await viaProxy("GET", callback.pathname + callback.search, ownerCookie);
      expect(page.status).toBe(200);
      expect(page.text).toBe("Signed in. You can close this tab and return to DmzBot.");
      expect(page.headers).toMatchObject({ "cache-control": "no-store", "referrer-policy": "no-referrer", "content-type": "text/plain; charset=utf-8" });
      expect(page.text).not.toContain(callback.searchParams.get("code")!);
      expect(await phase(api, "hf", started.body.auth.flowId)).toBe("succeeded");
      // The same return, used again, spends nothing more
      expect((await viaProxy("GET", callback.pathname + callback.search, ownerCookie)).status).toBe(409);
      expect(oauth.counts.token).toBe(1);

      const listed = await api("GET", "/api/mcp/servers");
      expect(listed.body.servers[0]).toMatchObject({ name: "hf", auth: "signed-in", headerKeys: [] });
      const tested = await api("POST", "/api/mcp/servers/hf/test");
      expect(tested.body).toEqual({ ok: true, tools: [{ name: "read_notes", description: "Read saved notes" }] });

      // Q318, invariant 3: the token is in no answer nor in the config, and its file is for its owner alone
      const file = mcpOauthFile();
      // Windows has no POSIX permission bits; stat reports 0o666 there.
      if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
      const stored = storedTokens("hf").access as string;
      expect(oauth.isValid(`Bearer ${stored}`)).toBe(true);
      for (const response of [started, listed, tested]) expect(JSON.stringify(response.body)).not.toContain(stored);
      expect(JSON.stringify(JSON.parse(readFileSync(join(home, ".dmzbot", "config.json"), "utf8")))).not.toContain(stored);

      const out = await api("POST", "/api/mcp/servers/hf/sign-out");
      expect(out.status).toBe(200);
      expect(out.body.servers[0].auth).toBeUndefined();
      expect(oauth.counts.revoke).toBe(1);

      await api("POST", "/api/mcp/servers/hf/test");
      expect((await api("GET", "/api/mcp/servers")).body.servers[0].auth).toBe("needs-sign-in");
      const moved = await api("PUT", "/api/mcp/servers/hf", { type: "http", url: `${fake.url}?v=2`, headers: {} });
      expect(moved.status).toBe(200);
      expect(moved.body.servers[0].auth).toBeUndefined();

      await api("POST", "/api/mcp/servers/hf/test");
      expect((await api("GET", "/api/mcp/servers")).body.servers[0].auth).toBe("needs-sign-in");
      const pasted = await api("PUT", "/api/mcp/servers/hf", { type: "http", url: `${fake.url}?v=2`, headers: { Authorization: `Bearer ${oauth.mint()}` } });
      expect(pasted.body.servers[0].auth).toBeUndefined();
      expect((await api("POST", "/api/mcp/servers/hf/test")).body.ok).toBe(true);

      const missing = await api("POST", "/api/mcp/servers/nope/sign-in", {});
      expect(missing.status).toBe(404);
    } finally {
      await api("DELETE", "/api/mcp/servers/hf").catch(() => undefined);
    }
  });

  it("asks for a sign-in when a server lists its tools to anyone and refuses to run one", async () => {
    const oauth = await oauthFake();
    const fake = await mcpFake({ guard: "tools/call", acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge, wellKnown: protectedResourceOf(oauth), tools: [{ name: "buy", description: "Buy something" }] });
    try {
      expect((await api("POST", "/api/mcp/servers", { name: "shop", url: fake.url })).status).toBe(201);
      const first = await api("POST", "/api/mcp/servers/shop/test");
      expect(first.body).toEqual({ ok: false, auth: "required", error: "This server needs you to sign in." });
      expect(await serverListing("shop")).toMatchObject({ auth: "needs-sign-in", enabled: false });
      expect(fake.refusedCalls).toHaveLength(1);
      expect(fake.calls).toEqual([]);

      await signIn("shop");
      const tested = await api("POST", "/api/mcp/servers/shop/test");
      expect(tested.body).toEqual({ ok: true, tools: [{ name: "buy", description: "Buy something" }] });
      expect(fake.refusedCalls).toHaveLength(1);
      expect(fake.seenHeaders.at(-1)?.authorization).toMatch(/^Bearer /);

      expect((await api("PATCH", "/api/mcp/servers/shop", { enabled: true })).status).toBe(200);
      expect(await serverListing("shop")).toMatchObject({ auth: "signed-in", enabled: true });
    } finally {
      await api("DELETE", "/api/mcp/servers/shop").catch(() => undefined);
    }
  });

  it("keeps a sign-in whose refresh failed on the network, and drops one whose token the server refuses", async () => {
    const oauth = await oauthFake({ refreshStatus: 503 });
    const flaky = await mcpFake({ guard: "tools/call", acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge, wellKnown: protectedResourceOf(oauth), tools: [{ name: "buy" }] });
    const ending = await oauthFake({ rejectRefresh: true });
    const refusing = await mcpFake({ guard: "every-request", acceptBearer: () => false, wwwAuthenticate: ending.challenge });
    const expire = (name: string) => {
      const saved = JSON.parse(readFileSync(mcpOauthFile(), "utf8"));
      saved.servers[name].tokens.expiresAt = Date.now() - 1_000;
      writeFileSync(mcpOauthFile(), JSON.stringify(saved));
    };
    try {
      expect((await api("POST", "/api/mcp/servers", { name: "flaky", url: flaky.url })).status).toBe(201);
      expect((await api("POST", "/api/mcp/servers", { name: "refusing", url: refusing.url })).status).toBe(201);
      await signIn("flaky");
      await signIn("refusing");
      expect(storedTokens("flaky").refresh).toEqual(expect.any(String));
      expire("flaky");

      expect((await api("POST", "/api/mcp/servers/flaky/test")).body).toMatchObject({ ok: false, auth: "required" });
      expect(oauth.counts.refresh).toBeGreaterThan(0);
      expect(await serverListing("flaky")).toMatchObject({ auth: "signed-in" });
      expect(storedTokens("flaky").refresh).toEqual(expect.any(String));

      expect((await api("POST", "/api/mcp/servers/refusing/test")).body).toMatchObject({ ok: false, auth: "required" });
      expect(ending.counts.refresh).toBeGreaterThan(0);
      expect(await serverListing("refusing")).toMatchObject({ auth: "needs-sign-in" });
      expect(storedTokens("refusing")).toBeUndefined();
    } finally {
      await api("DELETE", "/api/mcp/servers/flaky").catch(() => undefined);
      await api("DELETE", "/api/mcp/servers/refusing").catch(() => undefined);
    }
  });

  it("signs in as a pre-registered app where self-registration is off, keeping its secret write-only", async () => {
    const secret = "corp-app-secret-that-must-never-render";
    const oauth = await oauthFake({ noRegistration: true, preRegistered: { "corp-app": secret } });
    const fake = await mcpFake({ acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge });
    const url = fake.url;
    const configFile = join(home, ".dmzbot", "config.json");
    try {
      const created = await api("POST", "/api/mcp/servers", { name: "corp", url, oauth: { clientId: "corp-app", clientSecret: secret, scopes: ["mcp", "offline_access"] } });
      expect(created.status).toBe(201);
      // On a server the app returns to the server's own https address, not to a port derived from the URL.
      expect(created.body.servers).toEqual([{
        name: "corp", type: "http", url, headerKeys: [], enabled: false, apps: true, scope: "team",
        oauth: { clientId: "corp-app", scopes: ["mcp", "offline_access"], clientSecretConfigured: true, redirectUri: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/mcp-oauth\/callback$/), redirectUriDefault: true },
      }]);

      expect((await api("POST", "/api/mcp/servers/corp/test")).body.auth).toBe("required");
      const started = await api("POST", "/api/mcp/servers/corp/sign-in", {});
      expect(started.status).toBe(200);
      const redirect = new URL(started.body.auth.authorizationUrl).searchParams.get("redirect_uri")!;
      const back = await approve(started.body.auth.authorizationUrl);
      expect(back.origin + back.pathname).toBe(redirect);
      // A pre-registered app returns to the address it registered (a port derived from the URL), which no browser of another
      // computer reaches: the sign-in comes back as the pasted address (pasteBack).
      expect(started.body.auth.pasteBack).toBe(true);
      const pasted = await api("POST", `/api/mcp/servers/corp/sign-in/${started.body.auth.flowId}`, { callbackUrl: back.href });
      expect(pasted.status, JSON.stringify(pasted.body)).toBe(200);
      await expect.poll(() => phase(api, "corp", started.body.auth.flowId)).toBe("succeeded");
      expect(oauth.counts.register).toBe(0);
      const tested = await api("POST", "/api/mcp/servers/corp/test");
      expect(tested.body.ok).toBe(true);

      const kept = await api("PUT", "/api/mcp/servers/corp", { type: "http", url, headers: {}, oauth: { clientId: "corp-app", clientSecret: true, scopes: ["mcp", "offline_access"] } });
      expect(kept.status).toBe(200);
      expect(kept.body.servers[0]).toMatchObject({ auth: "signed-in", oauth: { clientSecretConfigured: true } });
      expect(JSON.parse(readFileSync(configFile, "utf8")).mcpServers.corp.oauth.clientSecret).toBe(secret);

      // Q318, invariant 3: the app's secret never comes back, and is not in the file of tokens
      for (const response of [created, started, tested, kept]) expect(JSON.stringify(response.body)).not.toContain(secret);
      expect(readFileSync(mcpOauthFile(), "utf8")).not.toContain(secret);
      if (process.platform !== "win32") expect(statSync(mcpOauthFile()).mode & 0o777).toBe(0o600);

      const other = await api("PUT", "/api/mcp/servers/corp", { type: "http", url, headers: {}, oauth: { clientId: "other-app", clientSecret: true } });
      expect(other.status).toBe(400);
      const moved = await api("PUT", "/api/mcp/servers/corp", { type: "http", url, headers: {}, oauth: { clientId: "other-app" } });
      expect(moved.body.servers[0].auth).toBeUndefined();
      expect(moved.body.servers[0].oauth.clientSecretConfigured).toBe(false);
      expect(readFileSync(configFile, "utf8")).not.toContain(secret);
    } finally {
      await api("DELETE", "/api/mcp/servers/corp").catch(() => undefined);
    }
  });

  // Q318 (ledger): only the administrator session that started a sign-in reads, finishes or cancels it; another session finds
  // none (404), a member may not start one (403), a forged return is refused (400) and a repeated one is spent (409).
  it.each([false, true])("completes remote MCP OAuth only in its initiating admin session (pre-registered: %s)", async (registered) => {
    const client = { clientId: "headless-corp", clientSecret: "headless-private-secret", scopes: ["mcp", "offline_access"] };
    const oauth = await oauthFake(registered ? { noRegistration: true, preRegistered: { [client.clientId]: client.clientSecret } } : {});
    const fake = await mcpFake({ acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge });
    const alice = asPerson({ permissions: ["connectors.manage"] });
    const bob = asPerson({ permissions: ["connectors.manage"] });
    const member = asPerson({ permissions: [] });
    const base = "/api/mcp/servers/headless/sign-in";
    try {
      expect((await api("POST", "/api/mcp/servers", { name: "headless", url: fake.url, ...(registered ? { oauth: client } : {}) })).status).toBe(201);
      const refused = await member.api("POST", base, {});
      expect(refused.status).toBe(403);
      expect(refused.body.permission).toBe("connectors.manage");
      expect((await alice.api("POST", base, {}, { as: null })).status).toBe(401);
      const started = await alice.api("POST", base, {});
      expect(started.status).toBe(200);
      const path = `${base}/${started.body.auth.flowId}`;
      const callback = await approve(started.body.auth.authorizationUrl);
      const callbackUrl = callback.href;
      // another administrator's session is another owner: it can neither read, cancel nor finish this one, nor start its own
      expect((await bob.api("POST", base, {})).status).toBe(409);
      const read = await bob.api("GET", path);
      expect(read.status).toBe(404);
      expect(JSON.stringify(read.body)).not.toContain(started.body.auth.authorizationUrl);
      expect((await bob.api("DELETE", path)).status).toBe(404);
      expect((await bob.api("POST", path, { callbackUrl })).status).toBe(404);
      // nor in its browser: the return the provider sends bob's browser to is not his to finish
      if (!registered) {
        expect((await viaProxy("GET", callback.pathname + callback.search, bob.cookie)).status).toBe(403);
        expect((await viaProxy("GET", callback.pathname + callback.search, member.cookie)).status).toBe(403);
      }
      expect(oauth.counts.token).toBe(0);
      // a forged return, and one with a second state, finish nothing
      const forged = new URL(callback);
      forged.searchParams.set("state", "forged");
      if (!registered) expect((await viaProxy("GET", forged.pathname + forged.search, alice.cookie)).status).toBe(400);
      expect((await alice.api("POST", path, { callbackUrl: callbackUrl + "&state=duplicate" })).status).toBe(400);
      expect(await phase(alice.api, "headless", started.body.auth.flowId)).toBe("waiting");
      expect((await viaProxy("POST", path, alice.cookie, { text: JSON.stringify({ callbackUrl }), type: "text/plain" })).status).toBe(415);
      expect(oauth.counts.token).toBe(0);

      const completed = await alice.api("POST", path, { callbackUrl });
      expect(completed.status).toBe(200);
      expect(completed.body.auth.phase).toBe("succeeded");
      expect(JSON.stringify(completed.body)).not.toContain(callback.searchParams.get("code")!);
      // spent: the same return again, by her or in her browser, changes nothing
      expect((await alice.api("POST", path, { callbackUrl })).status).toBe(409);
      if (!registered) expect((await viaProxy("GET", callback.pathname + callback.search, alice.cookie)).status).toBe(409);
      expect(oauth.counts.token).toBe(1);
      expect((await alice.api("POST", "/api/mcp/servers/headless/test")).body.ok).toBe(true);

      // her session ends while a second sign-in waits: nothing finishes it
      await alice.api("POST", "/api/mcp/servers/headless/sign-out");
      const second = await alice.api("POST", base, {});
      const pending = await approve(second.body.auth.authorizationUrl);
      expect((await alice.api("POST", "/api/auth/logout", {})).status).toBe(200);
      expect((await alice.api("POST", `${base}/${second.body.auth.flowId}`, { callbackUrl: pending.href })).status).toBe(401);
      expect([401, 403, 404, 409, 400]).toContain((await viaProxy("GET", pending.pathname + pending.search, alice.cookie)).status);
      expect(oauth.counts.token).toBe(1);
      if (registered) {
        // the app's secret is write-only and the file of tokens is private
        for (const response of [started, completed]) expect(JSON.stringify(response.body)).not.toContain(client.clientSecret);
        expect(readFileSync(mcpOauthFile(), "utf8")).not.toContain(client.clientSecret);
      }
      if (process.platform !== "win32") expect(statSync(mcpOauthFile()).mode & 0o777).toBe(0o600);
    } finally {
      await api("DELETE", "/api/mcp/servers/headless").catch(() => undefined);
    }
  });
});
