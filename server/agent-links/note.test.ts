import { describe, expect, it } from "vitest";

import { factsOf, linkRecord, world } from "./fixtures.ts";
import { createLinkNotes, NOTE_MAX, type LinkNotesDeps, type NoteReminder } from "./note.ts";

const link = linkRecord({ can: ["notify"] });
const from = { id: "ana-bot", name: "DmzBot" };

function notes(over: Partial<LinkNotesDeps> = {}) {
  const delivered: Array<{ person: string; delivery: Parameters<LinkNotesDeps["deliver"]>[1] }> = [];
  const marks: unknown[] = [], reminders: NoteReminder[] = [];
  const deps: LinkNotesDeps = {
    facts: factsOf(world()),
    standing: () => true,
    hasRound: () => true,
    spend: () => true,
    keyOfPerson: (id) => `p_${id}`,
    nameOfPerson: (id) => id[0]!.toUpperCase() + id.slice(1),
    language: () => "en",
    deliver: (person, delivery) => { delivered.push({ person, delivery }); return { threadId: "inbox", botId: "bruno-bot", id: "m1" }; },
    markOutside: (threadId, source) => void marks.push([threadId, source]),
    offersTasks: () => false,
    remind: (reminder) => void reminders.push(reminder),
    ...over,
  };
  return { notes: createLinkNotes(deps), delivered, marks, reminders };
}
const send = { link, from, rootId: "g1", text: "Send me the report" };

describe("a note's round", () => {
  it.each([["delivered", {}, 1], ["with no inbox to take it", { deliver: () => null }, 0]] satisfies Array<[string, Partial<LinkNotesDeps>, number]>)("is spent only by a note that is %s", (_how, over, spent) => {
    let taken = 0;
    notes({ ...over, spend: () => { taken++; return true; } }).notes.deliverNote(send);
    expect(taken).toBe(spent);
  });
});

describe("a note between two people's own bots", () => {
  it("lands as one line in the asked person's inbox, named after who asks, marked as outside content", () => {
    const at = notes();
    expect(at.notes.deliverNote(send)).toBe("delivered");
    expect(at.delivered).toEqual([{ person: "p_bruno", delivery: expect.objectContaining({ kind: "message", from: { name: "Ana" }, text: "Ana: Send me the report", notify: "mention" }) }]);
    expect(at.delivered[0]!.delivery.card).toBeUndefined();
    expect(at.marks).toEqual([["inbox", { kind: "link", name: "Ana" }]]);
    expect(at.reminders).toEqual([]);
  });

  it("covers secrets and cuts a long text", () => {
    const at = notes();
    at.notes.deliverNote({ ...send, text: `token sk-ant-api03-${"a".repeat(40)} ${"x".repeat(NOTE_MAX * 2)}` });
    const text = at.delivered[0]!.delivery.text;
    expect(text).not.toContain("sk-ant-api03-aaaa");
    expect(text.length).toBeLessThanOrEqual(NOTE_MAX + "Ana: ".length);
  });

  it("says the hour and keeps a reminder without the text or the name", () => {
    const at = notes();
    at.notes.deliverNote({ ...send, at: Date.UTC(2027, 0, 7, 18) });
    expect(at.delivered[0]!.delivery.text).toContain("2027");
    expect(at.reminders).toEqual([{ id: "m1", linkId: "l1", person: "p_bruno", threadId: "inbox", at: Date.UTC(2027, 0, 7, 18) }]);
  });

  it.each([
    ["the link no longer holds", { standing: () => false }],
    ["the rounds are spent", { hasRound: () => false }],
    ["the asked person has no inbox", { deliver: () => null }],
    ["the asked person is gone", { keyOfPerson: () => null }],
  ] satisfies Array<[string, Partial<LinkNotesDeps>]>)("is not delivered when %s", (_why, over) => {
    const at = notes(over);
    expect(at.notes.deliverNote({ ...send, at: 5 })).toBe("not-delivered");
    expect(at.marks).toEqual([]);
    expect(at.reminders).toEqual([]);
  });

  it("is not delivered by a link that does not let one notify", () => {
    expect(notes().notes.deliverNote({ ...send, link: linkRecord({ can: ["ask"] }) })).toBe("not-delivered");
  });

  it("offers to open it as a task only where the single line is on", () => {
    const at = notes({ offersTasks: () => true });
    at.notes.deliverNote(send);
    expect(at.delivered[0]!.delivery).toMatchObject({ kind: "ask", card: { requestType: "question", fixedOptions: true, options: ["Open as a task", "Not now"] } });
    expect(at.delivered[0]!.delivery.card!.requestId).toMatch(/^link-note-/);
  });

  it("is a note between a person, or their own bot, and another's: not to or from a shared bot", () => {
    const at = notes().notes;
    expect(at.takes(link, "notify")).toBe(true);
    expect(at.takes(link, "consult")).toBe(false);
    expect(at.takes(linkRecord({ from: { kind: "group", id: "sales", scope: "people" } }), "notify")).toBe(true);
    expect(at.takes(linkRecord({ from: { kind: "bot", id: "billing" } }), "notify")).toBe(false);
    expect(at.takes(linkRecord({ to: { kind: "bot", id: "billing" } }), "notify")).toBe(false);
  });
});
