import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IncomingMessage } from "node:http";
import { afterEach, expect, it } from "vitest";
import { cloudHomeConfiguration, cloudHomeOffersPlace, cloudHomePlaceRefusal, firstCloudTurnPatch } from "./cloud-home.ts";
import { cloudHomeConfigured } from "./retired-modes.ts";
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
