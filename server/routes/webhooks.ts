// The person's side of webhook automations. Deliveries land on a separate webhook-only loopback listener, so a relay never
// exposes the rest of the control surface. Only the list is a client route; the rest, the address included, needs admin.
import { AUTHOR_ONLY, editorOf } from "../host/automation-authority.ts";
import { randomUUID } from "node:crypto";

import { automationForViewer, summarized, webhookVisible, type VisibleSet } from "../bot-visibility.ts";
import type { RequestAuth } from "../request-auth.ts";
import { webhookCredential } from "../webhook-ingress.ts";
import type { WebhookManager } from "../webhooks.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

export interface WebhookRouteDeps {
  webhooks: WebhookManager;
  ingress: () => { available: boolean; baseUrl: string; error?: string };
  visible: (auth: RequestAuth) => VisibleSet;
}

export function createWebhookRoutes({ webhooks, ingress, visible }: WebhookRouteDeps): RouteHandler {
  const withCredential = (webhook: { endpointId: string }, secret: string) => {
    const status = ingress();
    return { ingress: status, credential: webhookCredential(status.baseUrl, webhook.endpointId, secret) };
  };
  return async ({ req, res, path, method, auth, json, readBody }: RouteContext) => {
    if (path === "/api/webhooks" && method === "GET") {
      const seen = visible(auth);
      const shownHooks = webhooks.list().filter((webhook) => webhookVisible(webhook, seen));
      const ownIds = new Set(shownHooks.filter((webhook) => !seen.anothersRoutine(webhook)).map((webhook) => webhook.id));
      return json(res, 200, { webhooks: shownHooks.map((webhook) => automationForViewer(webhook, seen)), attempts: webhooks.listAttempts().filter((attempt) => seen.everything || ownIds.has(attempt.webhookId)), ingress: ingress() });
    }
    if (path === "/api/webhooks" && method === "POST") {
      const body = await readBody(req);
      // Security: on a Team Cloud an admin may not see another person's own DmzBot; a webhook into it is answered
      // exactly as one into a bot that does not exist.
      if (body && typeof body === "object" && !Array.isArray(body) && !webhookVisible(body, visible(auth))) body.botId = randomUUID();
      const created = webhooks.create(body, editorOf(auth));
      return json(res, 201, { webhook: created.webhook, ...withCredential(created.webhook, created.secret) });
    }
    const match = path.match(/^\/api\/webhooks\/([\w-]+)(?:\/(rotate|test|address))?$/);
    if (!match) return PASS;
    const id = match[1]!;
    const known = webhooks.list().find((webhook) => webhook.id === id);
    if (known && !webhookVisible(known, visible(auth))) return json(res, 404, { error: "no such webhook" });
    // The address and its secret are content: whoever only sees the summary takes the webhook over first.
    if (known && (match[2] === "rotate" || match[2] === "address")) {
      const seen = visible(auth);
      if (!known.groupId && seen.automationLevel(known) !== "full") return json(res, 403, { error: AUTHOR_ONLY });
    }
    if (match[2] === "test" && method === "POST") {
      const result = webhooks.test(id, await readBody(req), editorOf(auth));
      return result ? json(res, 202, result) : json(res, 404, { error: "no such webhook" });
    }
    if (match[2] === "rotate" && method === "POST") {
      const rotated = webhooks.rotateSecret(id, editorOf(auth));
      return rotated ? json(res, 200, { webhook: rotated.webhook, ...withCredential(rotated.webhook, rotated.secret) }) : json(res, 404, { error: "no such webhook" });
    }
    // The address as it is now, which the owning bot may already have given an app: reading it never replaces it.
    if (match[2] === "address" && method === "GET") {
      const current = webhooks.currentSecret(id, false, editorOf(auth));
      if (!current || !webhookVisible(current.webhook, visible(auth))) return json(res, 404, { error: "no such webhook" });
      if (!current.secret) return json(res, 404, { error: "this address was made before addresses were kept", kept: false });
      return json(res, 200, { webhook: current.webhook, ...withCredential(current.webhook, current.secret) });
    }
    if (!match[2] && method === "PATCH") {
      const patch = await readBody(req);
      const asked = patch && typeof patch === "object" && !Array.isArray(patch) ? patch as Record<string, unknown> : null;
      // Security: the same rule as POST, on the webhook this patch would leave behind. Re-pointing one at a bot or a
      // room this viewer cannot see is answered as for a webhook that does not exist, and nothing is changed.
      if (known && asked) {
        // Trimmed the way the manager trims before it stores, so a padded id is judged as the id it becomes.
        const cleaned = (value: unknown) => (typeof value === "string" ? value.trim() : value);
        const next = { botId: cleaned(asked.botId ?? known.botId), groupId: cleaned(asked.groupId === undefined ? known.groupId : asked.groupId) };
        if (!webhookVisible(next, visible(auth))) return json(res, 404, { error: "no such webhook" });
      }
      const editor = editorOf(auth), by = editor && known && summarized(known, visible(auth)) ? { ...editor, summaryOnly: true as const } : editor;
      const webhook = webhooks.update(id, patch, by);
      return webhook ? json(res, 200, { webhook: automationForViewer(webhook, visible(auth)) }) : json(res, 404, { error: "no such webhook" });
    }
    if (!match[2] && method === "DELETE") {
      return webhooks.remove(id) ? json(res, 200, { ok: true }) : json(res, 404, { error: "no such webhook" });
    }
    return PASS;
  };
}
