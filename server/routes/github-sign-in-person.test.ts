// The GitHub sign-in routes in server mode (2026-12-17-21): each signed-in person reaches their own and nothing else, and
// nothing is taken where the server cannot hold a person's credential.
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";

import type { GithubSignIn } from "../github/sign-in.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { SessionRecord } from "../sessions.ts";
import { createGithubSignInRoutes } from "./github-sign-in.ts";

const person = (userId: string, scopes: Array<"admin" | "client">): RequestAuth => ({
  kind: "session", via: "cookie", scopes,
  session: { id: `s-${userId}`, tokenHash: "0".repeat(64), label: "Browser", scopes, createdAt: 1, lastSeenAt: 1, expiresAt: 9_000, identityPerson: true, userId, email: `${userId}@example.test` } as SessionRecord,
});
const ANA = person("ana", ["client"]);
const ADMIN = person("root", ["admin", "client"]);
const PASTED = ["github", "pat", "11FIXTURE0", "y".repeat(40)].join("_");

async function call(auth: RequestAuth, method: string, path: string, available = true) {
  const seen: Array<[string, string]> = [];
  const note = (action: string) => vi.fn(async (audience: string) => { seen.push([action, audience]); return { state: "signed-out" as const, download: false }; });
  const signIn: Pick<GithubSignIn, "status" | "start" | "cancel" | "saveToken" | "signOut"> = { status: note("status"), start: note("start"), cancel: note("cancel"), saveToken: note("token"), signOut: note("sign-out") };
  const route = createGithubSignInRoutes({ signIn, team: true, available: () => available });
  const answers: Array<{ status: number; body: { error?: string } }> = [];
  await route({
    req: { headers: { host: "127.0.0.1:8799" }, socket: { remoteAddress: "127.0.0.1" } } as unknown as IncomingMessage, res: { setHeader: () => {} } as unknown as ServerResponse,
    url: new URL(`http://127.0.0.1:8799${path}`), path, method, auth,
    json: (_res, status, body) => { answers.push({ status, body: body as { error?: string } }); }, readBody: async () => ({ token: PASTED }),
  });
  return { answer: answers[0]!, seen };
}

describe("GitHub sign-in routes in server mode", () => {
  it("reach the signed-in person's own sign-in, an administrator's included", async () => {
    for (const [auth, id] of [[ANA, "ana"], [ADMIN, "root"]] as const) {
      const { answer, seen } = await call(auth, "POST", "/api/github/sign-in/token");
      expect(answer.status).toBe(200);
      expect(seen).toEqual([["token", personKeyOf(id)]]);
    }
  });

  it("refuse the loopback and a session that names no person", async () => {
    const paired: RequestAuth = { kind: "session", via: "bearer", scopes: ["admin"], session: { id: "d", tokenHash: "0".repeat(64), label: "Phone", scopes: ["admin"], createdAt: 1, lastSeenAt: 1, expiresAt: 9_000 } as SessionRecord };
    for (const auth of [{ kind: "loopback", scopes: ["admin"] } as RequestAuth, paired]) {
      const { answer, seen } = await call(auth, "GET", "/api/github/sign-in");
      expect(answer.status).toBe(403);
      expect(answer.body.error).not.toContain("Cloud");
      expect(seen).toEqual([]);
    }
  });

  it("take no sign-in where the bot sandbox cannot keep it, and still let one be removed", async () => {
    for (const path of ["/api/github/sign-in/start", "/api/github/sign-in/token"]) {
      const { answer, seen } = await call(ANA, "POST", path, false);
      expect(answer.status).toBe(409);
      expect(answer.body.error).toContain("sandbox");
      expect(seen).toEqual([]);
    }
    expect((await call(ANA, "POST", "/api/github/sign-in/sign-out", false)).seen).toEqual([["sign-out", personKeyOf("ana")]]);
  });

  it("tells the screen it is the person's own, and when nothing can be connected here; local mode says neither", async () => {
    expect((await call(ANA, "GET", "/api/github/sign-in")).answer.body).toEqual({ state: "signed-out", download: false, personal: true });
    expect((await call(ANA, "GET", "/api/github/sign-in", false)).answer.body).toEqual({ state: "signed-out", download: false, personal: true, unavailable: true });
  });
});
