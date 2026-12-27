import { describe, expect, it } from "vitest";

import { appEventService, createAppTriggerHost } from "./app-trigger-host.ts";

const bot = { id: "bot-a", name: "Scout", color: "blue" };

function host(mode: "self-hosted" | "unavailable") {
  return createAppTriggerHost({
    store: { bot: () => bot }, connectionMode: () => mode,
  } as unknown as Parameters<typeof createAppTriggerHost>[0]);
}

async function create(mode: "self-hosted" | "unavailable") {
  let sent: { status: number; body: { error?: string } } | undefined;
  await host(mode).submit({} as never, ((_res: unknown, status: number, body: { error?: string }) => { sent = { status, body }; }) as never, {
    from: bot, threadId: "thread-a", operation: { action: "create", trigger: { app: "gmail", event: "GMAIL_NEW_GMAIL_MESSAGE", name: "A", instructions: "B" } },
  } as never);
  return sent!;
}

describe("app events with no event service", () => {
  it.each(["self-hosted", "unavailable"] as const)("says they are unavailable (%s)", (mode) => {
    expect(appEventService(mode).available).toBe(false);
  });

  // Before the access check: asking the person to allow the app would send them to fix something that changes nothing.
  it.each(["self-hosted", "unavailable"] as const)("refuses a bot's new app-event automation and says what to use (%s)", async (mode) => {
    const sent = await create(mode);
    expect(sent.status).toBe(409);
    expect(sent.body.error).toMatch(/cannot watch apps.*schedule.*webhook.*channel/i);
  });
});
