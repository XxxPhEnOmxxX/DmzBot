// A routine script reaches this server at its public origin (DMZ_PUBLIC_URL) as any stranger does. Here the request
// comes straight from this machine, with no reverse proxy's headers, the most this server could ever mistake it for.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { publicFetch } from "../host/routine-script-fetch.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer(); }, 120_000);
afterAll(async () => { await server?.stop(); });

const fromScript = (method: string, path: string, headers: Record<string, string> = {}, body?: string) => {
  const port = /dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/.exec(server.output())![1];
  const publicUrl = `http://dmz.example.test:${port}`;
  return publicFetch(
    { url: `${publicUrl}${path}`, method, headers, body, signal: AbortSignal.timeout(20_000) },
    { publicUrl, lookup: async () => [{ address: "127.0.0.1", family: 4 }] },
  );
};

describe("a routine script's request to this server", () => {
  it("arrives, and gets 401 where a session is asked for", async () => {
    expect((await fromScript("GET", "/api/health")).status).toBe(200);
    for (const path of ["/api/bots", "/api/config", "/api/identity/people", "/api/agent-addresses"]) {
      expect((await fromScript("GET", path)).status, path).toBe(401);
    }
  });

  it("reaches no internal route for coming from this machine", async () => {
    const json = { "content-type": "application/json" };
    for (const headers of [{}, { authorization: "Bearer not-a-turns-token" }, { "x-forwarded-for": "127.0.0.1", host: "localhost" }] as Array<Record<string, string>>) {
      expect((await fromScript("GET", "/api/internal/agents", headers)).status, JSON.stringify(headers)).toBe(401);
      expect((await fromScript("POST", "/api/internal/coordinate-bots", { ...json, ...headers }, "{}")).status, JSON.stringify(headers)).toBe(401);
    }
  });
});
