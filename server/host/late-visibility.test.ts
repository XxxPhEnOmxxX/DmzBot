// A body can take minutes to arrive (2026-12-17-26): what was read of the sender before it may no longer hold.
import type { IncomingMessage, ServerResponse } from "node:http";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";

import { BOT_MANAGERS_KEY, memberAudience } from "../audience.ts";
import { VisibleSet, type Viewer } from "../bot-visibility.ts";
import { readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createGithubSignInRoutes } from "../routes/github-sign-in.ts";
import { ownerTestSession } from "../testing/session.ts";
import { hiddenThreadRefusal, NO_SUCH_CONVERSATION } from "./team-private.ts";

describe("someone who stops managing bots while the body arrives", () => {
  it("no longer names a conversation that only whoever manages bots reads", async () => {
    const bot = { id: "helper", threadId: "lost", visibility: undefined };
    const audiences = { of: () => memberAudience(BOT_MANAGERS_KEY), person: "diego" };
    let viewer: Viewer = { kind: "member", person: "diego", manages: true };
    const set = () => new VisibleSet([bot], [], viewer, () => ({ bot: "helper" }), audiences);
    const req = new PassThrough() as PassThrough & IncomingMessage;
    expect(hiddenThreadRefusal(req, "/api/routines", new URLSearchParams(), set(), () => "lost", set)).toBeNull();
    const read = readBody(req);
    viewer = { kind: "member", person: "diego" };
    req.end(JSON.stringify({ sourceThreadId: "lost" }));
    await expect(read).rejects.toMatchObject({ message: NO_SUCH_CONVERSATION, status: 404 });
  });
});

describe("a GitHub token whose session stops naming its sender while it arrives", () => {
  it("is refused and saved nowhere", async () => {
    const auth = ownerTestSession() as Extract<RequestAuth, { kind: "session" }>;
    const saveToken = vi.fn();
    const route = createGithubSignInRoutes({ signIn: { saveToken } as never });
    let status = 0;
    await route({
      req: { headers: {}, socket: {} } as unknown as IncomingMessage, res: { setHeader: () => {} } as unknown as ServerResponse,
      url: new URL("http://127.0.0.1/api/github/sign-in/token"), path: "/api/github/sign-in/token", method: "POST", auth,
      readBody: async () => { auth.session = { ...auth.session, identityPerson: undefined, userId: undefined, email: undefined }; return { token: "github_pat_fixture" }; },
      json: (_res: unknown, code: number) => { status = code; },
    } as never);
    expect(status).toBe(403);
    expect(saveToken).not.toHaveBeenCalled();
  });
});
