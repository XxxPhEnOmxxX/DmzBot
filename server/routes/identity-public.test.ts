// Coming in by an invitation (2026-12-27-90): what was asked for the person is only started once they were answered.
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";

import type { IdentityServices } from "../identity/service.ts";
import { createPublicIdentityRoutes } from "./identity-public.ts";

const session = { token: "dmzs_t", id: "s", expiresAt: 0, maxExpiresAt: Date.now() + 60_000 };

async function accept(result: object) {
  const did: string[] = [];
  const services = { onboarding: { acceptInvite: async () => result } } as unknown as IdentityServices;
  const routes = createPublicIdentityRoutes(services, (reason) => did.push(`changed ${reason}`), (personId) => did.push(`arrived ${personId}`));
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ token: "t".repeat(43), name: "New Buyer", password: "harbor-violet-27-lantern" }))]), { headers: { "content-type": "application/json" } }) as unknown as IncomingMessage;
  const res = { setHeader() {}, writeHead(status: number) { did.push(`answered ${status}`); return res; }, end() {}, once() {}, on() {} } as unknown as ServerResponse;
  await routes(req, res, "/api/identity/invites/accept", { origin: "203.0.113.7" });
  return did;
}

describe("accepting an invitation", () => {
  it("answers first, then says who came in", async () => {
    expect(await accept({ status: "done", session, deviceToken: "d", personId: "p1" })).toEqual(["answered 200", "changed people", "arrived p1"]);
  });

  it("says nobody came in when it was refused", async () => {
    expect((await accept({ status: "link" })).filter((one) => !one.startsWith("answered"))).toEqual([]);
  });
});
