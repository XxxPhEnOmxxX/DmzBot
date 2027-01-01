import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import * as lanes from "./routine-lanes.ts";
import { RoutineManager, type RoutineManagerOptions, type RoutineRun } from "./routines.ts";

const START = Date.parse("2026-12-22T12:00:00Z");
const dirs: string[] = [];
const managers: RoutineManager[] = [];

function harness() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-routine-events-"));
  dirs.push(dir);
  const started: Array<{ threadId: string; prompt: string }> = [];
  const texts = new Map<string, string>();
  const built: string[] = [];
  let threads = 0;
  let now = START;
  const options: RoutineManagerOptions = {
    file: join(dir, "routines.json"),
    now: () => now,
    botState: () => "ready",
    createTask: () => ({ threadId: `thread-${++threads}` }),
    joinConversation: (one) => (one.batchRef === undefined ? null : `thread-${++threads}`),
    startTurn: async (_botId, threadId, prompt) => { started.push({ threadId, prompt }); },
    batchPrompt: (run) => { built.push(run.batchRef!); return texts.get(run.batchRef!) ?? null; },
  };
  const open = () => { const manager = new RoutineManager(options); managers.push(manager); return manager; };
  return {
    options, started, texts, built, manager: open(), reopen: open,
    disk: () => readFileSync(options.file!, "utf8"),
    advance: (ms: number) => { now += ms; },
  };
}

type Harness = ReturnType<typeof harness>;
let deliveries = 0;
const base = { webhookId: "channel", webhookName: "Tickets", botId: "bot-1", runOn: "computer" as const, receivedAt: START };
const plain = (h: Harness, prompt = "Handle it") => h.manager.enqueueWebhook({ ...base, prompt, deliveryId: `plain-${++deliveries}` });
const subject = (h: Harness, subjectRef: string, webhookId = base.webhookId) => h.manager.enqueueWebhook({ ...base, webhookId, prompt: "Handle it", subjectRef, deliveryId: `subject-${++deliveries}` });
function batch(h: Harness, subjectRef: string, batchRef: string, text = `text of ${batchRef}`) {
  h.texts.set(batchRef, text);
  return h.manager.enqueueWebhook({ ...base, subjectRef, batchRef, deliveryId: batchRef });
}
const run = (manager: RoutineManager, id: string): RoutineRun => manager.runById(id)!;
const done = (h: Harness, threadId: string) => h.manager.handleRuntimeEvent({
  eventId: `done-${threadId}`, provider: "fake", threadId, createdAt: new Date(START).toISOString(), type: "turn.completed", ok: true,
});

const crash = (h: Harness, threadId: string) => h.manager.handleRuntimeEvent({
  eventId: `crash-${threadId}`, provider: "fake", threadId, createdAt: new Date(START).toISOString(), type: "turn.completed", ok: false,
});

afterEach(() => {
  for (const manager of managers.splice(0)) manager.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("what a run of an entry channel keeps of its turn", () => {
  const at = { provider: "fake" as const, createdAt: new Date(START).toISOString() };
  const hear = (h: Harness, threadId: string, event: object) => h.manager.handleRuntimeEvent({ eventId: `${threadId}-${JSON.stringify(event).length}`, threadId, ...at, ...event } as never);
  const says = (h: Harness, threadId: string) => hear(h, threadId, { type: "item.completed", itemType: "assistant_text", text: "The order is pineapple." });

  it("is that it answered, and never the answer, which any other event still keeps", async () => {
    const h = harness(), channel = batch(h, "subject-a", "batch-a"), webhook = plain(h);
    await h.manager.tick();
    for (const { id } of [channel, webhook]) { const { threadId } = run(h.manager, id); says(h, threadId!); done(h, threadId!); }
    expect(run(h.manager, channel.id)).toMatchObject({ status: "completed" });
    expect(run(h.manager, channel.id).output).toBeUndefined();
    expect(run(h.manager, webhook.id).output).toContain("pineapple");
    h.manager.close();
    expect(h.disk().match(/pineapple/g)).toHaveLength(1);
  });

  it("says it is partly done when a step was refused after it answered", async () => {
    const h = harness(), channel = batch(h, "subject-a", "batch-a");
    await h.manager.tick();
    const threadId = run(h.manager, channel.id).threadId!;
    says(h, threadId);
    hear(h, threadId, { type: "runtime.error", message: "A step was refused", partial: true, refusedAfterReply: true });
    hear(h, threadId, { type: "turn.completed", ok: false, stopReason: "tool_error" });
    expect(run(h.manager, channel.id)).toMatchObject({ status: "completed", partial: true });
  });

  it("names the tool it waits to use, and nothing the bot asked with it", async () => {
    const h = harness(), channel = batch(h, "subject-a", "batch-a");
    await h.manager.tick();
    const threadId = run(h.manager, channel.id).threadId!;
    hear(h, threadId, { type: "request.opened", requestId: "r1", requestType: "permission", tool: "Bash", summary: "grep pineapple" });
    expect(run(h.manager, channel.id)).toMatchObject({ status: "waiting", asked: { tool: "Bash" } });
    hear(h, threadId, { type: "request.opened", requestId: "r2", requestType: "question", tool: "ask", summary: "Is it pineapple?", questions: [{}] });
    h.manager.close();
    expect(h.disk()).not.toContain("pineapple");
  });
});

describe("what a run of an entry channel does not open", () => {
  it("has no chat of results, which any other event still has", () => {
    const h = harness(), opened: string[] = [];
    h.options.eventResultsThread = ({ webhookId }) => { opened.push(webhookId); return "results"; };
    const channel = batch(h, "subject-a", "batch-a"), webhook = plain(h);
    expect(opened).toHaveLength(1);
    expect(run(h.manager, channel.id).resultsThreadId).toBeUndefined();
    expect(run(h.manager, webhook.id).resultsThreadId).toBe("results");
  });

  it("fails, instead of a chat of the bot, when its subject's conversation cannot be opened", async () => {
    const h = harness();
    let conversation: string | null = null, made = 0;
    h.options.joinConversation = (one) => (one.batchRef === undefined ? null : conversation);
    h.options.createTask = () => ({ threadId: `chat-${++made}` });
    const lost = batch(h, "subject-a", "batch-a");
    await h.manager.tick();
    expect(run(h.manager, lost.id)).toMatchObject({ status: "failed" });
    expect([made, h.started]).toEqual([0, []]);
    conversation = "subject-1";
    batch(h, "subject-b", "batch-b");
    plain(h);
    await h.manager.tick();
    expect(h.started.map(({ threadId }) => threadId).toSorted()).toEqual(["chat-1", "subject-1"]);
  });
});

describe("event runs by subject", () => {
  it("runs one subject a turn at a time, and the next run after that turn ends", async () => {
    const h = harness();
    const first = subject(h, "subject-a"), second = subject(h, "subject-a");
    await h.manager.tick();
    expect([first, second].map(({ id }) => run(h.manager, id).status)).toEqual(["running", "queued"]);
    done(h, "thread-1");
    await h.manager.tick();
    expect(run(h.manager, second.id).status).toBe("running");
  });

  it("holds a subject whose turn waits on a person", async () => {
    const h = harness();
    const first = subject(h, "subject-a");
    await h.manager.tick();
    h.manager.handleRuntimeEvent({
      eventId: "ask", provider: "fake", threadId: "thread-1", createdAt: new Date(START).toISOString(),
      type: "request.opened", requestId: "ask-1", requestType: "permission", tool: "shell", summary: "ls",
    });
    const second = subject(h, "subject-a");
    await h.manager.tick();
    expect([first, second].map(({ id }) => run(h.manager, id).status)).toEqual(["waiting", "queued"]);
  });

  it("holds a subject for another bot until the state of the session before it is written, and not for the same bot", async () => {
    const h = harness();
    let writing = true;
    h.options.stateWriting = (threadId) => writing && threadId === "thread-1";
    h.manager = h.reopen();
    subject(h, "subject-a");
    await h.manager.tick();
    done(h, "thread-1");
    const next = h.manager.enqueueWebhook({ ...base, botId: "bot-2", prompt: "Handle it", subjectRef: "subject-a", deliveryId: "to-another-bot" });
    await h.manager.tick();
    expect(run(h.manager, next.id).status).toBe("queued");
    writing = false;
    await h.manager.tick();
    expect(run(h.manager, next.id).status).toBe("running");
    done(h, run(h.manager, next.id).threadId!);
    h.options.stateWriting = () => true;
    const same = h.manager.enqueueWebhook({ ...base, botId: "bot-2", prompt: "Handle it", subjectRef: "subject-b", deliveryId: "one" });
    await h.manager.tick();
    done(h, run(h.manager, same.id).threadId!);
    const again = h.manager.enqueueWebhook({ ...base, botId: "bot-2", prompt: "Handle it", subjectRef: "subject-b", deliveryId: "two" });
    await h.manager.tick();
    expect(run(h.manager, again.id).status).toBe("running");
  });

  it("holds a subject while the conversation of its finished run still has a turn", async () => {
    const h = harness();
    let live = true;
    h.options.turnLive = () => live;
    h.manager = h.reopen();
    subject(h, "subject-a");
    await h.manager.tick();
    done(h, "thread-1");
    const second = subject(h, "subject-a");
    await h.manager.tick();
    expect(run(h.manager, second.id).status).toBe("queued");
    live = false;
    await h.manager.tick();
    expect(run(h.manager, second.id).status).toBe("running");
  });

  it("runs different subjects side by side, whichever waits behind its own", async () => {
    const h = harness();
    subject(h, "subject-a");
    const behind = subject(h, "subject-a"), other = subject(h, "subject-b");
    await h.manager.tick();
    expect([behind, other].map(({ id }) => run(h.manager, id).status)).toEqual(["queued", "running"]);
  });

  it("does not hold the same subject name of another trigger", async () => {
    const h = harness();
    subject(h, "subject-a");
    const other = subject(h, "subject-a", "another-channel");
    await h.manager.tick();
    expect(run(h.manager, other.id).status).toBe("running");
  });

  it("waits behind an earlier run of its subject that waits to start again, and starts after it", async () => {
    const h = harness();
    const first = subject(h, "subject-a"), second = subject(h, "subject-a"), other = subject(h, "subject-b");
    await h.manager.tick();
    crash(h, "thread-1");
    await h.manager.tick();
    expect(run(h.manager, first.id)).toMatchObject({ status: "queued", retryAt: expect.any(Number) });
    expect([second, other].map(({ id }) => run(h.manager, id).status)).toEqual(["queued", "running"]);
    h.advance(run(h.manager, first.id).retryAt! - START);
    await h.manager.tick();
    expect([first, second].map(({ id }) => run(h.manager, id).status)).toEqual(["running", "queued"]);
    done(h, run(h.manager, first.id).threadId!);
    await h.manager.tick();
    expect(run(h.manager, second.id).status).toBe("running");
  });

  it("goes on when the earlier run of its subject is cancelled while it waits to start again", async () => {
    const h = harness();
    const first = subject(h, "subject-a"), second = subject(h, "subject-a");
    await h.manager.tick();
    crash(h, "thread-1");
    await h.manager.cancelRun(first.id);
    await h.manager.tick();
    expect(run(h.manager, second.id).status).toBe("running");
  });

  it("waits for a slow stop of its own subject only", () => {
    const row = (id: string, subjectRef?: string) => ({ id, routineId: "channel", botId: "bot-1", status: "cancelled", threadId: `thread-${id}`, subjectRef }) as RoutineRun;
    const stopped = row("1", "subject-a"), holds = (one: RoutineRun) => lanes.heldBehind(one, [stopped, one], undefined, false, { live: () => false, stopping: (other) => other.id === "1" });
    expect(holds(row("2", "subject-a"))).toBe(true);
    expect(holds(row("3", "subject-b"))).toBe(false);
    expect(holds(row("4"))).toBe(true);
  });

  it.each([{ subjectRef: "" }, { subjectRef: "a b" }, { subjectRef: "x".repeat(65) }, { batchRef: "a@b" }])("refuses a reference that is no short opaque id: %o", (refs) => {
    const h = harness();
    expect(() => h.manager.enqueueWebhook({ ...base, prompt: "Handle it", deliveryId: "odd", ...refs } as never)).toThrow("not a valid run reference");
    expect(h.manager.listRuns()).toEqual([]);
  });

  it("drops references out of shape when it reads routines.json", () => {
    const h = harness();
    const { id } = subject(h, "subject-a");
    h.manager.close();
    const disk = JSON.parse(h.disk());
    Object.assign(disk.runs[0], { subjectRef: "x".repeat(65), batchRef: 7 });
    writeFileSync(h.options.file!, JSON.stringify(disk));
    const loaded = run(h.reopen(), id);
    expect(loaded).not.toHaveProperty("subjectRef");
    expect(loaded).not.toHaveProperty("batchRef");
  });

  it("keeps the subject over a restart, and one turn at a time with it", async () => {
    const h = harness();
    subject(h, "subject-a");
    const second = subject(h, "subject-a");
    h.manager.close();
    h.manager = h.reopen();
    await h.manager.tick();
    expect(run(h.manager, second.id)).toMatchObject({ status: "queued", subjectRef: "subject-a" });
  });
});

describe("the text of a batch", () => {
  it("is built only when its run starts, with what the batch holds then", async () => {
    const h = harness();
    batch(h, "subject-a", "batch-1", "one event");
    batch(h, "subject-a", "batch-2", "one event");
    await h.manager.tick();
    expect(h.built).toEqual(["batch-1"]);
    h.texts.set("batch-2", "two events");
    done(h, "thread-1");
    await h.manager.tick();
    expect(h.started.at(-1)!.prompt).toContain("two events");
  });

  it("never reaches routines.json, queued, running or completed", async () => {
    const h = harness();
    const queued = batch(h, "subject-a", "batch-1", "SYNTHETIC-CUSTOMER-TEXT");
    expect(h.disk()).toContain("batch-1");
    expect(h.disk()).not.toContain("SYNTHETIC-CUSTOMER-TEXT");
    await h.manager.tick();
    expect(h.started[0]!.prompt).toContain("SYNTHETIC-CUSTOMER-TEXT");
    expect(run(h.manager, queued.id).prompt).toBeUndefined();
    done(h, "thread-1");
    await h.manager.tick();
    expect(run(h.manager, queued.id).status).toBe("completed");
    expect(h.disk()).not.toContain("SYNTHETIC-CUSTOMER-TEXT");
  });

  it("fails the run with a reason when its batch is gone, and starts no turn", async () => {
    const h = harness();
    const gone = batch(h, "subject-a", "batch-1");
    h.texts.clear();
    await h.manager.tick();
    expect(h.started).toEqual([]);
    expect(run(h.manager, gone.id)).toMatchObject({ status: "failed", error: "The events for this run are no longer available" });
  });
});

describe("event runs without a subject or a batch", () => {
  it("start side by side with their own prompt and write no new field", async () => {
    const h = harness();
    const first = plain(h, "First"), second = plain(h, "Second");
    expect(h.disk()).not.toMatch(/subjectRef|batchRef/);
    await h.manager.tick();
    expect([first, second].map(({ id }) => run(h.manager, id).status)).toEqual(["running", "running"]);
    expect(h.started.map(({ prompt }) => prompt)).toEqual([expect.stringContaining("First"), expect.stringContaining("Second")]);
    expect(h.built).toEqual([]);
  });

  it("that keep one conversation still pass an earlier run that waits to start again", async () => {
    const h = harness();
    const chat = (deliveryId: string) => h.manager.enqueueWebhook({ ...base, prompt: "Handle it", sameConversation: true, deliveryId });
    const first = chat("chat-1"), second = chat("chat-2");
    await h.manager.tick();
    expect([first, second].map(({ id }) => run(h.manager, id).status)).toEqual(["running", "queued"]);
    crash(h, "thread-1");
    await h.manager.tick();
    expect(run(h.manager, first.id)).toMatchObject({ status: "queued", retryAt: expect.any(Number) });
    expect(run(h.manager, second.id).status).toBe("running");
  });

  it("are not held by a subject of the same trigger", async () => {
    const h = harness();
    subject(h, "subject-a");
    const free = plain(h);
    await h.manager.tick();
    expect(run(h.manager, free.id).status).toBe("running");
  });
});

describe("the phone an outside event brought, kept for its run", () => {
  const PHONE = "+55 11 98888-7777", OTHER = "+55 11 97777-6666";
  const kept = (value: unknown) => [{ type: null, at: null, outside: true, fields: [{ name: "data.customer.phone", value }] }];
  const event = (h: Harness, data: unknown, webhookId = "hook") => h.manager.enqueueWebhook({ ...base, webhookId, prompt: "Handle it", deliveryId: `phone-${++deliveries}`, data });
  const body = (phone: unknown) => ({ data: { customer: { phone, name: "Ana" } } });
  function sourced(field: string | null = "data.customer.phone") {
    const h = harness();
    h.options.sourceField = (id) => (id === "hook" ? field ?? undefined : undefined);
    return { ...h, manager: h.reopen() };
  }

  it("is only the value at the declared path, and only while the run is open", async () => {
    const h = sourced(), { id } = event(h, body(PHONE)), other = event(h, body(OTHER));
    await h.manager.tick();
    expect(h.manager.sourceEvents(id)).toEqual(kept(PHONE));
    expect(h.manager.sourceEvents(other.id)).toEqual(kept(OTHER));
    expect(JSON.stringify(h.manager.listRuns())).not.toContain("outside");
    done(h, run(h.manager, id).threadId!);
    expect(h.manager.sourceEvents(id)).toBeNull();
    h.manager.close();
    expect(h.disk()).not.toContain("98888-7777");
  });

  it.each([
    ["no path declared", null, body(PHONE)],
    ["another path", "data.customer.mobile", body(PHONE)],
    ["a list on the way", "data.customer.0.phone", { data: { customer: [{ phone: PHONE }] } }],
    ["more than five levels", "a.b.c.d.e.f", { a: { b: { c: { d: { e: { f: PHONE } } } } } }],
    ["an object there", "data.customer", body(PHONE)],
    ["a text too long to be a phone", "data.customer.phone", body(`call me at ${PHONE} when you can, thanks a lot`)],
    ["a payload that is text", "data.customer.phone", PHONE],
  ])("is nothing with %s", async (_name, field, data) => {
    const h = sourced(field), { id } = event(h, data);
    await h.manager.tick();
    expect(h.manager.sourceEvents(id)).toEqual([]);
  });

  it("is kept over a restart while the run waits its turn", async () => {
    const h = sourced(), { id } = event(h, body(PHONE));
    h.manager.close();
    const again = h.reopen();
    await again.tick();
    expect(again.sourceEvents(id)).toEqual(kept(PHONE));
  });

  it("adds up for events that joined one run", async () => {
    const h = sourced(), { id } = event(h, body(PHONE));
    expect(h.manager.mergeIntoQueuedRun("hook", "joined", false, (prompt) => `${prompt}!`, undefined, body(OTHER))).toEqual({ id });
    await h.manager.tick();
    expect(h.manager.sourceEvents(id)).toEqual([...kept(PHONE), ...kept(OTHER)]);
  });
});

describe("what a run that carries events keeps of its turn", () => {
  // Privacy: the term and deleting a group reach a trigger's conversations, not this record (2026-12-27-99).
  it("is none of what the turn said, asked or wanted to do: that stays in the conversation alone", async () => {
    const h = harness(), ids = ["mt_said", "mt_asks", "mt_wants"].map((ref) => batch(h, ref, ref).id);
    await h.manager.tick();
    const [said, asks, wants] = ids.map((id) => run(h.manager, id).threadId!);
    const hear = (threadId: string, event: object) => h.manager.handleRuntimeEvent({ eventId: `e-${threadId}`, provider: "fake", threadId, createdAt: new Date(START).toISOString(), ...event } as never);
    hear(said!, { type: "item.completed", itemId: "i", itemType: "assistant_text", text: "GROUP-WORDS" });
    done(h, said!);
    hear(asks!, { type: "request.opened", requestId: "q", requestType: "user-input", summary: "GROUP-WORDS?", questions: [{ question: "GROUP-WORDS?" }] });
    hear(wants!, { type: "request.opened", requestId: "p", requestType: "permission", tool: "shell", summary: "echo GROUP-WORDS" });
    expect(ids.map((id) => run(h.manager, id).status)).toEqual(["completed", "waiting", "waiting"]);
    expect(h.disk()).not.toContain("GROUP-WORDS");
  });
});

describe("the failure words of a trigger's run, when its conversation goes", () => {
  it("leave the record, and nobody else's do", async () => {
    const h = harness(), ids = [["mt_gone", "a"], ["mt_stays", "b"], ["channel-batch", "c"]].map(([ref, subjectRef]) => batch(h, subjectRef!, ref!).id);
    await h.manager.tick();
    const [gone, stays, channel] = ids.map((id) => run(h.manager, id).threadId!);
    for (const [thread, words] of [[gone!, "GONE-WORDS"], [stays!, "STAYS-WORDS"], [channel!, "CHANNEL-WORDS"]] as const) h.manager.failThread(thread, words, { cause: "refused" });
    h.manager.forgetTriggerFailures([gone!, channel!]);
    expect(run(h.manager, ids[0]!)).toMatchObject({ status: "failed" });
    expect(run(h.manager, ids[0]!).error).toBeUndefined();
    h.manager.close();
    expect(h.disk()).not.toContain("GONE-WORDS");
    for (const words of ["STAYS-WORDS", "CHANNEL-WORDS"]) expect(h.disk()).toContain(words);
  });

  it("leave it too while it waits to try again", async () => {
    const h = harness(), id = batch(h, "a", "mt_again").id;
    await h.manager.tick();
    const thread = run(h.manager, id).threadId!;
    crash(h, thread);
    h.manager.forgetTriggerFailures([thread]);
    for (const field of ["error", "errorParams", "attention", "attentionParams"] as const) expect(run(h.manager, id)[field], field).toBeUndefined();
  });
});
