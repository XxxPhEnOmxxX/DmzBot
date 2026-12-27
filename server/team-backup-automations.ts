// Webhooks and app events in a team backup. Security invariant: the file says what each does and whose it is, never
// what opens it (address, secret, connected account, service copy); a restore gives each back switched off, through the
// same checks as creating one, and takes from the file only the fields listed here.
import { z } from "zod";

import type { AppTrigger } from "../shared/app-triggers.ts";
import type { WebhookTrigger } from "../shared/webhooks.ts";
import type { AppTriggerManager } from "./app-triggers.ts";
import { savedAuthor, savedUnconfirmed, type Editor } from "./host/automation-authority.ts";
import type { WebhookManager } from "./webhooks.ts";

export interface WaysIn { webhooks: WebhookManager; apps: AppTriggerManager }
type Item = Record<string, unknown>;

const WEBHOOK_FIELDS = ["name", "prompt", "botId", "groupId", "runOn", "delivery", "eventTypes", "payloadFilter", "maxPendingRuns", "sameConversation", "createdBy", "unconfirmed"] as const;
const APP_FIELDS = ["name", "prompt", "botId", "app", "event", "accountLabel", "config", "filter", "runOn", "sameConversation", "createdBy", "unconfirmed"] as const;
const appItem = z.object({
  name: z.string(), prompt: z.string(), app: z.string(), event: z.string(), accountLabel: z.string().optional(), runOn: z.enum(["computer", "cloud"]).optional(),
  config: z.record(z.string(), z.unknown()).optional(), filter: z.object({ from: z.string().optional(), subject: z.string().optional(), text: z.string().optional() }).strict().optional(),
  sameConversation: z.boolean().optional(),
});

const only = (item: object, fields: readonly string[]): Item =>
  Object.fromEntries(Object.entries(item).filter(([key, value]) => fields.includes(key) && value !== undefined && value !== null));

/** Of one whose bot or room is not in the file, only how many: whoever exports may not see their names. */
export function exportAutomations(webhooks: readonly WebhookTrigger[], apps: readonly AppTrigger[], bots: ReadonlySet<string>, rooms: ReadonlySet<string>): { webhooks?: Item[]; appEvents?: Item[]; elsewhere?: number } {
  const carried = webhooks.filter((one) => bots.has(one.botId) && (!one.groupId || rooms.has(one.groupId)));
  const events = apps.filter((one) => bots.has(one.botId));
  const elsewhere = webhooks.length - carried.length + apps.length - events.length;
  return {
    ...(carried.length ? { webhooks: carried.map((one) => only(one, WEBHOOK_FIELDS)) } : {}),
    ...(events.length ? { appEvents: events.map((one) => only(one, APP_FIELDS)) } : {}),
    ...(elsewhere ? { elsewhere } : {}),
  };
}

/** `bots` and `rooms` map the file's keys to the records just restored; `author` is whoever restores. */
export async function restoreAutomations(ways: WaysIn, file: { webhooks?: Item[]; appEvents?: Item[] }, bots: ReadonlyMap<string, string>, rooms: ReadonlyMap<string, string>, author: Editor | undefined) {
  let restored = 0, refused = 0;
  const waiting = { webhook: [] as WebhookTrigger[], app: [] as AppTrigger[] };
  const each = async <T extends WebhookTrigger | AppTrigger>(kind: "webhook" | "app", items: Item[], make: (item: Item, botId: string, by: Editor | undefined) => T | Promise<T>) => {
    for (const { createdBy, botId, unconfirmed, ...item } of items) {
      try {
        const bot = bots.get(String(botId));
        if (!bot) throw new Error("unknown bot");
        // Security: the file can name anyone. Another person's waits for them; a name that is nobody's is the restorer's.
        const theirs = author && typeof createdBy === "string" && createdBy !== author.person ? savedAuthor(createdBy) : undefined;
        const by: Editor | undefined = theirs ? { person: theirs, restored: true } : author;
        const made = await make(item, bot, by && savedUnconfirmed(unconfirmed) ? { ...by, unconfirmed: true } : by);
        restored++;
        if (theirs) (waiting[kind] as T[]).push(made);
      } catch {
        refused++;
      }
    }
  };
  await each("webhook", file.webhooks ?? [], (item, botId, by) => {
    const { groupId, ...rest } = only(item, WEBHOOK_FIELDS);
    const room = groupId === undefined ? undefined : rooms.get(String(groupId));
    if (groupId !== undefined && !room) throw new Error("unknown room");
    return ways.webhooks.create({ ...rest, botId, ...(room ? { groupId: room } : {}), enabled: false } as Parameters<WebhookManager["create"]>[0], by).webhook;
  });
  await each("app", file.appEvents ?? [], (item, botId, by) => ways.apps.restoreFromFile({ ...appItem.parse(item), botId }, by));
  const held = (["webhook", "app"] as const).flatMap((kind) => (waiting[kind].length ? [{ kind, items: waiting[kind] }] : []));
  return { restored, refused, held };
}
