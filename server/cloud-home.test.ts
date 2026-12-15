import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IncomingMessage } from "node:http";
import { afterEach, expect, it } from "vitest";
import {
  CLOUD_BROWSER_SIGN_IN_MAX_TTL_S, CLOUD_HOME_MARKER, CLOUD_IGNORED_KEYS, CLOUD_PAIRING_MAX_TTL_S, CLOUD_PAIRING_NONCE_MS, CLOUD_PAIRING_SKEW_S, cloudHomeConfiguration, cloudHomeConfigured,
  cloudHomeOffersPlace, cloudHomePlaceRefusal, cloudPairingSignature, cloudRequestSignature, createCloudPairing, firstCloudTurnPatch, prepareCloudHomeVolume,
  withoutIgnoredCloudKeys,
} from "./cloud-home.ts";
import { hostedModelPolicy } from "./hosted-models.ts";
import { resolveRequestAuth } from "./request-auth.ts";
import { SessionRegistry } from "./sessions.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { portableWorkspaceConfig, restoredWorkspaceConfig } from "./workspace-backup-policy.ts";

const directories: string[] = [];
afterEach(async () => { for (const directory of directories.splice(0)) await removeTempDir(directory); });
const directory = () => { const value = mkdtempSync(join(tmpdir(), "dmz-cloud-home-")); directories.push(value); return value; };

// Shapes exactly as dmzbot-cloud's provisioner writes them.
const secret = "S".repeat(43);
const machineId = "3f9c2a4e-8b1d-4c6e-9a7f-2d5e8c1b0a93";
const contract = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  DMZ_CLOUD_ROLE: "home", DMZ_CLOUD_MACHINE_ID: machineId, DMZ_CLOUD_ADMIN_URL: "https://cloud.example.test",
  DMZ_PUBLIC_URL: "https://dmz-u-1a2b3c4d5e6f.fly.dev", DMZ_CLOUD_BOOTSTRAP_SECRET: secret, ...extra,
});
// A platform gateway's settings, as an Admin from before Cloud Pro dropped
// included AI wrote them. A Cloud home ignores them.
const token = `dmz_cloudai_${"t".repeat(43)}`;
const gatewayUrl = "https://cloud.example.test/api/cloud/gateway/g0123456789abcdef0123456789abcd";
const withGateway = (extra: NodeJS.ProcessEnv = {}) => contract({ DMZ_HOSTED_MODEL_URL: gatewayUrl, DMZ_HOSTED_MODEL_TOKEN: token,
  DMZ_HOSTED_MODELS: JSON.stringify({ anthropic: ["claude-sonnet-5"], openai: ["gpt-5.6-sol"], openrouter: ["anthropic/claude-sonnet-5"] }), ...extra });


it("is off on every ordinary server and desktop", () => {
  expect(cloudHomeConfigured({})).toBe(false);
  expect(cloudHomeConfiguration({})).toBeNull();
  expect(cloudHomeConfiguration({ DMZ_PUBLIC_URL: "https://selfhosted.example.test", DMZ_HOSTED_MODELS: "{}" })).toBeNull();
});

it("reads the Admin's contract", () => {
  expect(cloudHomeConfiguration(contract())).toEqual({
    role: "home", team: null, machineId, adminOrigin: "https://cloud.example.test", publicOrigin: "https://dmz-u-1a2b3c4d5e6f.fly.dev", legacyOrigins: [], bootstrapSecret: secret,
    warnings: [],
  });
  expect(cloudHomeConfiguration(contract({ DMZ_CLOUD_ADMIN_URL: "https://cloud.example.test/" }))!.adminOrigin).toBe("https://cloud.example.test");
});

it("reads the addresses a moved home answered at before, exactly and once each, without its own", () => {
  const legacy = (value: string) => cloudHomeConfiguration(contract({ DMZ_CLOUD_LEGACY_ORIGINS: value }))!.legacyOrigins;
  expect(legacy("https://dmz-u-old.fly.dev")).toEqual(["https://dmz-u-old.fly.dev"]);
  expect(legacy(" https://dmz-u-old.fly.dev/ , https://older.example.test,https://dmz-u-old.fly.dev,https://dmz-u-1a2b3c4d5e6f.fly.dev ,"))
    .toEqual(["https://dmz-u-old.fly.dev", "https://older.example.test"]);
  expect(legacy("")).toEqual([]);
});

it.each([
  ["an http origin", "http://dmz-u-old.fly.dev"],
  ["an origin with a path", "https://dmz-u-old.fly.dev/app"],
  ["an origin with credentials", "https://user:pass@dmz-u-old.fly.dev"],
  ["a host that is not written as its origin", "https://DMZ-U-OLD.fly.dev"],
  ["a loopback name", "https://localhost"],
  ["a loopback address", "https://127.0.0.1:8443"],
  ["too many", Array.from({ length: 9 }, (_, at) => `https://old-${at}.example.test`).join(",")],
])("refuses to start with %s as a former address", (_why, value) => {
  expect(() => cloudHomeConfiguration(contract({ DMZ_CLOUD_LEGACY_ORIGINS: value }))).toThrow(/Cloud home configuration is invalid: .*DMZ_CLOUD_LEGACY_ORIGINS/);
});

it("ignores a platform gateway's settings with one warning, whatever they hold, and never serves them", () => {
  const all = cloudHomeConfiguration(withGateway())!;
  expect(Object.keys(all).sort()).toEqual(["adminOrigin", "bootstrapSecret", "legacyOrigins", "machineId", "publicOrigin", "role", "team", "warnings"]);
  expect(all.warnings).toEqual(["ignoring DMZ_HOSTED_MODEL_URL, DMZ_HOSTED_MODEL_TOKEN, DMZ_HOSTED_MODELS: Cloud Pro includes no AI; people sign in with their own Claude or ChatGPT account, or an API key"]);
  for (const stray of [{ DMZ_HOSTED_MODEL_TOKEN: token }, { DMZ_HOSTED_MODEL_TOKEN: "sk-ant-api03-platform-key" }, { DMZ_HOSTED_MODELS: "{not json" },
    { DMZ_HOSTED_MODEL_URL: "https://gateway.attacker.test/v1" }, { DMZ_HOSTED_MODELS: "" }]) {
    const config = cloudHomeConfiguration(contract(stray))!;
    expect(config.warnings).toEqual([expect.stringMatching(new RegExp(`^ignoring ${Object.keys(stray)[0]}: Cloud Pro includes no AI`))]);
    const value = Object.values(stray)[0];
    if (value) expect(JSON.stringify(config)).not.toContain(value);
  }
  expect(hostedModelPolicy(directory(), withGateway())).toBeNull();
  expect(hostedModelPolicy(directory(), contract({ DMZ_HOSTED_MODEL_TOKEN: `dmz_workspace_${"t".repeat(43)}`, DMZ_HOSTED_MODELS: "{}" }))).toBeNull();
  expect(Object.keys(withoutIgnoredCloudKeys(withGateway())).filter((key) => (CLOUD_IGNORED_KEYS as readonly string[]).includes(key))).toEqual([]);
  expect(withoutIgnoredCloudKeys(withGateway())).toEqual(contract());
});

it.each<[string, NodeJS.ProcessEnv]>([
  ["only one key", { DMZ_CLOUD_MACHINE_ID: machineId }],
  ["no role", { ...contract(), DMZ_CLOUD_ROLE: undefined }],
  ["the desktop role", contract({ DMZ_CLOUD_ROLE: "desktop" })],
  ["no public URL", { ...contract(), DMZ_PUBLIC_URL: undefined }],
  ["an http Admin", contract({ DMZ_CLOUD_ADMIN_URL: "http://cloud.example.test" })],
  ["an Admin URL with a path", contract({ DMZ_CLOUD_ADMIN_URL: "https://cloud.example.test/api" })],
  ["an Admin URL with credentials", contract({ DMZ_CLOUD_ADMIN_URL: "https://user:pass@cloud.example.test" })],
  ["an http public URL", contract({ DMZ_PUBLIC_URL: "http://dmz-u-1a2b3c4d5e6f.fly.dev" })],
  ["a machine id with a slash", contract({ DMZ_CLOUD_MACHINE_ID: "home/../x" })],
  ["a short secret", contract({ DMZ_CLOUD_BOOTSTRAP_SECRET: "S".repeat(42) })],
  ["a secret with padding", contract({ DMZ_CLOUD_BOOTSTRAP_SECRET: `${"S".repeat(42)}=` })],
  ["the desktop app", contract({ DMZ_DESKTOP_PARENT: "1" })],
  ["a hosted team workspace too", contract({ DMZ_ADMIN_URL: "https://cloud.example.test" })],
  ["a hosted team workspace with a gateway", withGateway({ DMZ_ADMIN_URL: "https://cloud.example.test", DMZ_ADMIN_WORKSPACE: "acme", DMZ_ADMIN_MEMBERSHIP: "portal" })],
])("refuses to start with %s", (_why, env) => {
  expect(() => cloudHomeConfiguration(env)).toThrow(/Cloud home configuration is invalid/);
});

it("never echoes a secret or token in its refusal", () => {
  for (const env of [contract({ DMZ_CLOUD_BOOTSTRAP_SECRET: `${secret}!` }), withGateway({ DMZ_CLOUD_BOOTSTRAP_SECRET: `${secret}!` })]) {
    try { cloudHomeConfiguration(env); expect.unreachable(); }
    catch (error) { expect(String(error)).not.toContain(secret); expect(String(error)).not.toContain(token); }
  }
});


it("offers the built-in browser and cloud computers, never this computer or a Local VM", () => {
  expect((["cloud", "vm", "local", "browser"] as const).filter(cloudHomeOffersPlace)).toEqual(["cloud", "browser"]);
  expect(cloudHomePlaceRefusal("cloud")).toBeUndefined();
  expect(cloudHomePlaceRefusal("browser")).toBeUndefined();
});

it("refuses the places it never offers with what is true there, not a setup step", () => {
  const local = cloudHomePlaceRefusal("local")!, vm = cloudHomePlaceRefusal("vm")!;
  expect(local).toBe("This computer isn't a place in the Cloud. Set Works on to Auto, Cloud desktop or Browser; your own computer is reached while DmzBot is open on it.");
  expect(vm).toBe("Cloud bots can't use a private desktop. Set Works on to Auto, Cloud desktop or Browser.");
  for (const text of [local, vm]) {
    expect(text).not.toMatch(/configure|Computer panel|install|set (?:it|one) up/i);
    // A failed turn shows the first 160 characters of its error.
    expect(text.length).toBeLessThanOrEqual(160);
  }
});


function fixture() {
  const root = directory();
  let now = 1_800_000_000_000;
  const sessions = new SessionRegistry({ file: join(root, "sessions.json"), now: () => now });
  const pairing = createCloudPairing({ secret, sessions, now: () => now });
  let counter = 0;
  const sign = (body = JSON.stringify({ label: "DmzBot app (Cloud)", ttlSeconds: 300 }), options: { key?: string; at?: number; nonce?: string } = {}) => {
    const timestamp = String(Math.floor((options.at ?? now) / 1000)), nonce = options.nonce ?? `nonce-${String(++counter).padStart(12, "0")}`;
    return { timestamp, nonce, signature: `v1=${cloudPairingSignature(options.key ?? secret, timestamp, nonce, body)}`, body: Buffer.from(body) };
  };
  const mint = (request = sign(), source = "203.0.113.9") => pairing.handle({ ...request, source });
  const exchange = (code: string, source = "198.51.100.4", browser = false) => sessions.exchange({ code, label: "", source, browser });
  return { sessions, sign, mint, exchange, advance: (ms: number) => { now += ms; }, now: () => now };
}

it("opens one ordinary pairing window for a correctly signed request", () => {
  const f = fixture();
  const granted = f.mint();
  expect(granted.status).toBe(200);
  expect(Object.keys(granted.body).sort()).toEqual(["code", "credential", "expiresAt"]);
  expect(granted.body.code).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  expect(granted.body.credential).toMatch(/^dmz_pair_[A-Za-z0-9_-]{43}$/);
  expect(granted.body.expiresAt).toBe(f.now() + 300_000);
  const paired = f.exchange(granted.body.code as string);
  expect(paired).toMatchObject({ ok: true, session: { label: "DmzBot app (Cloud)", scopes: ["admin", "client"] } });
});

it("binds a window to the copy of DmzBot it names; refuses a renewal for a removed copy, which only a fresh signed pairing lifts", () => {
  const f = fixture();
  const installation = "mbx_" + "C".repeat(22);
  const bound = f.mint(f.sign(JSON.stringify({ label: "DmzBot (Chrome)", installation })));
  expect(bound.status).toBe(200);
  expect(f.exchange(bound.body.code as string)).toMatchObject({ ok: false, code: "pairing_code_wrong" });
  expect(f.sessions.exchange({ code: bound.body.code as string, label: "", source: "198.51.100.4", installation })).toMatchObject({ ok: true, session: { installation } });
  f.sessions.revokeInstallation(installation);
  expect(f.mint(f.sign(JSON.stringify({ label: "DmzBot (Chrome)", installation, renewal: true }))), "the Admin's renewal for a removed copy").toEqual({ status: 403, body: { error: "installation_removed" } });
  expect(f.mint(f.sign(JSON.stringify({ label: "DmzBot (Chrome)", installation }))), "an Admin that says neither brings nothing back").toEqual({ status: 403, body: { error: "installation_removed" } });
  const fresh = f.mint(f.sign(JSON.stringify({ label: "DmzBot (Chrome)", installation, fresh: true })));
  expect(fresh.status, "a fresh sign-in the Admin signed lifts the removal").toBe(200);
  const renewal = f.mint(f.sign(JSON.stringify({ label: "DmzBot (Chrome)", installation, renewal: true })));
  expect(f.sessions.exchange({ code: renewal.body.code as string, label: "", source: "198.51.100.4", installation })).toMatchObject({ ok: true, session: { installation } });
  for (const body of [{ installation: "mbx_short" }, { installation, purpose: "browser", owner: "ada@example.test" }, { renewal: true }, { installation, renewal: "yes" }, { fresh: true }, { installation, fresh: true, renewal: true }, { installation, fresh: "yes" }]) {
    expect(f.mint(f.sign(JSON.stringify(body))).status).toBe(400);
  }
});

it("matches the Admin's signature byte for byte", () => {
  // printf 'v1\\n1800000000\\nnonce-fixture-0001\\nPOST\\n/api/cloud/pairing\\n<b64url sha256 of {}>' | openssl dgst -sha256 -hmac k -binary | base64url
  expect(cloudPairingSignature("k", "1800000000", "nonce-fixture-0001", "{}")).toBe("OlkaKFywjZ3VtoYxwTWpy025Itpl14gCeUrp8JYpX2o");
  expect(cloudPairingSignature("k", "1800000000", "nonce-fixture-0001", Buffer.from("{}"))).toBe("OlkaKFywjZ3VtoYxwTWpy025Itpl14gCeUrp8JYpX2o");
  expect(cloudRequestSignature("k", "1800000000", "nonce-fixture-0001", "POST", "/api/cloud/pairing", "{}")).toBe("OlkaKFywjZ3VtoYxwTWpy025Itpl14gCeUrp8JYpX2o");
});

it("signs a health read over its method, path and query, byte for byte as the Admin does", () => {
  // Same vector in dmzbot-cloud tests/cloud-health.test.ts:
  // printf 'v1\n1800000000\nnonce-fixture-0001\nGET\n/api/cloud/health?after=0\n<b64url sha256 of the empty body>' | openssl dgst -sha256 -hmac k -binary | base64url
  expect(cloudRequestSignature("k", "1800000000", "nonce-fixture-0001", "GET", "/api/cloud/health?after=0", "")).toBe("qX07j43XUqYYi8T3l9T8WnC-hWLZSYuuvmRguJpbJKc");
  expect(cloudRequestSignature("k", "1800000000", "nonce-fixture-0001", "GET", "/api/cloud/health?after=1", "")).not.toBe("qX07j43XUqYYi8T3l9T8WnC-hWLZSYuuvmRguJpbJKc");
});

it("refuses a wrong key, a tampered request or a malformed signature, and counts each", () => {
  const f = fixture();
  const good = f.sign();
  const variants = [
    f.sign(undefined, { key: "W".repeat(43) }),
    { ...good, body: Buffer.from(JSON.stringify({ label: "DmzBot app (Cloud)", ttlSeconds: 600 })) },
    { ...good, nonce: "nonce-tampered-000" },
    { ...good, timestamp: String(Number(good.timestamp) + 1) },
    { ...good, signature: good.signature.slice(3) },
    { ...good, signature: `v2=${good.signature.slice(3)}` },
    { ...good, signature: undefined },
    { ...good, signature: `v1=${"A".repeat(43)}` },
  ];
  for (const request of variants) expect(f.mint(request as typeof good)).toEqual({ status: 401, body: { error: "invalid_signature" } });
  expect(f.sessions.openPairings()).toHaveLength(0);
  expect(f.sessions.failureSources()).toEqual(["203.0.113.9"]);
  expect(f.mint(good).status).toBe(200);
});

it("locks out a source that keeps sending bad signatures", () => {
  const f = fixture();
  for (let i = 0; i < 10; i++) f.mint(f.sign(undefined, { key: "W".repeat(43) }));
  expect(f.mint().status).toBe(429);
  expect(f.mint(f.sign(), "192.0.2.77").status).toBe(200);
});

it("accepts only a fresh timestamp", () => {
  const f = fixture();
  const skew = CLOUD_PAIRING_SKEW_S * 1000;
  expect(f.mint(f.sign(undefined, { at: f.now() - skew })).status).toBe(200);
  expect(f.mint(f.sign(undefined, { at: f.now() + skew })).status).toBe(200);
  expect(f.mint(f.sign(undefined, { at: f.now() - skew - 1000 }))).toEqual({ status: 401, body: { error: "stale_request" } });
  expect(f.mint(f.sign(undefined, { at: f.now() + skew + 1000 }))).toEqual({ status: 401, body: { error: "stale_request" } });
});

it("refuses a replayed request for as long as its timestamp could be accepted", () => {
  const f = fixture();
  const request = f.sign();
  expect(f.mint(request).status).toBe(200);
  expect(f.mint(request)).toEqual({ status: 401, body: { error: "replayed_request" } });
  expect(f.sessions.openPairings()).toHaveLength(1);
  f.advance(CLOUD_PAIRING_NONCE_MS - 1);
  expect(f.mint(f.sign(undefined, { nonce: request.nonce }))).toEqual({ status: 401, body: { error: "replayed_request" } });
  expect(f.sessions.openPairings()).toHaveLength(0);
});

it("keeps every window single use and short lived, capping what the Admin asks for", () => {
  const f = fixture();
  const granted = f.mint();
  expect(f.exchange(granted.body.code as string).ok).toBe(true);
  expect(f.exchange(granted.body.code as string).ok).toBe(false);
  expect(f.exchange(granted.body.credential as string).ok).toBe(false);
  const long = f.mint(f.sign(JSON.stringify({ ttlSeconds: 86_400 })));
  expect(long.body.expiresAt).toBe(f.now() + CLOUD_PAIRING_MAX_TTL_S * 1000);
  f.advance(CLOUD_PAIRING_MAX_TTL_S * 1000);
  expect(f.exchange(long.body.code as string).ok).toBe(false);
  const plain = f.mint(f.sign("{}"));
  expect(plain.body.expiresAt).toBe(f.now() + 300_000);
  expect(f.exchange(plain.body.code as string)).toMatchObject({ ok: true, session: { label: "DmzBot Cloud" } });
});

it("opens a browser sign-in only a browser redeems, by credential alone, for at most two minutes", () => {
  const f = fixture();
  const granted = f.mint(f.sign(JSON.stringify({ label: "Web browser (Cloud page)", ttlSeconds: 120, purpose: "browser", owner: "ada@example.test" })));
  expect(f.mint(f.sign(JSON.stringify({ purpose: "browser", owner: "ada.o'neil+cloud@example-mail.test" }))).status).toBe(200);
  expect(granted.status).toBe(200);
  expect(Object.keys(granted.body).sort()).toEqual(["credential", "expiresAt", "purpose"]);
  expect(granted.body).toMatchObject({ credential: expect.stringMatching(/^dmz_pair_[A-Za-z0-9_-]{43}$/), expiresAt: f.now() + 120_000, purpose: "browser" });
  const credential = granted.body.credential as string;
  expect(f.sessions.previewBrowserSignIn(credential)).toEqual({ owner: "ada@example.test", expiresAt: f.now() + 120_000 });
  expect(f.exchange(credential).ok).toBe(false);
  expect(f.exchange(credential, "198.51.100.4", true)).toMatchObject({ ok: true, session: { scopes: ["admin", "client"], owner: "ada@example.test" } });
  expect(f.sessions.previewBrowserSignIn(credential)).toBeNull();
  expect(f.exchange(credential, "198.51.100.5", true).ok).toBe(false);
  const long = f.mint(f.sign(JSON.stringify({ ttlSeconds: 600, purpose: "browser", owner: "ada@example.test" })));
  expect(long.body.expiresAt).toBe(f.now() + CLOUD_BROWSER_SIGN_IN_MAX_TTL_S * 1000);
  expect(f.mint(f.sign(JSON.stringify({ purpose: "browser", owner: "ada@example.test" }))).body.expiresAt).toBe(f.now() + CLOUD_BROWSER_SIGN_IN_MAX_TTL_S * 1000);
  f.advance(CLOUD_BROWSER_SIGN_IN_MAX_TTL_S * 1000);
  expect(f.exchange(long.body.credential as string, "198.51.100.4", true).ok).toBe(false);
  const ordinary = f.mint();
  expect(f.exchange(ordinary.body.credential as string, "198.51.100.4", true).ok).toBe(false);
  expect(f.exchange(ordinary.body.code as string).ok).toBe(true);
});

it("refuses a body that is not the expected JSON", () => {
  const f = fixture();
  for (const body of ["[]", "not json", JSON.stringify({ label: "tab\there" }), JSON.stringify({ label: "x".repeat(81) }),
    JSON.stringify({ ttlSeconds: 0 }), JSON.stringify({ ttlSeconds: 1.5 }), JSON.stringify({ ttlSeconds: "300" }),
    JSON.stringify({ purpose: "app" }), JSON.stringify({ purpose: true }),
    ...[undefined, "", "ada", "ada@", 7, "ada@example.test\u202Eevil", "ada@exa mple.test", "a\nb@example.test", `${"a".repeat(250)}@example.test`,
      // Printable ASCII only, one @, no angle brackets: what the Admin's email schemas accept.
      "adé@example.test", "ada@exämple.test", "<ada@example.test", "ada@example.test>", "ada@team@example.test", "ada\t@example.test", "ada@example.test\u00a0"]
      .map((owner) => JSON.stringify({ purpose: "browser", owner })),
    JSON.stringify({ owner: "not an address" })]) {
    expect(f.mint(f.sign(body)).status).toBe(400);
  }
  expect(f.sessions.openPairings()).toHaveLength(0);
});


it("treats a request the edge forwards as remote, whatever Host it claims", () => {
  const sessions = new SessionRegistry({ file: join(directory(), "sessions.json") });
  const request = (headers: Record<string, string>) => ({ method: "GET", headers, socket: { remoteAddress: "127.0.0.1", remoteFamily: "IPv4" } }) as unknown as IncomingMessage;
  const url = new URL("http://localhost/api/bots");
  // What Caddy sends upstream: the public Host plus X-Forwarded-*.
  for (const headers of [
    { host: "home-7f3k2.fly.dev", "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https" },
    { host: "localhost:8799", "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https" },
  ]) {
    const result = resolveRequestAuth(request(headers), { sessions, cookieName: "dmz_session_x", streamPath: "/api/events", url });
    expect(result.auth).toBeNull();
    expect(result.status).toBe(403);
  }
});


it("binds a fresh volume to its machine and refuses anyone else's data", () => {
  const home = directory();
  mkdirSync(join(home, "lost+found"));
  writeFileSync(join(home, ".bashrc"), "");
  expect(prepareCloudHomeVolume(home, "home-7f3k2")).toBe("new");
  expect(JSON.parse(readFileSync(join(home, CLOUD_HOME_MARKER), "utf8"))).toEqual({ version: 1, machine: "home-7f3k2" });
  expect(prepareCloudHomeVolume(home, "home-7f3k2")).toBe("existing");
  expect(() => prepareCloudHomeVolume(home, "home-other")).toThrow(/another Cloud machine/);
  const unmarked = directory();
  writeFileSync(join(unmarked, "notes.txt"), "someone's data");
  expect(() => prepareCloudHomeVolume(unmarked, "home-7f3k2")).toThrow(/Refusing to adopt/);
  expect(readFileSync(join(unmarked, "notes.txt"), "utf8")).toBe("someone's data");
});

it("ships an edge and a Fly template that keep the server private", () => {
  const edgeFile = (name: string) => readFileSync(join(import.meta.dirname, "../deploy/fly", name), "utf8");
  const caddy = edgeFile("edge-routes.caddy");
  expect(edgeFile("Caddyfile")).toMatch(/^:8080 \{\n\timport edge-routes\.caddy\n\}\n/m);
  expect(edgeFile("Caddyfile")).toMatch(/^\tauto_https off$/m);
  expect(edgeFile("Caddyfile.tls")).toMatch(/^http:\/\/:8080 \{\n\timport edge-routes\.caddy\n\}\n\n\{\$DMZ_CLOUD_PUBLIC_HOST\} \{\n\timport edge-routes\.caddy\n\}\n/m);
  expect(edgeFile("Caddyfile.tunnel")).toMatch(/^:8080 \{\n\timport edge-routes\.caddy\n\}\n\n:8812 \{\n\tbind 127\.0\.0\.1\n\timport edge-routes\.caddy\n\}\n/m);
  // Only the edge that ends TLS issues certificates, and its issuers are the launcher's to say (edgeCertIssuers).
  expect(edgeFile("Caddyfile.tls").match(/^\t\{\$DMZ_CLOUD_EDGE_CERT_ISSUERS\}$/gm)).toHaveLength(1);
  for (const config of [edgeFile("Caddyfile"), edgeFile("Caddyfile.tunnel")]) expect(config).not.toContain("DMZ_CLOUD_EDGE_CERT_ISSUERS");
  // The tunnel's listener, on loopback alone, believes Cloudflare's header; :8080 believes only what the launcher says.
  expect(edgeFile("Caddyfile.tunnel")).toMatch(/^\tservers 127\.0\.0\.1:8812 \{\n\t\ttrusted_proxies static 127\.0\.0\.1\/32\n\t\ttrusted_proxies_strict\n\t\tclient_ip_headers Cf-Connecting-IP\n\t\}$/m);
  expect(edgeFile("Caddyfile.tunnel").match(/^\s*(?:trusted_proxies|client_ip_headers)\b/gm)).toHaveLength(4);
  for (const config of [edgeFile("Caddyfile"), edgeFile("Caddyfile.tls"), edgeFile("Caddyfile.tunnel")]) {
    expect(config.match(/^(?!#)\S[^\n]* \{$/gm)?.length, "every site imports the same routes").toBe(config.match(/^\timport edge-routes\.caddy$/gm)?.length);
    expect(config).not.toMatch(/reverse_proxy|respond/);
    // Who may name the client on :8080 and 443, and in which header, is the launcher's to say (edgeClientAddress).
    expect(config).toMatch(/^\t\ttrusted_proxies static \{\$DMZ_CLOUD_EDGE_TRUSTED_PROXIES\}\r?\n\t\ttrusted_proxies_strict\r?\n\t\tclient_ip_headers \{\$DMZ_CLOUD_EDGE_CLIENT_IP_HEADER\}\r?\n/m);
  }
  for (const config of [edgeFile("Caddyfile"), edgeFile("Caddyfile.tls")]) expect(config.match(/^\s*(?:trusted_proxies|client_ip_headers)\b/gm)).toHaveLength(2);
  expect(caddy).not.toMatch(/trusted_proxies|client_ip_headers/);
  const upstreams = [...caddy.matchAll(/reverse_proxy (\S+)/g)].map(match => match[1]);
  expect(new Set(upstreams)).toEqual(new Set(["127.0.0.1:8799", "127.0.0.1:8800"]));
  expect(caddy).toMatch(/handle \/hooks\/\* \{\s*reverse_proxy 127\.0\.0\.1:8800 \{/);
  expect(caddy.match(/127\.0\.0\.1:8800/g)).toHaveLength(1);
  const homeStart = caddy.indexOf("handle @home {");
  let homeEnd = homeStart + "handle @home {".length;
  for (let depth = 1; depth > 0; homeEnd++) depth += caddy[homeEnd] === "{" ? 1 : caddy[homeEnd] === "}" ? -1 : 0;
  expect(caddy.slice(homeStart, homeEnd)).toContain("handle /hooks/* {");
  expect(caddy.match(/header_up X-Forwarded-For \{client_ip\}/g)).toHaveLength(upstreams.length);
  expect(caddy.match(/lb_try_interval 50ms/g)).toHaveLength(upstreams.length);
  // The root supervisor's code is root's, dmzbot owns only the volume; the image's last step refuses to build otherwise.
  const dockerfile = readFileSync(join(import.meta.dirname, "../Dockerfile"), "utf8");
  const image = dockerfile.slice(dockerfile.indexOf("FROM runtime AS cloud-home"), dockerfile.indexOf("FROM runtime AS server"));
  const check = image.indexOf('untrusted="$(find /app /usr/local/bin/caddy /usr/local/bin/cloudflared \\( ! -user root -o ! -type l -perm /022 \\) -print)"');
  expect(image.slice(check)).toMatch(/^untrusted=.*\n && if \[ -n "\$untrusted" \]; then .*exit 1; fi \\\n/);
  expect(check).toBeGreaterThan(image.lastIndexOf("COPY "));
  expect(check).toBeLessThan(image.indexOf("CMD ["));
  expect(image).toContain("COPY deploy/fly/Caddyfile deploy/fly/Caddyfile.tls deploy/fly/Caddyfile.tunnel deploy/fly/edge-routes.caddy /app/cloud/");
  // The build's own Caddy validates Caddyfile.tls as the launcher renders it with a fallback CA.
  expect(image).toContain('DMZ_CLOUD_EDGE_CERT_ISSUERS="$(DMZ_CLOUD_EDGE_ACME_EMAIL=validate@example.com node --input-type=module -e \'import { edgeCertIssuers } from "/app/dist-server/cloud-home-start.js"; process.stdout.write(edgeCertIssuers(process.env));\')" caddy validate --config /app/cloud/Caddyfile.tls');
  // The bot box (server/bot-box) needs bubblewrap and socat in the image; pnpm is what bots' projects ask for.
  expect(image).toMatch(/apt-get install -y --no-install-recommends [^\n]*\bbubblewrap\b[^\n]*\bsocat\b/);
  expect(image).toMatch(/npm install -g pnpm@10\.33\.0/);
  expect(image).toContain("bwrap --version && socat -V");
  // uvx, so a connector someone runs with it can come along when they move here (server/cloud-connections.ts).
  expect(image).toMatch(/ARG UV_VERSION=\d+\.\d+\.\d+/);
  expect(image).toContain("install -m 0755 /tmp/uv-install/uv /tmp/uv-install/uvx /usr/local/bin/");
  expect(image).toContain('uv --version | grep -qF "uv ${UV_VERSION}"');
  const fly = readFileSync(join(import.meta.dirname, "../deploy/fly/fly.toml"), "utf8");
  expect(fly).toMatch(/internal_port = 8080/);
  expect(fly).toMatch(/destination = "\/data"/);
  expect(fly).toMatch(/path = "\/api\/health"/);
  const env = /\[env\]([\s\S]*?)\n\[/.exec(fly)![1];
  for (const secretKey of ["DMZ_CLOUD_BOOTSTRAP_SECRET", "DMZ_CLOUD_ADMIN_URL"]) expect(env).not.toMatch(new RegExp(`^\\s*${secretKey}\\s*=`, "m"));
  expect(fly).not.toContain("DMZ_HOSTED_");
});

it("records the first finished bot turn once, on a Cloud home only, and a moved workspace never brings its own", () => {
  const now = new Date("2026-09-30T08:00:00.000Z");
  const turn = { cloudHome: true, recorded: undefined, ok: true, known: true, now };
  expect(firstCloudTurnPatch(turn)).toEqual({ onboarding: { firstTurnAt: "2026-09-30T08:00:00.000Z" } });
  expect(firstCloudTurnPatch({ ...turn, cloudHome: false })).toBeNull();
  expect(firstCloudTurnPatch({ ...turn, recorded: "2026-09-29T08:00:00.000Z" })).toBeNull();
  expect(firstCloudTurnPatch({ ...turn, ok: false })).toBeNull();
  expect(firstCloudTurnPatch({ ...turn, known: false })).toBeNull();
  const mac = { language: "en", onboarding: { completedAt: "2026-09-01T00:00:00.000Z", version: 1, firstTurnAt: "2026-08-01T00:00:00.000Z" } };
  expect(restoredWorkspaceConfig(portableWorkspaceConfig(mac), { onboarding: { hintsSeen: ["cloud-setup-hidden"] } }).onboarding)
    .toEqual({ hintsSeen: ["cloud-setup-hidden"] });
  expect(restoredWorkspaceConfig(portableWorkspaceConfig(mac), {}).onboarding).toBeUndefined();
});

it("boots as a Team Cloud with the Admin's team id and name, and refuses a team without them", () => {
  const team = cloudHomeConfiguration(contract({ DMZ_CLOUD_ROLE: "team", DMZ_CLOUD_TEAM_ID: "team-7f3a", DMZ_CLOUD_TEAM_NAME: " Acme " }))!;
  expect(team).toMatchObject({ role: "team", team: { id: "team-7f3a", name: "Acme" } });
  expect(cloudHomeConfiguration(contract())).toMatchObject({ role: "home", team: null });
  expect(() => cloudHomeConfiguration(contract({ DMZ_CLOUD_ROLE: "team" }))).toThrow(/DMZ_CLOUD_TEAM_ID/);
  expect(() => cloudHomeConfiguration(contract({ DMZ_CLOUD_ROLE: "team", DMZ_CLOUD_TEAM_ID: "team-7f3a" }))).toThrow(/DMZ_CLOUD_TEAM_NAME/);
  expect(() => cloudHomeConfiguration(contract({ DMZ_CLOUD_ROLE: "team", DMZ_CLOUD_TEAM_ID: "../x", DMZ_CLOUD_TEAM_NAME: "Acme" }))).toThrow(/DMZ_CLOUD_TEAM_ID/);
  expect(() => cloudHomeConfiguration(contract({ DMZ_CLOUD_ROLE: "team", DMZ_CLOUD_TEAM_ID: "t", DMZ_CLOUD_TEAM_NAME: "a\nb" }))).toThrow(/DMZ_CLOUD_TEAM_NAME/);
  expect(() => cloudHomeConfiguration(contract({ DMZ_CLOUD_ROLE: "team", DMZ_CLOUD_TEAM_ID: "t", DMZ_CLOUD_TEAM_NAME: "x".repeat(81) }))).toThrow(/DMZ_CLOUD_TEAM_NAME/);
});

it("a Team Cloud takes the team's default language from the Admin, and boots in its own default when it is missing or unknown", () => {
  const team = (language?: string) => cloudHomeConfiguration(contract({ DMZ_CLOUD_ROLE: "team", DMZ_CLOUD_TEAM_ID: "team-7f3a", DMZ_CLOUD_TEAM_NAME: "Acme", ...(language === undefined ? {} : { DMZ_CLOUD_TEAM_LANGUAGE: language }) }))!.team;
  expect(team("de")).toEqual({ id: "team-7f3a", name: "Acme", language: "de" });
  expect(team(" PT-BR ")).toMatchObject({ language: "pt-br" });
  expect(team()).toEqual({ id: "team-7f3a", name: "Acme" });
  for (const value of ["", "not a language", "../x", "e"]) expect(team(value)).toEqual({ id: "team-7f3a", name: "Acme" });
});

it("a Team Cloud's pairing binds the Admin's member claim to the session it opens: role to scopes, address to the person", () => {
  const root = directory();
  let now = 1_800_000_000_000;
  const sessions = new SessionRegistry({ file: join(root, "sessions.json"), now: () => now });
  const pairing = createCloudPairing({ secret, sessions, team: { id: "team-1", name: "Acme" }, now: () => now });
  let counter = 0;
  const mint = (claims: Record<string, unknown>) => {
    const body = JSON.stringify({ label: "DmzBot app (Team Cloud)", ttlSeconds: 300, ...claims });
    const timestamp = String(Math.floor(now / 1000)), nonce = `nonce-${String(++counter).padStart(12, "0")}`;
    return pairing.handle({ timestamp, nonce, signature: `v1=${cloudPairingSignature(secret, timestamp, nonce, body)}`, body: Buffer.from(body), source: "203.0.113.9" });
  };
  const member = mint({ team: { id: "team-1", name: "Acme" }, member: { email: "Ada@Acme.test", role: "member" } });
  expect(member.status).toBe(200);
  const paired = sessions.exchange({ code: member.body.code as string, label: "", source: "198.51.100.4" });
  expect(paired).toMatchObject({ ok: true, session: { scopes: ["client"], email: "ada@acme.test", teamRole: "member" } });
  const admin = sessions.exchange({ code: mint({ member: { email: "ben@acme.test", role: "admin" } }).body.code as string, label: "", source: "198.51.100.4" });
  expect(admin).toMatchObject({ ok: true, session: { scopes: ["admin", "client"], teamRole: "admin" } });
  const owner = sessions.exchange({ code: mint({ member: { email: "olive@acme.test", role: "owner" } }).body.code as string, label: "", source: "198.51.100.4" });
  expect(owner).toMatchObject({ ok: true, session: { scopes: ["admin", "client"], teamRole: "owner" } });
  expect(mint({})).toEqual({ status: 400, body: { error: "member_required" } });
  expect(mint({ member: { email: "x@acme.test", role: "superuser" } })).toEqual({ status: 400, body: { error: "invalid_member" } });
  expect(mint({ team: { id: "team-2" }, member: { email: "x@acme.test", role: "member" } })).toEqual({ status: 400, body: { error: "team_mismatch" } });
  // The session is the Admin's claim: the sign-in list never revalidates or revokes it, and it ends within the hour.
  const record = sessions.list().find((session) => session.email === "ada@acme.test")!;
  expect(record).toMatchObject({ teamRole: "member", scopes: ["client"] });
  expect(record.expiresAt).toBe(now + 3_600_000);
  expect(JSON.parse(readFileSync(join(root, "sessions.json"), "utf8")).sessions.find((session: { email?: string }) => session.email === "ada@acme.test")).toMatchObject({ membershipAuthority: "team" });
  sessions.revalidateEmailSessions();
  expect(sessions.list().filter((session) => session.email).length).toBe(3);
  now += 3_000_000;
  // Used all along, it still ends at the hour: renewing never moves a team session's end.
  expect(sessions.renew(record.id)).toBe(false);
  expect(sessions.list().find((session) => session.id === record.id)!.expiresAt).toBe(record.expiresAt);
  now += 600_000 - 1;
  expect(sessions.authenticate((paired as { token: string }).token)).toBeTruthy();
  now += 2;
  expect(sessions.authenticate((paired as { token: string }).token)).toBeNull();
});

it("a Team Cloud pairing at a new role ends that person's sessions, phones and waiting codes at the old role at once", () => {
  const root = directory();
  const now = 1_800_000_000_000;
  const sessions = new SessionRegistry({ file: join(root, "sessions.json"), now: () => now });
  const pairing = createCloudPairing({ secret, sessions, team: { id: "team-1", name: "Acme" }, now: () => now });
  let counter = 0;
  const mint = (email: string, role: string) => {
    const body = JSON.stringify({ label: "DmzBot app (Team Cloud)", ttlSeconds: 300, member: { email, role } });
    const timestamp = String(Math.floor(now / 1000)), nonce = `nonce-${String(++counter).padStart(12, "0")}`;
    return pairing.handle({ timestamp, nonce, signature: `v1=${cloudPairingSignature(secret, timestamp, nonce, body)}`, body: Buffer.from(body), source: "203.0.113.9" });
  };
  const redeem = (code: string) => sessions.exchange({ code, label: "", source: "198.51.100.4" }) as { ok: true; token: string; session: { id: string } };
  const admin = redeem(mint("ada@acme.test", "admin").body.code as string);
  const phone = redeem(sessions.openPairing({ scopes: ["admin", "client"], member: { email: "ada@acme.test", role: "admin" }, memberCheckedAt: now }).code);
  const waiting = mint("ada@acme.test", "admin").body.code as string;
  const ben = redeem(mint("ben@acme.test", "admin").body.code as string);
  const again = mint("ada@acme.test", "member");
  expect(again.status).toBe(200);
  expect([sessions.authenticate(admin.token), sessions.authenticate(phone.token)]).toEqual([null, null]);
  expect(sessions.exchange({ code: waiting, label: "", source: "198.51.100.4" })).toMatchObject({ ok: false });
  expect(sessions.authenticate(ben.token)).toBeTruthy();
  const member = redeem(again.body.code as string);
  expect(sessions.authenticate(member.token)).toMatchObject({ teamRole: "member", scopes: ["client"] });
  expect(mint("ada@acme.test", "member").status).toBe(200);
  expect(sessions.authenticate(member.token)).toBeTruthy();
});

it("a My Cloud refuses a team claim: it is one person's", () => {
  const f = fixture();
  expect(f.mint(f.sign(JSON.stringify({ member: { email: "ada@acme.test", role: "member" } })))).toEqual({ status: 400, body: { error: "not_a_team" } });
  expect(f.mint(f.sign(JSON.stringify({ team: { id: "team-1" } })))).toEqual({ status: 400, body: { error: "not_a_team" } });
  expect(f.sessions.openPairings()).toHaveLength(0);
});

it("a Team Cloud with remote access turned off refuses a User's browser sign-in, keeps an Owner's and an Admin's, and every app pairing", () => {
  const root = directory();
  let off = true, counter = 0;
  const now = 1_800_000_000_000;
  const sessions = new SessionRegistry({ file: join(root, "sessions.json"), now: () => now });
  const pairing = createCloudPairing({ secret, sessions, team: { id: "team-1", name: "Acme" }, memberBrowserOff: () => off, now: () => now });
  const mint = (claims: Record<string, unknown>) => {
    const body = JSON.stringify({ label: "Web browser", ttlSeconds: 120, ...claims });
    const timestamp = String(Math.floor(now / 1000)), nonce = `nonce-${String(++counter).padStart(12, "0")}`;
    return pairing.handle({ timestamp, nonce, signature: `v1=${cloudPairingSignature(secret, timestamp, nonce, body)}`, body: Buffer.from(body), source: "203.0.113.9" });
  };
  const browser = (email: string, role: string) => mint({ purpose: "browser", owner: email, member: { email, role } });
  expect(browser("ada@acme.test", "member")).toEqual({ status: 403, body: { error: "remote_access_off" } });
  expect(browser("ben@acme.test", "admin").status).toBe(200);
  expect(browser("olive@acme.test", "owner").status).toBe(200);
  expect(mint({ member: { email: "ada@acme.test", role: "member" } }).status, "the app's pairing stays: it is how the team reaches its Cloud").toBe(200);
  off = false;
  expect(browser("ada@acme.test", "member").status).toBe(200);
  // Turned off again: the User's open browser signs out, the admins' stay.
  const ada = sessions.exchange({ code: (browser("ada@acme.test", "member").body.credential as string), browser: true, label: "", source: "s" });
  const ben = sessions.exchange({ code: (browser("ben@acme.test", "admin").body.credential as string), browser: true, label: "", source: "s" });
  expect(ada.ok && ben.ok).toBe(true);
  expect(sessions.closeMemberBrowsers()).toBe(1);
  expect(sessions.list().map((session) => session.email)).toEqual(expect.arrayContaining(["ben@acme.test"]));
  expect(sessions.list().map((session) => session.email)).not.toContain("ada@acme.test");
});
