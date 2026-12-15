import { mkdtempSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { cloudRequestSignature, createCloudPairing } from "./cloud-home.ts";
import { requestSource } from "./request-auth.ts";
import { PAIRING_LOCKOUT, SessionRegistry } from "./sessions.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const directories: string[] = [];
afterEach(async () => { for (const directory of directories.splice(0)) await removeTempDir(directory); });

const secret = "S".repeat(43);

/** A request as the server receives it: the edge on loopback, with X-Forwarded-For set to the address it trusts. */
const fromEdge = (client: string) =>
  // SAFETY: only headers and the socket peer are read
  ({ headers: { "x-forwarded-for": client, "x-forwarded-proto": "https" }, method: "POST", socket: { remoteAddress: "127.0.0.1" } }) as unknown as IncomingMessage;
const direct = (peer: string, headers: Record<string, string>) =>
  // SAFETY: only headers and the socket peer are read
  ({ headers, method: "POST", socket: { remoteAddress: peer } }) as unknown as IncomingMessage;

it("counts each client behind the edge on its own: one stranger's wrong codes lock out neither a member nor the Admin", () => {
  const directory = mkdtempSync(join(tmpdir(), "dmz-cloud-address-"));
  directories.push(directory);
  let now = 1_800_000_000_000;
  const sessions = new SessionRegistry({ file: join(directory, "sessions.json"), now: () => now });
  const team = { id: "team-1", name: "Acme" };
  const pairing = createCloudPairing({ secret, sessions, team, now: () => now });
  const adminPairs = (source: string) => {
    const body = Buffer.from(JSON.stringify({ label: "Phone", team: { id: team.id }, member: { email: "ana@acme.example", role: "member" } }));
    const timestamp = String(Math.floor(now / 1000)), nonce = `nonce-${now}-${source}`.replace(/[^\w-]/g, "-");
    const signature = `v1=${cloudRequestSignature(secret, timestamp, nonce, "POST", "/api/cloud/pairing", body)}`;
    return pairing.handle({ timestamp, nonce, signature, body, source });
  };

  const stranger = requestSource(fromEdge("203.0.113.7"));
  for (let i = 0; i < PAIRING_LOCKOUT.failures; i++) expect(sessions.exchange({ code: "AAAAAAAAAAAA", label: "", source: stranger }).ok).toBe(false);
  expect(sessions.exchange({ code: "AAAAAAAAAAAA", label: "", source: stranger })).toMatchObject({ ok: false, status: 429 });

  // The Admin's request reaches the edge through the agent, whose address the edge names like any other.
  const admin = adminPairs(requestSource(fromEdge("172.17.0.1")));
  expect(admin.status).toBe(200);
  const member = requestSource(fromEdge("198.51.100.20"));
  expect(sessions.exchange({ code: "AAAAAAAAAAAA", label: "", source: member })).toMatchObject({ ok: false, status: 401 });
  expect(sessions.exchange({ code: String(admin.body.code), label: "Phone", source: member }).ok).toBe(true);

  // The edge is the only loopback peer: a forwarded header from any other peer names nobody, so a stranger who forges
  // a new address on each try is still one source.
  const spoofed = new Set(Array.from({ length: 5 }, (_, i) => requestSource(direct("203.0.113.9", { "x-forwarded-for": `10.9.9.${i}`, "cf-connecting-ip": `10.8.8.${i}` }))));
  expect([...spoofed]).toEqual(["203.0.113.9"]);
  // Only the edge's own hop counts: a client's forged X-Forwarded-For comes before it.
  expect(requestSource(fromEdge("10.9.9.9, 203.0.113.7"))).toBe(stranger);

  now += PAIRING_LOCKOUT.lockMs + 1;
  expect(adminPairs(stranger).status).toBe(200);
});
