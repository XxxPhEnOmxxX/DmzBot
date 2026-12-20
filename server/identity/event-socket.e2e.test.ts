// Who gets the event socket in server mode, and what each person is sent over it: only a signed-in browser of the
// server's own page, each person the config they may read, on the live frame and on the replay alike (2026-12-14-26:
// what remote-sessions.test.ts proved with local mode's pairing, now with identity.db's sessions).
import { once } from "node:events";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const HOST = "dmz.example.test";
const ORIGIN = `https://${HOST}`;
let server: IdentityServer, base: string;
beforeAll(async () => {
  server = await startIdentityServer();
  base = /dmzbot server on (http:\/\/127\.0\.0\.1:\d+)/u.exec(server.output())![1]!;
}, 60_000);
afterAll(async () => { await server?.stop(); });

const proxied = { host: HOST, "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https" };

async function refusedFeed(headers: Record<string, string>, origin?: string): Promise<number> {
  const ws = new WebSocket(new URL("/api/events", base), { ...(origin ? { origin } : {}), headers: { ...proxied, ...headers } });
  try {
    return await Promise.race([
      once(ws, "unexpected-response").then(([, res]) => { res.resume(); return res.statusCode as number; }),
      once(ws, "open").then(() => { throw new Error("unexpectedly subscribed"); }),
    ]);
  } finally { ws.on("error", () => {}); ws.terminate(); }
}

describe("the event socket", () => {
  it("admits only a signed-in, same-origin browser, and takes no command on it", async () => {
    const cookie = server.cookieFor([]);
    expect(await refusedFeed({ cookie })).toBe(403);
    expect(await refusedFeed({ cookie }, "https://another.example")).toBe(403);
    expect(await refusedFeed({}, ORIGIN)).toBe(401);
    expect(await refusedFeed({ cookie: "__Host-dmz_session=dmz_sess_made-up" }, ORIGIN)).toBe(401);
    const ws = new WebSocket(new URL("/api/events", base), { origin: ORIGIN, headers: { ...proxied, cookie } });
    try {
      const message = once(ws, "message");
      const ended = once(ws, "close");
      const [first] = await message;
      expect(JSON.parse(first.toString()).frame.kind).toBe("hello");
      ws.send("not a command channel");
      await ended;
    } finally { ws.terminate(); }
  }, 30_000);

  it("is closed by the server when the person's session ends, and a refused reconnect gets no frame", async () => {
    const owner = server.ownerCookie();
    const cookie = server.cookieFor([]);
    const { id } = (await server.answer("GET", "/api/identity/me", cookie)).body.person as { id: string };
    const feed = server.stream(cookie);
    await feed.waitFor((event) => event.event === "hello");
    const ended = await server.answer("POST", `/api/identity/people/${id}/sign-out`, owner);
    expect(ended.status, JSON.stringify(ended.body)).toBe(200);
    await feed.closed();
    expect(await refusedFeed({ cookie }, ORIGIN)).toBe(401);
    const again = server.stream(cookie);
    await again.closed();
    expect(again.events).toEqual([]);
  }, 60_000);
});

describe("the config a person is sent", () => {
  it("is the same part for them on REST, on the live frame and on the replay, and never carries what only another area reads", async () => {
    const owner = server.ownerCookie();
    const reader = server.cookieFor(["usage.manage"]);
    expect((await server.answer("PUT", "/api/config", owner, {}, { openai: { key: "sk-proj-fixture-hint-a1b2" } })).status).toBe(200);
    const mine = server.stream(reader), whole = server.stream(owner);
    const hello = await mine.waitFor((event) => event.event === "hello");
    await whole.waitFor((event) => event.event === "hello");
    expect((await server.answer("PATCH", "/api/config", owner, {}, { language: "pt-br" })).status).toBe(200);
    const live = await mine.waitFor((event) => event.event === "config");
    const ownerLive = await whole.waitFor((event) => event.event === "config");
    mine.close();
    whole.close();
    expect(JSON.stringify(live.data)).not.toContain("last4");
    expect(JSON.stringify(ownerLive.data)).toContain("a1b2");
    expect(live.data.seq).toBe(ownerLive.data.seq);

    const replay = server.stream(reader, `?since=${encodeURIComponent(String(hello.data.cursor))}`);
    expect((await replay.waitFor((event) => event.event === "hello")).data.resumed).toBe(true);
    const replayed = await replay.waitFor((event) => event.event === "config");
    replay.close();
    expect(replayed.data).toEqual(live.data);
    expect(JSON.stringify(replayed.data)).not.toContain("last4");

    const rest = await server.answer("GET", "/api/config", reader);
    expect(rest.status).toBe(200);
    expect(JSON.stringify(rest.body)).not.toContain("last4");
    expect(JSON.stringify((await server.answer("GET", "/api/config", owner)).body)).toContain("a1b2");
    await server.answer("PATCH", "/api/config", owner, {}, { language: "en" });
  }, 60_000);
});
