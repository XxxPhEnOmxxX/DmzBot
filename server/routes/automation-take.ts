// Taking another person's routine, webhook or app event over, from the screen (ADR 0027): POST /api/<kind>/:id/take.
import type { createTake } from "../host/take.ts";
import { PASS, type RouteHandler } from "./table.ts";

const KINDS = { routines: "routine", webhooks: "webhook", "app-triggers": "app" } as const;

export function createAutomationTakeRoutes(deps: { take: Pick<ReturnType<typeof createTake>, "now"> }): RouteHandler {
  return async ({ res, path, method, auth, json }) => {
    const match = method === "POST" ? path.match(/^\/api\/(routines|webhooks|app-triggers)\/([\w-]+)\/take$/) : null;
    if (!match) return PASS;
    const { status, body } = await deps.take.now(auth, KINDS[match[1] as keyof typeof KINDS], match[2]!);
    json(res, status, body);
  };
}
