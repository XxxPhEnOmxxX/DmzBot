// An outside event marks its conversation before the turn that answers it exists; the Automations screen still hears of
// that first read (2026-12-13-13), on a real server with the scripted fake engine.
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";

it("an outside event's run says it read outside content", async () => {
  const session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true });
  try {
    const api = async (method: string, path: string, body?: unknown): Promise<any> => (await session.api!(method, path, body)).body;
    const bot = (await runControlDmz(["new-bot", "--name", "Clive"], { env: session.auth!.env }) as any).bot;
    const { webhook, credential } = await api("POST", "/api/webhooks", { name: "Leads", prompt: "Draft a follow-up.", botId: bot.id });
    const sent = await fetch(credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "lead-1" }, body: JSON.stringify({ lead: "Ada Secretname" }) });
    expect(sent.status).toBe(202);
    const events = async () => (await api("GET", `/api/automations/${webhook.id}/activity`)).events as Array<{ type: string; source?: string }>;
    await expect.poll(events, { timeout: 60_000 }).toEqual([expect.objectContaining({ type: "outside-content-read", source: "event", needsAttention: false, count: 1 })]);
    expect(JSON.stringify(await events())).not.toContain("Secretname");
  } finally { await session.close(); }
}, 180_000);
