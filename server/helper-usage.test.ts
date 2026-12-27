// The decision and extraction models' calls as the usage ledger takes them. Fake fetch: no model is called.
import { describe, expect, it, vi } from "vitest";

import type { AppConfig } from "./config.ts";
import { createDecider } from "./decider/index.ts";
import { createExtractor } from "./extractor/index.ts";
import { createHelperUsage } from "./helper-usage.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const JEV: AppConfig = { decider: { enabled: true, key: "tsk_unit_helper_usage_0123456789" } };
const OPENROUTER: AppConfig = { decider: { enabled: true, openrouterKey: "sk-or-v1-unit-helper-usage-0123456789" } };

function ledger() {
  const book = vi.fn();
  const onUsage = createHelperUsage({
    botName: (botId) => (botId === "bot-1" ? "Ada" : undefined),
    person: (threadId) => (threadId === "thread-1" ? "ada@example.com" : undefined),
    book,
  });
  return { book, onUsage };
}

const yes = () => json({ model: "jev-1.13.0", answers: { answer: { type: "noul", noul: 0.9 } }, usage: { input_tokens: 612 } });

describe("helper model calls in the usage ledger", () => {
  it("books a decision as the helper's, on the bot and conversation it was made for", async () => {
    const { book, onUsage } = ledger();
    const decider = createDecider({ config: () => JEV, fetch: vi.fn<typeof fetch>(async () => yes()), onUsage });
    await decider.yesNo("botDecide", "state", "Is it?", { owner: { botId: "bot-1", threadId: "thread-1" } });
    expect(book).toHaveBeenCalledExactlyOnceWith({
      botId: "bot-1", botName: "Ada", threadId: "thread-1", instanceId: "helper:jev", driverKind: "jev", model: "jev-1.13.0",
      input: 612, output: 0, costUsd: null, trigger: { kind: "helper", botId: "bot-1", job: "botDecide", email: "ada@example.com" },
    }, true);
  });

  it("books a call of no bot or conversation under the helper model's own name", async () => {
    const { book, onUsage } = ledger();
    const decider = createDecider({ config: () => JEV, fetch: vi.fn<typeof fetch>(async () => yes()), onUsage });
    await decider.testKey();
    await decider.testKey();
    expect(book.mock.calls[0]![0]).toMatchObject({ botId: "", botName: "Helper model", trigger: { kind: "helper", job: "keyCheck" } });
    expect(book.mock.calls[0]![0].threadId).toMatch(/^helper-keyCheck-/);
    expect(book.mock.calls[1]![0].threadId).not.toBe(book.mock.calls[0]![0].threadId);
  });

  it("books no row for a call the vendor refused", async () => {
    const { book, onUsage } = ledger();
    const decider = createDecider({ config: () => JEV, fetch: vi.fn<typeof fetch>(async () => json({}, 401)), onUsage });
    await decider.testKey();
    expect(book).not.toHaveBeenCalled();
  });

  it("a booking that throws never fails the decision", async () => {
    const decider = createDecider({ config: () => JEV, fetch: vi.fn<typeof fetch>(async () => yes()), onUsage: () => { throw new Error("disk"); } });
    await expect(decider.testKey()).resolves.toMatchObject({ ok: true });
  });

  it("books an extraction with the tokens the vendor reports", async () => {
    const { book, onUsage } = ledger();
    const fetchImpl = vi.fn<typeof fetch>(async () => json({
      model: "vendor/reader", choices: [{ message: { content: JSON.stringify({ values: { total: 12 } }) } }],
      usage: { prompt_tokens: 300, completion_tokens: 20 },
    }));
    const extractor = createExtractor({ config: () => OPENROUTER, fetch: fetchImpl, onUsage });
    await extractor.extract("botExtract", { total: { type: "number" } }, { text: "total 12" }, { owner: { botId: "bot-1", threadId: "thread-1" } });
    expect(book).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      botId: "bot-1", instanceId: "helper:openrouter", model: "vendor/reader", input: 300, output: 20,
      trigger: { kind: "helper", botId: "bot-1", job: "botExtract", email: "ada@example.com" },
    }), true);
  });

  it("a call with no token count is booked as unmeasured", async () => {
    const { book, onUsage } = ledger();
    const fetchImpl = vi.fn<typeof fetch>(async () => json({ choices: [{ message: { content: JSON.stringify({ values: { total: 1 } }) } }] }));
    await createExtractor({ config: () => OPENROUTER, fetch: fetchImpl, onUsage }).extract("botExtract", { total: { type: "number" } }, { text: "1" });
    expect(book).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ input: 0, output: 0 }), false);
  });
});
