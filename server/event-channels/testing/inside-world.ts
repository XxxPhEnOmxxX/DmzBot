// A channel that takes events from inside, for the tests of the door and of whose a subject is.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";

import type { FlowDocument, FlowNode } from "../../../shared/event-channel.ts";
import type { NoticeField } from "../notice-fields.ts";
import type { ReadyBatch } from "../batches.ts";
import type { Signal, SignalEffect } from "../signal-contract.ts";
import { CHANNELS_DB_FILE, type ChannelGroups, type EventChannels, type NewRevision, openEventChannels, type SlotAnswers } from "../store.ts";
import { createIntake } from "../intake.ts";

export const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export type Edit = (node: (id: string) => FlowNode & Record<string, any>, flow: FlowDocument) => void;
const open: EventChannels[] = [], dirs: string[] = [];
afterEach(() => {
  for (const one of open.splice(0)) try { one.close(); } catch {}
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Work orders whose bot may hand one over, say it finished or hush it; a failure goes to a reserve, and a question nobody
 * answered closes it. */
export function flowOf(edit?: Edit): FlowDocument {
  const flow = JSON.parse(readFileSync(new URL("../../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
  const node = (id: string) => flow.nodes.find((one) => one.id === id)! as FlowNode & Record<string, any>;
  node("in").internal = { hand_over: { kind: "bot" }, finished: { kind: "bot" }, hush: { kind: "bot" }, broke: { kind: "failed" }, quiet: { kind: "unanswered", afterMinutes: 60 } };
  Object.assign(node("in").fields.region.path, { hand_over: "team" });
  Object.assign(node("in").fields.note.path, { hand_over: "summary" });
  node("in").fields.note.optional = true;
  node("in").fields.assignee.optional = true;
  node("in").fields.what = { kind: "choice", values: ["OrderChanged", "NoteAdded", "hand_over", "finished", "hush", "broke", "quiet"], path: { "*": "@type" } };
  const is = (port: string, value: string) => ({ port, when: [{ field: "what", is: "equals", value }] });
  node("rules").cases.unshift(is("over", "hand_over"), is("hush", "hush"), is("failed", "broke"), is("silence", "quiet"));
  flow.nodes.push({ id: "reserve", type: "wake", to: [{ slot: "backup" }], fields: ["order", "status", "assignee"], instructions: "Veja o que falhou." });
  flow.links.push(["rules.over", "call"], ["rules.hush", "mute"], ["rules.failed", "reserve"], ["rules.silence", "close"]);
  edit?.(node, flow);
  return flow;
}

let tick = 0;
export const order = (more: object = {}, id = `e${++tick}`) => ({ event: "OrderChanged", eventId: id, sentAt: "2026-12-22T12:00:00Z", order: { id: 7, status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-22T12:00:00Z", ...more } });

interface Turn { id: string; subject: string | null; thread: string }

export function world(edit?: Edit, { log = true, answers, groups }: { log?: boolean; answers?: SlotAnswers; groups?: ChannelGroups } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-emit-")), clock = { now: Date.UTC(2026, 11, 22, 12) };
  dirs.push(dir);
  const start = () => { const one = openEventChannels(dir, { now: () => clock.now, answers }); open.push(one); return one; };
  const flow = flowOf(edit), slots = { "north-team": { bots: ["a"] }, "south-team": { bots: ["b"] }, backup: { bots: ["c"] } };
  const box = { store: start(), id: "" };
  box.id = box.store.create({ flow, slots, log, by: "p" }).id;
  box.store.newSecret(box.id, "secret");
  box.store.setState(box.id, "on");
  const send = (body: unknown) => createIntake(box.store).take(box.id, { body, header: () => undefined });
  const due = (ms = 5_000) => { clock.now += ms; return box.store.due(groups); };
  /** The conversation a turn runs in, as the host opens it: the subject's own with this bot, or a new one. */
  const talk = ({ id, channel, subject, slot, bot = slots[slot as keyof typeof slots].bots[0]! }: ReadyBatch) => {
    const { conversations } = box.store, about = subject !== null && !conversations.apart(channel, subject) ? subject : null, now = about && conversations.current(channel, about);
    if (now && now.bot === bot) return now.thread;
    if (now) conversations.end(now.thread);
    conversations.opened({ thread: `t-${id}`, bot, channel, subject: about });
    return `t-${id}`;
  };
  const turns = new Map<string | null, Turn>();
  /** Starts what may go, each in a run named as its batch. */
  const run = (ms?: number) => due(ms).ready.map((batch) => {
    box.store.queued(batch.id, batch.id);
    const thread = talk(batch);
    turns.set(batch.subject, { id: batch.id, subject: batch.subject, thread });
    return { ...batch, ...box.store.start(batch.id)!, thread };
  });
  /** An order whose turn began, in north unless said. */
  const begun = (more: object = {}) => { send(order(more)); return run()[0]!; };
  /** `from`: the turn that calls, or a subject, for the last turn it had. */
  const signal = (from: Turn | string | null, type: string, fields: Record<string, unknown> = {}, id = `call:${++tick}`): Signal => {
    const { id: run, subject, thread } = typeof from === "object" && from ? from : turns.get(from) ?? { id: "none", subject: from, thread: "none" };
    return { by: "bot", channel: box.id, subject: subject!, thread, run, id, type, fields };
  };
  const emit = (...args: Parameters<typeof signal>): SignalEffect => box.store.emit(signal(...args)).effect;
  const restart = () => { box.store.close(); box.store = start(); };
  const revise = (edit: Edit, filling: NewRevision["slots"] = slots) => { const { revision } = box.store.get(box.id)!; box.store.revise(box.id, revision, { flow: flowOf(edit), slots: filling, log, by: "p" }); };
  const bytes = () => readdirSync(dir).filter((file) => file.startsWith(CHANNELS_DB_FILE)).map((file) => readFileSync(join(dir, file)).toString("latin1")).join("");
  return { box, dir, clock, send, due, run, begun, signal, emit, restart, revise, bytes, slots };
}
export const south = { team: "south", summary: "Falta a peça" };
export const values = (fields: readonly NoticeField[]) => Object.fromEntries(fields.map((one) => [one.name, "value" in one ? one.value : one.omitted]));
