import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { factsOf, linkRecord, world } from "../agent-links/fixtures.ts";
import type { Message } from "../store.ts";
import { createLinkNotesHost, LINK_NOTES_FILE, type LinkNotesHostDeps } from "./link-notes.ts";

const dirs: string[] = [];
afterAll(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

const link = linkRecord({ can: ["notify"] });
const send = { link, from: { id: "ana-bot", name: "DmzBot" }, rootId: "g1", text: "Send me the report" };

function host(over: Partial<LinkNotesHostDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-link-notes-"));
  dirs.push(dir);
  const lines: Message[] = [], done = new Set<string>(), opened: unknown[] = [], refreshed: string[] = [];
  let clock = 1_000, next = 0;
  const deps: LinkNotesHostDeps = {
    dataDir: dir,
    store: {
      messagesFor: () => lines,
      patchMessage: (_thread, id, patch) => { Object.assign(lines.find((line) => line.id === id)!, patch); return undefined as never; },
      appendMessage: (_thread, message) => { const made = { ...message, id: `n${++next}`, at: clock } as Message; lines.push(made); return made; },
      botByThread: () => ({ id: "bruno-bot" }) as never,
    },
    inbox: {
      home: () => ({ threadId: "inbox" }),
      deliver: (_person, delivery) => {
        const made = { id: `m${++next}`, at: clock, role: "bot", kind: delivery.card ? "options" : "text", text: delivery.text, inbox: { kind: delivery.kind, from: delivery.from }, ...(delivery.card ? { card: delivery.card } : {}) } as Message;
        lines.push(made);
        return { id: made.id, threadId: "inbox", botId: "bruno-bot" } as never;
      },
      personOf: () => "p_bruno",
      done: (_person, id) => done.has(id),
      refresh: (threadId) => void refreshed.push(threadId),
    },
    facts: factsOf(world()),
    standing: () => true,
    hasRound: () => true,
    spend: () => true,
    linkOf: () => link,
    keyOfPerson: (id) => `p_${id}`,
    nameOfPerson: (id) => id[0]!.toUpperCase() + id.slice(1),
    language: () => "en",
    markOutside: () => {},
    tasks: { on: () => true, open: (person, bot, title, heard) => { opened.push([person, bot, title, heard]); return true; } },
    personOf: (auth) => (auth as unknown as { key: string }).key,
    now: () => clock,
    ...over,
  };
  const made = createLinkNotesHost(deps);
  const kept = () => readFileSync(join(dir, LINK_NOTES_FILE), "utf8");
  const answer = (behavior: string, message?: string, key = "p_bruno") =>
    made.answer({ threadId: "inbox", requestId: lines[0]!.card!.requestId!, behavior, message, auth: { key } as never });
  return { notes: made, lines, done, opened, refreshed, deps, dir, kept, answer, at: (value: number) => { clock = value; } };
}

describe("the hour of a note", () => {
  it("reminds once at the hour, without the text, and keeps neither text nor name on disk", () => {
    const at = host();
    at.notes.deliverNote({ ...send, at: 5_000 });
    expect(at.kept()).not.toContain("report");
    expect(at.kept()).not.toContain("Ana");
    at.notes.due();
    expect(at.lines).toHaveLength(1);
    at.at(5_000);
    at.notes.due();
    at.notes.due();
    expect(at.lines.map((line) => line.text)).toEqual([expect.stringContaining("Send me the report"), expect.stringMatching(/^Reminder: the note from Ana is due /)]);
  });

  it("is still reminded after a restart", () => {
    const at = host();
    at.notes.deliverNote({ ...send, at: 5_000 });
    at.at(6_000);
    createLinkNotesHost(at.deps).due();
    expect(at.lines).toHaveLength(2);
  });

  it.each([
    ["wrote in that conversation", (at: ReturnType<typeof host>) => void at.lines.push({ id: "u", at: 2_000, role: "user", kind: "text", text: "ok", sender: { id: "p_bruno", name: "Bruno" } } as Message)],
    ["answered the card", (at: ReturnType<typeof host>) => void at.answer("answer", "Not now")],
    ["marked the line done", (at: ReturnType<typeof host>) => void at.done.add(at.lines[0]!.id)],
  ])("is not reminded when the owner %s", async (_what, responds) => {
    const at = host();
    at.notes.deliverNote({ ...send, at: 5_000 });
    await responds(at);
    at.at(5_000);
    at.notes.due();
    expect(at.lines.filter((line) => line.text?.startsWith("Reminder"))).toEqual([]);
  });

  it.each([
    ["ended", { linkOf: () => ({ ...link, state: "ended" as const }) }],
    ["gone", { linkOf: () => null }],
    ["paused", { standing: () => false }],
  ] satisfies Array<[string, Partial<LinkNotesHostDeps>]>)("is not reminded once the link is %s", (_how, over) => {
    const at = host();
    at.notes.deliverNote({ ...send, at: 5_000 });
    at.at(5_000);
    createLinkNotesHost({ ...at.deps, ...over, ...("linkOf" in over ? { standing: (one) => one.state !== "ended" } : {}) }).due();
    expect(at.lines).toHaveLength(1);
    expect(at.kept()).not.toContain("inbox");
  });

  it("goes with the conversation, and nothing is deleted when that cannot be written", () => {
    const at = host();
    at.notes.deliverNote({ ...send, at: 5_000 });
    at.notes.forgetThreads(["other"]);
    expect(at.kept()).toContain("inbox");
    at.notes.forgetThreads(["inbox"]);
    expect(at.kept()).not.toContain("inbox");
    const broken = host();
    broken.notes.deliverNote({ ...send, at: 5_000 });
    rmSync(broken.dir, { recursive: true, force: true });
    expect(() => broken.notes.forgetThreads(["inbox"])).toThrow();
  });
});

describe("the card that offers a task", () => {
  it("opens the demand only with the owner's yes, once", async () => {
    const at = host();
    at.notes.deliverNote(send);
    expect(at.opened).toEqual([]);
    expect((await at.answer("answer", "Open as a task"))?.status).toBe(200);
    expect(at.opened).toEqual([["p_bruno", "bruno-bot", "Send me the report", "inbox"]]);
    expect(at.lines[0]!.card).toMatchObject({ answered: "answer" });
    expect(at.refreshed).toEqual(["inbox"]);
    expect((await at.answer("answer", "Open as a task"))?.status).toBe(409);
    expect(at.opened).toHaveLength(1);
  });

  it("opens nothing on a no", async () => {
    const at = host();
    at.notes.deliverNote(send);
    expect((await at.answer("deny"))?.status).toBe(200);
    expect(at.opened).toEqual([]);
  });

  it("is only its person's to answer", async () => {
    const at = host();
    at.notes.deliverNote(send);
    expect((await at.answer("answer", "Open as a task", "p_ana"))?.status).toBe(403);
    expect(at.opened).toEqual([]);
  });

  it("says so when the task could not be opened", async () => {
    const at = host({ tasks: { on: () => true, open: () => false } });
    at.notes.deliverNote(send);
    await at.answer("answer", "Open as a task");
    expect(at.lines.at(-1)).toMatchObject({ kind: "activity", tool: { ok: false } });
  });

  it("is not another card's", async () => {
    expect(host().notes.answer({ threadId: "inbox", requestId: "messenger-start-1", behavior: "allow", auth: {} as never })).toBeNull();
  });
});
