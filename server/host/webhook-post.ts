// The chat half of webhook delivery, and the lookup that keeps a retry after a crash from posting twice: the message
// carries the delivery's identity as its sendId, so it is its own receipt until the webhook file has one.
import { prepared } from "../message-db.ts";
import { EVENT_RETRY_WINDOW_MS } from "../routine-event-receipts.ts";
import type { Store } from "../store.ts";
import type { WebhookManagerOptions } from "../webhooks.ts";

export function createWebhookChatPost(store: Store): Pick<WebhookManagerOptions, "post" | "findPost"> {
  return {
    // delivery:"post" lands in a dedicated "Updates" task, never bot.threadId, the bot's live selection.
    post: (botId, threadId, text, postId) => {
      if (!store.bot(botId)) return;
      store.appendMessage(threadId, { role: "bot", kind: "text", text, webhookPost: true, sendId: postId });
      store.patchTask(botId, threadId, { unread: true });
    },
    findPost: (trigger, postId) => {
      const threads = trigger.groupId
        ? [store.group(trigger.groupId)?.threadId, ...store.groupTasks(trigger.groupId).map((task) => task.threadId)]
        : [store.bot(trigger.botId)?.threadId, ...store.tasks(trigger.botId).map((task) => task.threadId)];
      const row = prepared("SELECT thread_id FROM messages WHERE thread_id IN (SELECT value FROM json_each(?)) AND at >= ? "
        + "AND role = 'bot' AND json_extract(json, '$.webhookPost') = 1 AND json_extract(json, '$.sendId') = ? LIMIT 1")
        .get(JSON.stringify(threads.filter(Boolean)), Date.now() - EVENT_RETRY_WINDOW_MS, postId) as { thread_id: string } | undefined;
      return row ? { threadId: row.thread_id } : null;
    },
  };
}
