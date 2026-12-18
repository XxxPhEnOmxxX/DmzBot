import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchVerificationServer, runControlDmz, type VerificationServer } from "../scripts/control-dmz.ts";
import { personKeyOf } from "./person-key.ts";
import { fixtureFetch, proxyHeaders } from "./testing/fixture-fetch.ts";
import { seedFixturePerson } from "./testing/server-fixture.ts";

let fixture: VerificationServer;
let botId: string;
/** Whose session a request carries, and the origin it claims when not the server's own; `null` has no session. */
type Who = { cookie: string; origin?: string } | null;
/** A member the bot is shared with: in server mode, one of its people without the owner's permissions. */
let asMember: Who;
let asOwner: Who;
const attacker = "https://attacker.invalid";

async function call(method: string, path: string, body?: unknown, who: Who = asOwner) {
  const response = await fixtureFetch(`${fixture.info.url}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(who?.origin ? { origin: who.origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(10_000),
  }, who);
  return { status: response.status, body: await response.json() as any };
}

describe("in server mode", () => {
  beforeAll(async () => {
    fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
    expect((await runControlDmz(["doctor"], { env: fixture.auth!.env }) as any).ok).toBe(true);
    const created = await fixture.api!("POST", "/api/bots", { name: "Browser profile fixture" });
    expect(created.status).toBe(201);
    botId = created.body.bot.id;

    const ada = seedFixturePerson(fixture.info.dataDir, fixture.info.url, { profile: "member", email: "ada@example.test" });
    const shared = await fixture.api!("PATCH", `/api/bots/${botId}`, { visibility: { people: [personKeyOf(ada.person.id)] } });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    asMember = { cookie: ada.cookie };
    asOwner = { cookie: fixture.auth!.cookie };
  }, 30_000);

  afterAll(async () => { await fixture?.close(); });

  describe("live browser route authorization", () => {
    it.each([["GET", "live"], ["POST", "action"], ["GET", "download/d1"], ["POST", "upload?chooser=c1"]])("opens %s %s to the bot's people, never to strangers or another origin", async (method, suffix) => {
      const path = `/api/bots/${botId}/browser/${suffix}`;
      const body = method === "POST" && suffix === "action" ? { viewerId: "forged", type: "take" } : undefined;
      // With the browser off, the answer past every authorization gate is that it must be enabled.
      expect((await call("PATCH", "/api/config", { features: { browser: false } })).status).toBe(200);
      expect((await call(method, path, body, null)).status).toBe(401);
      for (const who of [asMember, asOwner]) {
        const allowed = await call(method, path, body, who);
        expect(allowed.status).toBe(409);
        expect(allowed.body.error).toContain("Enable this bot's browser");
      }
      const crossOrigin = await call(method, path, body, { ...asOwner!, origin: attacker });
      expect(crossOrigin.status).toBe(403);
      // Server mode refuses a write from another origin before the route sees it; a read reaches the route's own check.
      expect(crossOrigin.body.error).toContain(method === "GET" ? "cross-origin" : "did not come from this server's own pages");
    });

    it("answers the v2 stream's handshake only for the bot's people, from its own origin", async () => {
      const stream = `${fixture.info.url.replace(/^http/, "ws")}/api/bots/${botId}/browser/stream`;
      const refused = (headers: Record<string, string>) => new Promise<number>((resolve) => {
        const socket = new WebSocket(stream, { headers } as unknown as string[]);
        socket.addEventListener("open", () => { resolve(0); socket.close(); });
        socket.addEventListener("close", (event) => resolve(event.code));
      });
      expect(await refused(proxyHeaders(null))).toBe(1006);
      expect(await refused({ ...proxyHeaders(asOwner), origin: attacker })).toBe(1006);
      const plain = await fixtureFetch(stream.replace(/^ws/, "http"), {}, asMember);
      expect(plain.status).toBe(426);
    });

    it("does not let client sessions change the bot's browser identity or shared logins", async () => {
      expect((await call("PATCH", `/api/bots/${botId}`, { browserProfile: "guest" }, asMember)).status).toBe(403);
      expect((await call("PATCH", "/api/config", { browserProfiles: [], expectedBrowserProfiles: [] }, asMember)).status).toBe(403);
    });
  });

  describe("profile list compare-and-swap", () => {
    it("rejects stale deletion without losing profiles, assignments, or a later rename", async () => {
      const original = [{ id: "work", name: "Work" }, { id: "personal", name: "Personal" }];
      const created = await call("PATCH", "/api/config", { browserProfiles: original, expectedBrowserProfiles: [] });
      expect(created.status).toBe(200);
      expect(created.body.browserProfiles).toEqual(original);
      expect((await call("PATCH", `/api/bots/${botId}`, { browserProfile: "work" })).status).toBe(200);

      const renamed = [{ id: "work", name: "Renamed work" }, original[1]];
      const saved = await call("PATCH", "/api/config", { browserProfiles: renamed, expectedBrowserProfiles: original });
      expect(saved.status).toBe(200);
      const stale = await call("PATCH", "/api/config", { browserProfiles: [], expectedBrowserProfiles: original });
      expect(stale.status).toBe(409);
      expect(stale.body.error).toContain("another window");
      expect((await call("GET", "/api/config")).body.browserProfiles).toEqual(renamed);
      const currentBot = (await call("GET", "/api/bots")).body.bots.find((bot: any) => bot.id === botId);
      expect(currentBot.browserProfile).toBe("work");

      // The fixture has no engine or saved logins.
      const removed = await call("PATCH", "/api/config", { browserProfiles: [original[1]], expectedBrowserProfiles: renamed });
      expect(removed.status).toBe(200);
      expect(removed.body.browserProfiles).toEqual([original[1]]);
      const afterRemoval = (await call("GET", "/api/bots")).body.bots.find((bot: any) => bot.id === botId);
      expect(afterRemoval.browserProfile).toBeUndefined();
    });
  });
});

// Local mode only, leaves with step 4: only there does a fixture with no browser answer "Install the browser". In
// server mode the engine is another one and the route goes on to it.
describe("live browser route authorization, in local mode", () => {
  let fixture: VerificationServer;
  let botId: string;
  let clientToken: string;
  let ownerCookie: string;
  const remote = { "x-forwarded-for": "198.51.100.18", "x-forwarded-proto": "https" };

  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10_000),
    });
    return { status: response.status, body: await response.json() as any, headers: response.headers };
  }

  beforeAll(async () => {
    fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: false });
    const env = { DMZBOT_URL: fixture.info.url };
    expect((await runControlDmz(["doctor"], { env }) as any).ok).toBe(true);
    const created = await runControlDmz(["new-bot", "--name", "Browser profile fixture"], { env }) as any;
    botId = created.bot.id;

    const clientPairing = await call("POST", "/api/auth/pairing", { scopes: ["client"] });
    expect(clientPairing.status).toBe(200);
    const client = await call("POST", "/api/auth/pair", { code: clientPairing.body.code, label: "Browser client fixture" }, remote);
    expect(client.status).toBe(200);
    clientToken = client.body.token;

    const ownerPairing = await call("POST", "/api/auth/pairing", { scopes: ["admin", "client"] });
    const owner = await call("POST", "/api/auth/pair", { code: ownerPairing.body.code, label: "Browser owner fixture", cookie: true }, remote);
    expect(owner.status).toBe(200);
    ownerCookie = owner.headers.get("set-cookie")!.split(";")[0]!;
  }, 30_000);

  afterAll(async () => { await fixture?.close(); });

    it.each([["GET", "live"], ["POST", "action"]])("opens %s %s to the bot's people, never to strangers or another origin", async (method, suffix) => {
      const path = `/api/bots/${botId}/browser/${suffix}`;
      const body = method === "POST" ? { viewerId: "forged", type: "take" } : undefined;
      expect((await call(method, path, body, remote)).status).toBe(403);
      expect((await call("PATCH", "/api/config", { features: { browser: true } })).status).toBe(200);
      const client = await call(method, path, body, { ...remote, authorization: `Bearer ${clientToken}` });
      expect(client.status).toBe(503);
      expect(client.body.error).toContain("Install the browser");
      const crossOrigin = await call(method, path, body, { ...remote, cookie: ownerCookie, origin: "https://attacker.invalid" });
      expect(crossOrigin.status).toBe(403);
      expect(crossOrigin.body.error).toContain("cross-origin");
      // No native browser is installed or launched in this fixture; the built-in browser is on by default, so the first gate met is the missing engine.
      expect((await call("PATCH", "/api/config", { features: { browser: true } })).status).toBe(200);
      const onByDefault = await call(method, path, body, { ...remote, cookie: ownerCookie });
      expect(onByDefault.status).toBe(503);
      expect(onByDefault.body.error).toContain("Install the browser");
      expect((await call("PATCH", "/api/config", { features: { browser: false } })).status).toBe(200);
      const owner = await call(method, path, body, { ...remote, cookie: ownerCookie });
      expect(owner.status).toBe(409);
      expect(owner.body.error).toContain("Enable this bot's browser");
    });

    it.each([["GET", "download/d1"], ["POST", "upload?chooser=c1"]])("opens the v2 %s %s to the bot's people only, as v1", async (method, suffix) => {
      const path = `/api/bots/${botId}/browser/${suffix}`;
      expect((await call("PATCH", "/api/config", { features: { browser: true } })).status).toBe(200);
      expect((await call(method, path, undefined, remote)).status).toBe(403);
      const client = await call(method, path, undefined, { ...remote, authorization: `Bearer ${clientToken}` });
      expect(client.status).toBe(503);
      expect(client.body.error).toContain("Install the browser");
      const crossOrigin = await call(method, path, undefined, { ...remote, cookie: ownerCookie, origin: "https://attacker.invalid" });
      expect(crossOrigin.status).toBe(403);
    });

    it("answers the v2 stream's handshake only for the bot's people, from its own origin", async () => {
      const stream = `${fixture.info.url.replace(/^http/, "ws")}/api/bots/${botId}/browser/stream`;
      const refused = (headers: Record<string, string>) => new Promise<number>((resolve) => {
        const socket = new WebSocket(stream, { headers } as unknown as string[]);
        socket.addEventListener("open", () => { resolve(0); socket.close(); });
        socket.addEventListener("close", (event) => resolve(event.code));
      });
      expect(await refused(remote)).toBe(1006);
      expect(await refused({ ...remote, cookie: ownerCookie, origin: "https://attacker.invalid" })).toBe(1006);
      const plain = await fetch(stream.replace(/^ws/, "http"), { headers: { ...remote, authorization: `Bearer ${clientToken}` } });
      expect(plain.status).toBe(426);
    });
});
