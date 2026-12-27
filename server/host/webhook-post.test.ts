import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { WebhookTrigger } from "../webhooks.ts";

let home: string | undefined;

async function host() {
  home = mkdtempSync(join(tmpdir(), "dmz-webhook-post-"));
  vi.resetModules();
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  const { Store } = await import("../store.ts");
  const { createWebhookChatPost } = await import("./webhook-post.ts");
  const store = new Store(() => ({ instanceId: "claude", model: "m" }));
  const bot = store.createBot({ name: "Herald" });
  return { store, bot, ...createWebhookChatPost(store) };
}

afterEach(async () => {
  if (!home) return;
  const { closeMessageDb } = await import("../message-db.ts");
  closeMessageDb();
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
  home = undefined;
});

const trigger = (botId: string, groupId?: string) => ({ botId, ...(groupId ? { groupId } : {}) }) as WebhookTrigger;

describe("webhook chat post", () => {
  it("keeps the delivery's identity on the message and finds it in any of the bot's conversations", async () => {
    const h = await host();
    const updates = h.store.createTask(h.bot.id, "Updates", false)!;

    h.post!(h.bot.id, updates.threadId, "Order 7 paid", "post-id-of-event-7");

    expect(h.store.messagesFor(updates.threadId).at(-1)).toMatchObject({ role: "bot", text: "Order 7 paid", webhookPost: true, sendId: "post-id-of-event-7" });
    expect(h.findPost!(trigger(h.bot.id), "post-id-of-event-7")).toEqual({ threadId: updates.threadId });
    expect(h.findPost!(trigger(h.bot.id), "post-id-of-event-8")).toBeNull();
    expect(h.findPost!(trigger("another-bot"), "post-id-of-event-7")).toBeNull();
  });

  it("finds a room post among the room's conversations, and ignores a person's line with the same id", async () => {
    const h = await host();
    const room = h.store.createGroup("Ops", [h.bot.id]);
    const first = room.threadId;
    h.store.appendMessage(first, { role: "user", kind: "text", text: "mine", sendId: "post-id-of-event-9" });
    expect(h.findPost!(trigger(h.bot.id, room.id), "post-id-of-event-9")).toBeNull();

    h.store.appendMessage(first, { role: "bot", kind: "text", text: "Deploy done", webhookPost: true, sendId: "post-id-of-event-8" });
    h.store.createGroupTask(room.id, "Next");

    expect(h.findPost!(trigger(h.bot.id, room.id), "post-id-of-event-8")).toEqual({ threadId: first });
  });
});
