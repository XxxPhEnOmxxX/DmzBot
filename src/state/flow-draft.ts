// A person's changes to an entry channel before they are saved, applied with the server's own function and sent as edits.
// The server applies them again to what it has and has the last word.
import { useEffect, useMemo, useRef, useState } from "react";

import type { FlowProblem } from "../../shared/event-channel";
import { type ChannelContent, type ChannelEdit, editChannel, type EditRefusal, NEW_CHANNEL } from "../../shared/event-channel-edits";
import type { ChannelConfirmation, ChannelDetail, ChannelDraftCheck, ChannelDraftQuery, ChannelDraftTest, ChannelLack, ChannelQueried, ChannelTested, ChannelTestInput, ChannelView } from "../../shared/event-channel-view";
import { type DraftSteps, hearSignOut, readDraft, saveDraft } from "@/lib/flow-draft-store";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";

const CHECK_AFTER_MS = 600;

/** What came of asking to save. */
export type SaveOutcome =
  | { is: "saved"; channel: ChannelView }
  | { is: "confirm"; confirmation: ChannelConfirmation }
  /** On or watching, it would be missing something: pause it, or change what is missing. */
  | { is: "lacks"; lacks: readonly ChannelLack[] }
  /** The changes are now on the newer channel, unsaved. */
  | { is: "moved" }
  | { is: "problems"; problems: readonly FlowProblem[] }
  | { is: "failed"; error: string };

/** What a system would send, or an event from inside. It goes to the server's test and is kept nowhere. */
export type TestRequest = ChannelTestInput;
/** What came of trying events. The server's test saves nothing, calls nobody and wakes no bot. */
export type TestOutcome =
  | { is: "tested"; tested: ChannelTested[] }
  | Extract<SaveOutcome, { is: "moved" | "problems" | "failed" }>;

/** What came of asking the system once. */
export type QueryOutcome = { is: "queried"; queried: ChannelQueried } | Extract<SaveOutcome, { is: "moved" | "problems" | "failed" }>;

export interface FlowDraft {
  content: ChannelContent;
  /** Changes that no longer fit, after the channel changed under them. */
  refused: readonly EditRefusal[];
  problems: readonly FlowProblem[];
  changes: number;
  saving: boolean;
  /** Whether closing the page would keep it: too large a draft is not kept. */
  kept: boolean;
  edit: (...edits: ChannelEdit[]) => void;
  undo: () => void;
  discard: () => void;
  save: (confirmed?: boolean) => Promise<SaveOutcome>;
  test: (requests: readonly TestRequest[]) => Promise<TestOutcome>;
  /** Asks the channel's system what the draft says. None for a channel not created yet. */
  query?: () => Promise<QueryOutcome>;
}

/** What an edit changes, when the next one to the same thing takes its place, as typing does. */
function sameThing(edit: ChannelEdit): string | null {
  if ("set" in edit) return JSON.stringify([edit.set, Object.keys(edit.options).sort()]);
  return "channel" in edit ? JSON.stringify(["", Object.keys(edit.channel).sort()]) : null;
}

export function addToDraft(steps: DraftSteps, edits: readonly ChannelEdit[]): DraftSteps {
  if (!edits.length) return steps;
  const last = steps.at(-1), again = last?.length === 1 && edits.length === 1 && sameThing(edits[0]!) !== null && sameThing(last[0]!) === sameThing(edits[0]!);
  return [...(again ? steps.slice(0, -1) : steps), edits];
}

/** Without what only the server works out from the saved flow: right after a save it would be the old one. */
type Saved = Omit<ChannelDetail, "fileValues">;
interface Kept { id: string; steps: DraftSteps; saved: Saved | null; problems: readonly FlowProblem[]; kept: boolean }

/** `person` is the key of who edits, and `saved` null for a channel not created yet. */
export function useFlowDraft(person: string, channel: string | null, saved: Saved | null): FlowDraft {
  const id = JSON.stringify([person, channel]);
  // Whoever may only look sees what is saved. Their draft waits, for when they may change it again.
  const open = (): Kept => ({ id, steps: saved?.channel.canChange === false ? [] : readDraft(person, channel), saved, problems: [], kept: true });
  const [held, setHeld] = useState(open), [saving, setSaving] = useState(false);
  let now = held;
  if (held.id !== id) now = open();
  else if (saved && saved.channel.revision > (held.saved?.channel.revision ?? 0)) now = { ...held, saved };
  if (now !== held) setHeld(now);
  const latest = useRef(now), running = useRef<Promise<SaveOutcome> | null>(null), carded = useRef<number | undefined>(undefined);
  latest.current = now;

  const { steps, saved: base, problems, kept } = now, edits = useMemo(() => steps.flat(), [steps]);
  const { content, refused } = useMemo(() => editChannel(base ?? NEW_CHANNEL, edits), [base, edits]);
  const put = (change: Partial<Kept>) => { latest.current = { ...latest.current, ...change }; setHeld(latest.current); };
  /** Security: with what the server says is a password or key in it, a draft stays in this page alone. */
  const stored = (next: DraftSteps, problems: readonly FlowProblem[]) => {
    const secret = problems.some(({ code }) => code === "secret");
    return saveDraft(person, channel, secret ? [] : next) && !secret;
  };
  const keep = (next: DraftSteps, more: Partial<Kept> = {}) => {
    const problems = next.length ? more.problems ?? latest.current.problems : [];
    put({ ...more, steps: next, problems, kept: stored(next, problems) });
  };
  const found = (problems: readonly FlowProblem[]) => put({ problems, kept: stored(latest.current.steps, problems) });

  const path = channel ? `/api/event-channels/${channel}` : "/api/event-channels";
  /** The edits that fit, on the revision they were made on. */
  const asked = () => {
    const all = latest.current.steps.flat(), out = new Set(editChannel(latest.current.saved ?? NEW_CHANNEL, all).refused.map(({ at }) => at));
    return { ...(channel ? { revision: latest.current.saved?.channel.revision } : {}), edits: all.filter((_edit, at) => !out.has(at)) };
  };

  useEffect(hearSignOut, []);
  useEffect(() => {
    if (!steps.length) return;
    let current = true;
    const timer = setTimeout(() => {
      // A newer revision, or a server out of reach, is for saving to tell.
      api<ChannelDraftCheck>(`${path}/check`, { method: "POST", body: JSON.stringify(asked()) }).then((checked) => { if (current) found(checked.problems); }, () => {});
    }, CHECK_AFTER_MS);
    return () => { current = false; clearTimeout(timer); };
  }, [steps, base, path]);

  async function send(confirmed: boolean): Promise<SaveOutcome> {
    const sent = latest.current.steps, was = latest.current.saved;
    if (!sent.length && was) return { is: "saved", channel: was.channel };
    // The yes is to what the card said, of the revision it was about.
    if (confirmed && channel && carded.current !== was?.channel.revision) return { is: "moved" };
    const body = asked(), written = editChannel(was ?? NEW_CHANNEL, body.edits).content;
    try {
      const answer = await api<{ channel: ChannelView }>(path, { method: channel ? "PUT" : "POST", body: JSON.stringify({ ...body, ...(channel && confirmed ? { confirmed } : {}) }) });
      // What was changed while it was on its way stays a draft, of the channel just made if there was none.
      const rest = latest.current.steps.filter((step, at) => step !== sent[at]);
      if (!channel) saveDraft(person, answer.channel.id, rest);
      keep(channel ? rest : [], { saved: { ...written, channel: answer.channel }, problems: [] });
      return { is: "saved", channel: answer.channel };
    } catch (cause) {
      const { status, body: refusal, message } = cause as { status?: number; body?: Record<string, unknown>; message?: string };
      if (status === 409 && refusal?.confirm) { carded.current = was?.channel.revision; return { is: "confirm", confirmation: refusal.confirm as ChannelConfirmation }; }
      if (status === 409 && Array.isArray(refusal?.lacks)) return { is: "lacks", lacks: refusal.lacks as ChannelLack[] };
      if (status === 400 && Array.isArray(refusal?.problems)) {
        const wrong = refusal.problems as FlowProblem[];
        found(wrong);
        return { is: "problems", problems: wrong };
      }
      if (status === 409 && typeof refusal?.revision === "number") return newer();
      return { is: "failed", error: message || t("eventChannels.board.notSaved") };
    }
  }

  /** Takes in the channel as it is now, with the changes still on it. */
  async function newer(): Promise<{ is: "moved" } | { is: "failed"; error: string }> {
    try { put({ saved: await api<Saved>(path) }); return { is: "moved" }; } catch (cause) { return { is: "failed", error: (cause as Error).message }; }
  }

  async function test(requests: readonly TestRequest[]): Promise<TestOutcome> {
    try {
      const { problems: found, tested } = await api<ChannelDraftTest>(`${path}/test`, { method: "POST", body: JSON.stringify({ ...asked(), requests }) });
      return tested ? { is: "tested", tested } : { is: "problems", problems: found };
    } catch (cause) {
      const { status, body: refusal, message } = cause as { status?: number; body?: Record<string, unknown>; message?: string };
      if (status === 409 && typeof refusal?.revision === "number") return newer();
      return { is: "failed", error: message || t("eventChannels.test.failed") };
    }
  }

  async function query(): Promise<QueryOutcome> {
    try {
      const { problems: found, queried } = await api<ChannelDraftQuery>(`${path}/query`, { method: "POST", body: JSON.stringify(asked()) });
      return queried ? { is: "queried", queried } : { is: "problems", problems: found };
    } catch (cause) {
      const { status, body: refusal, message } = cause as { status?: number; body?: Record<string, unknown>; message?: string };
      if (status === 409 && typeof refusal?.revision === "number") return newer();
      return { is: "failed", error: message || t("eventChannels.query.failed") };
    }
  }

  return {
    ...(channel ? { query } : {}), test, content, refused, problems, kept, saving, changes: steps.length,
    edit: (...more) => keep(addToDraft(latest.current.steps, more)),
    undo: () => { if (!running.current) keep(latest.current.steps.slice(0, -1)); },
    discard: () => keep([]),
    save: (confirmed = false) => running.current ??= (setSaving(true), send(confirmed).finally(() => { running.current = null; setSaving(false); })),
  };
}
