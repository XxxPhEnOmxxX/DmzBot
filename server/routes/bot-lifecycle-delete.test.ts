// Deleting a bot judges again right before anything goes (2026-12-17-29): what turns up between the request and that
// moment still keeps the bot.
import { describe, expect, it } from "vitest";

import { createBotLifecycleRoutes, type BotLifecycleRouteDeps } from "./bot-lifecycle.ts";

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

    const run = routes({ method: "DELETE", path: "/api/bots/abc", auth: { kind: "loopback" }, json: () => {} } as never);

    await expect(run).rejects.toMatchObject({ status: 403, errorKey: "serverError.bot.usedByOthers", message: "Other people use this bot." });
  });
});
