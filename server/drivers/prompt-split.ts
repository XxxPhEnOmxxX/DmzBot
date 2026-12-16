// The stable/volatile system-prompt split: the stable half stays byte-identical for a provider's
// cached prefix; a changed volatile half rides inside the turn that changed it.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "../config.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { SendTurnInput } from "../contracts.ts";

export interface PromptHalves {
  stable: string | null;
  volatile: string;
  /** The volatile half by section (volatileSectionsOf), or null to compare it whole. */
  sections: VolatileSection[] | null;
}

export function promptHalves(
  turn: Pick<SendTurnInput, "system" | "systemStable" | "systemVolatile" | "systemVolatileSections">,
): PromptHalves {
  const { systemStable, systemVolatile } = turn;
  if (typeof systemStable !== "string" || typeof systemVolatile !== "string") {
    return { stable: null, volatile: "", sections: null };
  }
  return { stable: systemStable, volatile: systemVolatile, sections: volatileSectionsOf(turn) };
}

export const VOLATILE_CONTEXT_NOTE_PREFIX =
  "Context from DmzBot updated since this conversation started; it replaces any earlier copy:";

export const VOLATILE_CONTEXT_CLEARED_NOTE =
  "The DmzBot context notes from earlier in this conversation have been cleared; the standing instructions still apply.";

export function volatileContextNote(volatile: string, hadVolatile: boolean): string {
  const text = volatile.trim();
  if (text) return VOLATILE_CONTEXT_NOTE_PREFIX + "\n\n" + text;
  return hadVolatile ? VOLATILE_CONTEXT_CLEARED_NOTE : "";
}

export function withContextNote(note: string, text: string): string {
  if (!note) return text;
  return text ? note + "\n\n" + text : note;
}

export interface PromptSplitReceipt {
  stable: string;
  volatile: string;
  turnsSinceFull?: number;
  lastUsed?: number;
  peakUsed?: number;
  /** Each volatile section the session holds, when the turn that recorded it listed them; a receipt without them is taken
   * as absent by a turn that lists its sections, which then sends the whole prompt once. */
  sections?: VolatileSectionPrints;
}

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

const EMPTY_FINGERPRINT = digest("");

export function promptSplitFingerprints(stable: string, volatile: string): PromptSplitReceipt {
  return { stable: digest(stable), volatile: digest(volatile) };
}

const receiptPath = (scope: string, key: string) =>
  join(DATA_DIR, "prompt-split", digest(JSON.stringify([scope, key])) + ".json");

export function readPromptSplitReceipt(scope: string, key: string): PromptSplitReceipt | null {
  try {
    const raw = JSON.parse(readFileSync(receiptPath(scope, key), "utf8")) as unknown;
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const record = raw as { stable?: unknown; volatile?: unknown; turnsSinceFull?: unknown; lastUsed?: unknown; peakUsed?: unknown; sections?: unknown };
      if (typeof record.stable === "string" && typeof record.volatile === "string") {
        return {
          stable: record.stable,
          volatile: record.volatile,
          ...(typeof record.turnsSinceFull === "number" ? { turnsSinceFull: record.turnsSinceFull } : {}),
          ...(typeof record.lastUsed === "number" && record.lastUsed > 0 ? { lastUsed: record.lastUsed } : {}),
          ...(typeof record.peakUsed === "number" && record.peakUsed > 0 ? { peakUsed: record.peakUsed } : {}),
          ...(isSectionPrints(record.sections) ? { sections: record.sections } : {}),
        };
      }
    }
  } catch {}
  return null;
}

export function writePromptSplitReceipt(scope: string, key: string, receipt: PromptSplitReceipt): void {
  mkdirSync(join(DATA_DIR, "prompt-split"), { recursive: true });
  writeFileAtomic(receiptPath(scope, key), JSON.stringify(receipt), { mode: 0o600 });
}

export function deletePromptSplitReceipt(scope: string, key: string): void {
  try {
    rmSync(receiptPath(scope, key));
  } catch {}
}

interface SplitTurn {
  full: boolean;
  note: string;
  receipt: PromptSplitReceipt;
}

export const isSectionPrints = (value: unknown): value is VolatileSectionPrints =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value) && Object.values(value as object).every((entry) =>
    entry && typeof entry === "object" && typeof (entry as { label?: unknown }).label === "string" && typeof (entry as { digest?: unknown }).digest === "string");

function splitTurn(
  stable: string,
  volatile: string,
  held: PromptSplitReceipt | null,
  perTurnVolatile: boolean,
  reAnchorAfterTurns: number,
  sections: readonly VolatileSection[] | null,
): SplitTurn {
  const previous = sections && held && !held.sections ? null : held;
  const fingerprints = { ...promptSplitFingerprints(stable, volatile), ...(sections ? { sections: volatileSectionPrints(sections) } : {}) };
  const turnsSinceFull = typeof previous?.turnsSinceFull === "number" ? previous.turnsSinceFull : 0;
  const reAnchor = reAnchorAfterTurns > 0 && previous !== null && turnsSinceFull >= reAnchorAfterTurns;
  if (previous === null || previous.stable !== fingerprints.stable || reAnchor) {
    const hadVolatile = previous !== null && previous.volatile !== EMPTY_FINGERPRINT;
    return { full: true, note: volatileContextNote(volatile, hadVolatile), receipt: { ...fingerprints, turnsSinceFull: 0 } };
  }
  const note = sections && previous.sections
    ? volatileSectionsNote(volatileSectionChanges(sections, previous.sections, perTurnVolatile ? ["mentions"] : []))
    : previous.volatile === fingerprints.volatile && !perTurnVolatile
      ? ""
      : volatileContextNote(volatile, previous.volatile !== EMPTY_FINGERPRINT);
  return { full: false, note, receipt: { ...fingerprints, turnsSinceFull: turnsSinceFull + 1 } };
}

export interface PendingPromptSplitReceipt { key: string; receipt: PromptSplitReceipt; previous: PromptSplitReceipt | null }

/** Records a prompt the agent accepted, with the context use its turn last reported; after a compaction nothing is
 * recorded, so the next turn sends the whole prompt again. */
export function commitPromptSplitReceipt(
  scope: string,
  pending: PendingPromptSplitReceipt,
  usage: { compacted: boolean; last: number | null; peak: number | null },
): void {
  if (usage.compacted) return deletePromptSplitReceipt(scope, pending.key);
  const lastUsed = usage.last ?? (typeof pending.previous?.lastUsed === "number" ? pending.previous.lastUsed : undefined);
  writePromptSplitReceipt(scope, pending.key, {
    ...pending.receipt,
    ...(lastUsed === undefined ? {} : { lastUsed }),
    ...(usage.peak === null ? {} : { peakUsed: usage.peak }),
  });
}

/** reAnchorAfterTurns re-sends the full prompt after that many bare turns, for history rewrites no event reports. */
export function splitSessionPrompt(
  stable: string,
  volatile: string,
  previous: PromptSplitReceipt | null,
  fullSystem: string | undefined,
  text: string,
  perTurnVolatile = false,
  reAnchorAfterTurns = 0,
  sections: readonly VolatileSection[] | null = null,
): { text: string; receipt: PromptSplitReceipt } {
  const turn = splitTurn(stable, volatile, previous, perTurnVolatile, reAnchorAfterTurns, sections);
  if (!turn.full) return { text: withContextNote(turn.note, text), receipt: turn.receipt };
  return { text: fullSystem ? fullSystem + "\n\n" + text : text, receipt: turn.receipt };
}

/** splitSessionPrompt for an agent that holds the stable half as its session's system prompt: what the turn carries is
 * the volatile half's note alone, the whole volatile half wherever splitSessionPrompt would send the full prompt. */
export function splitSessionNote(
  stable: string,
  volatile: string,
  previous: PromptSplitReceipt | null,
  perTurnVolatile = false,
  reAnchorAfterTurns = 0,
  sections: readonly VolatileSection[] | null = null,
): { note: string; receipt: PromptSplitReceipt } {
  const { note, receipt } = splitTurn(stable, volatile, previous, perTurnVolatile, reAnchorAfterTurns, sections);
  return { note, receipt };
}

/** The stable half a per-thread process is keyed on: without the team roster (`systemRoster`), which a warm process takes
 * as a note (withRosterNote) when it changes, so adding, renaming or removing a bot relaunches no engine. */
export function keyedStable(turn: Pick<SendTurnInput, "systemStable" | "systemRoster">): string | undefined {
  const { systemStable: stable, systemRoster: roster } = turn;
  return stable !== undefined && roster ? stable.replace(roster, "") : stable;
}

export const ROSTER_CONTEXT_NOTE_PREFIX =
  "The team roster changed since this session started. It replaces the roster in your instructions:";

export const ROSTER_CONTEXT_CLEARED_NOTE =
  "The team roster in your instructions is out of date: it has no members now.";

export function rosterContextNote(roster: string, hadRoster: boolean): string {
  const text = roster.trim();
  if (text) return `${ROSTER_CONTEXT_NOTE_PREFIX}\n\n${text}`;
  return hadRoster ? ROSTER_CONTEXT_CLEARED_NOTE : "";
}

/** The team roster as it is now, before `text`, when it differs from what the process last had (`had`). */
export function withRosterNote(text: string, roster: string, had: string): string {
  if (roster === had) return text;
  const note = `<system-reminder>\n${roster.trim() ? `${ROSTER_CONTEXT_NOTE_PREFIX}\n\n${roster.trim()}` : ROSTER_CONTEXT_CLEARED_NOTE}\n</system-reminder>`;
  return text ? `${note}\n\n${text}` : note;
}

/** The volatile half as a reminder in a Claude turn, by the CLI's own out-of-band convention: on a
 * live session when it changed, and in a new process's first message (`launch`), so the launched
 * system prompt is the stable half alone and a relaunch keeps a prefix the provider already cached. */
export function withVolatileNote(text: string, volatile: string, launch = false): string {
  const body = !volatile.trim()
    ? "The notes that were in your instructions when this session started have been cleared."
    : launch
      ? `This part of your instructions changes from turn to turn, so it arrives here instead of in the system prompt. It replaces any earlier copy:\n\n${volatile.trim()}`
      : `This part of your instructions changed since this session started. It replaces the earlier copy:\n\n${volatile.trim()}`;
  const note = `<system-reminder>\n${body}\n</system-reminder>`;
  return text ? `${note}\n\n${text}` : note;
}

/** One volatile section of a turn's system prompt (SendTurnInput.systemVolatileSections). */
export type VolatileSection = NonNullable<SendTurnInput["systemVolatileSections"]>[number];

/** What a conversation holds of each volatile section: its label and a digest of its text, by section id. */
export type VolatileSectionPrints = Record<string, { label: string; digest: string }>;

export interface VolatileSectionChanges {
  /** Sections new or changed since the conversation's copy, in prompt order. */
  changed: VolatileSection[];
  /** Labels of the sections the conversation holds that the turn no longer has. */
  withdrawn: string[];
}

/** The turn's volatile sections, when they make up exactly the volatile half it carries; null sends the whole half. */
export function volatileSectionsOf(turn: Pick<SendTurnInput, "systemVolatile" | "systemVolatileSections">): VolatileSection[] | null {
  const sections = turn.systemVolatileSections;
  if (!Array.isArray(sections) || typeof turn.systemVolatile !== "string") return null;
  if (new Set(sections.map((section) => section.id)).size !== sections.length) return null;
  return sections.map((section) => section.text).join("") === turn.systemVolatile ? sections : null;
}

export function volatileSectionPrints(sections: readonly VolatileSection[]): VolatileSectionPrints {
  return Object.fromEntries(sections.map((section) => [section.id, { label: section.label, digest: digest(section.text) }]));
}

/** `resend`: ids sent again even when unchanged, as the mentions of a turn that tags teammates. */
export function volatileSectionChanges(
  sections: readonly VolatileSection[],
  held: VolatileSectionPrints,
  resend: readonly string[] = [],
): VolatileSectionChanges {
  const now = new Set(sections.map((section) => section.id));
  return {
    changed: sections.filter((section) => held[section.id]?.digest !== digest(section.text) || resend.includes(section.id)),
    withdrawn: Object.entries(held).filter(([id]) => !now.has(id)).map(([, held]) => held.label),
  };
}

/** The note a request-per-turn driver puts on the newest message, against what the message that last carried the volatile
 * half held: by section when the turn and that message both list them, otherwise the half whole; empty when nothing changed. */
export function heldVolatileNote(halves: PromptHalves, held: { volatile?: string; sections?: VolatileSectionPrints }, mentionTurn: boolean): string {
  if (halves.stable === null) return "";
  const volatile = halves.volatile.trim();
  if (halves.sections && held.sections && held.volatile !== undefined) {
    return volatileSectionsNote(volatileSectionChanges(halves.sections, held.sections, mentionTurn ? ["mentions"] : []));
  }
  const unchanged = !mentionTurn && held.volatile === volatile && !(halves.sections && held.volatile !== undefined);
  return unchanged ? "" : volatileContextNote(volatile, Boolean(held.volatile));
}

/** What one request-per-turn message actually carried of the volatile half. `partial`: only the changed sections
 * (`sections`) and the withdrawn ids; otherwise the whole half, with the prints of every section its turn listed. */
export interface CarriedVolatile {
  volatile?: string;
  sections?: VolatileSectionPrints;
  partial?: boolean;
  withdrawn?: string[];
}

/** The record of a message that carries `note`, against what the conversation held (see heldVolatileNote). */
export function carriedVolatile(halves: PromptHalves, held: { volatile?: string; sections?: VolatileSectionPrints }, mentionTurn: boolean): CarriedVolatile {
  const volatile = halves.volatile.trim();
  if (!halves.sections) return { volatile };
  if (!held.sections || held.volatile === undefined) return { volatile, sections: volatileSectionPrints(halves.sections) };
  const { changed } = volatileSectionChanges(halves.sections, held.sections, mentionTurn ? ["mentions"] : []);
  const now = new Set(halves.sections.map((section) => section.id));
  return { volatile, partial: true, sections: volatileSectionPrints(changed), withdrawn: Object.keys(held.sections).filter((id) => !now.has(id)) };
}

/** What the model holds of the volatile half, from the messages found in the replayed window, in order: a whole block
 * replaces everything, a partial one updates its sections; a partial one with no whole block before it is no base. */
export function heldFromWindow(records: readonly CarriedVolatile[]): { volatile?: string; sections?: VolatileSectionPrints } {
  let held: { volatile?: string; sections?: VolatileSectionPrints } = {};
  for (const record of records) {
    if (record.volatile === undefined) continue;
    if (!record.partial) {
      held = { volatile: record.volatile, ...(record.sections ? { sections: record.sections } : {}) };
    } else if (held.sections) {
      const sections = { ...held.sections, ...record.sections };
      for (const id of record.withdrawn ?? []) delete sections[id];
      held = { volatile: record.volatile, sections };
    }
  }
  return held;
}

export const VOLATILE_SECTIONS_NOTE_PREFIX =
  "These parts of your instructions changed. Each one replaces your earlier copy of the same part; the parts not named here still stand as they were.";

/** The changed sections, each under its label, and the withdrawn ones by label; empty when nothing changed. */
export function volatileSectionsNote({ changed, withdrawn }: VolatileSectionChanges): string {
  if (!changed.length && !withdrawn.length) return "";
  const parts = changed.map((section) => `[${section.label}]\n${section.text.trim()}`);
  if (withdrawn.length) parts.push(`These parts are no longer in your instructions; disregard your earlier copy of them: ${withdrawn.join(", ")}.`);
  return `${VOLATILE_SECTIONS_NOTE_PREFIX}\n\n${parts.join("\n\n")}`;
}

/** volatileSectionsNote as a reminder in a Claude turn, like withVolatileNote; `text` alone when nothing changed. */
export function withVolatileSectionsNote(text: string, changes: VolatileSectionChanges): string {
  const body = volatileSectionsNote(changes);
  if (!body) return text;
  const note = `<system-reminder>\n${body}\n</system-reminder>`;
  return text ? `${note}\n\n${text}` : note;
}

/** The prints of the sections a turn lists, or null when it lists none, so the next warm turn sends the whole half. */
export function listedSectionPrints(turn: Pick<SendTurnInput, "systemVolatile" | "systemVolatileSections">): VolatileSectionPrints | null {
  const sections = volatileSectionsOf(turn);
  return sections && volatileSectionPrints(sections);
}

/** What a turn on a warm Claude process sends: section by section once the conversation holds a listed copy
 * (`held.sections`), else the whole volatile half when it changed or the turn tags teammates, as when it launched. */
export function warmVolatileText(
  turn: Pick<SendTurnInput, "text" | "systemVolatile" | "systemVolatileSections" | "mentionTurn">,
  held: { volatile: string | null; sections: VolatileSectionPrints | null },
): string {
  const volatile = turn.systemVolatile ?? "", sections = volatileSectionsOf(turn);
  if (sections && held.sections && held.volatile !== null) {
    return withVolatileSectionsNote(turn.text, volatileSectionChanges(sections, held.sections, turn.mentionTurn ? ["mentions"] : []));
  }
  const same = !turn.mentionTurn && (volatile === held.volatile || (held.volatile === null && !volatile.trim()));
  return same ? turn.text : withVolatileNote(turn.text, volatile, held.volatile === null);
}
