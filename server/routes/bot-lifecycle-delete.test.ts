// Deleting a bot judges again right before anything goes (2026-12-17-29): what turns up between the request and that
// moment still keeps the bot.
import { describe, expect, it, vi } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { ownerTestSession } from "../testing/session.ts";
import { createBotLifecycleRoutes, type BotLifecycleRouteDeps } from "./bot-lifecycle.ts";

const sender = vi.hoisted(() => ({ check: (auth: unknown) => auth }));
vi.mock("../request-auth.ts", async (original) => ({
  ...await original<typeof import("../request-auth.ts")>(),
  requireSender: (_req: unknown, auth: RequestAuth) => sender.check(auth),
}));

describe("DELETE /api/bots/:id", () => {
  it("is refused at the moment of deleting what was allowed when asked", async () => {
    let answer: { error: string; errorKey: string } | null = null;
    const routes = createBotLifecycleRoutes({
      routines: () => null,
      deleteRefusal: () => answer,
      deleteBotWithLifecycle: async (_botId, revalidate) => {
        answer = { error: "Other people use this bot.", errorKey: "serverError.bot.usedByOthers" };
        revalidate();
        return { status: 200, body: { ok: true } };
      },
    } as Partial<BotLifecycleRouteDeps> as BotLifecycleRouteDeps);

    const run = routes({ method: "DELETE", path: "/api/bots/abc", auth: ownerTestSession(), json: () => {} } as never);

    await expect(run).rejects.toMatchObject({ status: 403, errorKey: "serverError.bot.usedByOthers", message: "Other people use this bot." });
  });

  // The same judgement a late body gets (2026-12-17-26): a session ended or a profile changed while the bot's computers
  // were being removed.
  it("is refused when whoever asked no longer passes at the moment of deleting", async () => {
    const gone = Object.assign(new Error("Your session has expired."), { status: 401 });
    let deleted = false;
    sender.check = () => { throw gone; };
    const routes = createBotLifecycleRoutes({
      routines: () => null,
      deleteRefusal: () => null,
      deleteBotWithLifecycle: async (_botId, revalidate) => { revalidate(); deleted = true; return { status: 200, body: { ok: true } }; },
    } as Partial<BotLifecycleRouteDeps> as BotLifecycleRouteDeps);

    const run = routes({ method: "DELETE", path: "/api/bots/abc", auth: ownerTestSession(), json: () => {} } as never);

    await expect(run).rejects.toBe(gone);
    expect(deleted).toBe(false);
  });
});
