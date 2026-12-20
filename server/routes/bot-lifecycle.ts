import { requireSender, type RequestAuth } from "../request-auth.ts";
import { userErrorFields } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface BotLifecycleRouteDeps {
  deleteBotWithLifecycle(botId: string, revalidate: () => void): Promise<{ status: number; body: unknown }>;
  /** Security: the route is client-scoped, so this is the gate. Why this session may not delete the bot; null when it
   * may. */
  deleteRefusal(auth: RequestAuth, botId: string): { error: string } | null;
}

export function createBotLifecycleRoutes(deps: BotLifecycleRouteDeps): RouteHandler {
  const { deleteBotWithLifecycle } = deps;
  return async ({ req, res, path, method, auth, json }) => {
    let m: RegExpMatchArray | null = null;
    m = path.match(/^\/api\/bots\/([\w-]+)$/);
    if (m && method === "DELETE") {
      const botId = m[1]!;
      const refused = deps.deleteRefusal(auth, botId);
      if (refused) return json(res, 403, refused);
      // Judged again right before anything goes: what another person started meanwhile still keeps the bot.
      const result = await deleteBotWithLifecycle(m[1], () => {
        const now = deps.deleteRefusal(requireSender(req, auth), botId);
        if (now) throw Object.assign(new Error(now.error), { status: 403 }, userErrorFields(now));
      });
      return json(res, result.status, result.body);
    }
    return PASS;
  };
}
