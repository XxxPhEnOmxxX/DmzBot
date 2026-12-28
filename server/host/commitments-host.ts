// What was promised in a person's private conversation (demands/commitments.ts), on this server: the messages a turn is,
// and the line with Undo that says what was noted as theirs.
import type { Demand } from "../../shared/demands.ts";
import { newId } from "../contracts.ts";
import { type Commitments, type CommitmentsDeps, createCommitments, ownStatement, ownWords, type SpokenTurn } from "../demands/commitments.ts";
import { UNDO_STALE } from "../direct-apply.ts";
import type { Commitment } from "../memory-capture.ts";
import { serverLine } from "../server-lines.ts";
import type { Message, Store } from "../store.ts";
import { wallOf, zonedInstant } from "./check-back-time.ts";
import { personOrigin } from "./turn-actor.ts";

export interface CommitmentsHostDeps extends Pick<CommitmentsDeps, "life" | "privateTo"> {
  store: Pick<Store, "activePath" | "messagesFor" | "appendMessage" | "patchMessage">;
  /** Of the person. */
  zone(): string;
  language(thread: string): string | undefined;
}
type Undone = { claimed: false } | { claimed: true; state: "undone" | "already_undone" } | { claimed: true; state: "invalid"; error: string; status: number; stale?: true };

const textOf = (rows: readonly Message[]): string => rows.map(({ text }) => text ?? "").join("\n\n");

/** What was written since the turn before, also while this one went on, and what the bot answered. */
export function spokenTurn(path: readonly Message[], turnId: string): SpokenTurn | null {
  const words = path.filter(({ kind }) => kind === "text"), first = path.findIndex((row) => row.turnId === turnId);
  const replies = words.filter(({ role, turnId: of }) => role === "bot" && of === turnId), last = replies.at(-1);
  if (!last) return null;
  const from = path.slice(0, first).findLastIndex((row) => row.role === "bot" && row.turnId !== undefined);
  const wrote = path.slice(from + 1, path.indexOf(last)).filter(({ role, kind }) => role === "user" && kind === "text"), by = personOrigin(wrote);
  return { person: by.kind === "person" ? by.person : null, said: textOf(wrote), replied: textOf(replies), at: wrote[0]?.at ?? last.at, repliedAt: last.at };
}

export function createCommitmentsHost(deps: CommitmentsHostDeps) {
  const { store, life, privateTo } = deps, two = (n: number) => String(n).padStart(2, "0");
  const dayOf = (at: number): string => { const { year, month, day } = wallOf(at, deps.zone()); return `${year}-${two(month)}-${two(day)}`; };
  const written = (thread: string, person: string, since = 0): string[] => store.messagesFor(thread).flatMap((message) => {
    const by = message.kind === "text" && message.at >= since ? personOrigin([message]) : null;
    return by?.kind === "person" && by.person === person && message.text ? [message.text] : [];
  });
  function show(thread: string, { id, title, quote, dueAt }: Demand): void {
    store.appendMessage(thread, { role: "bot", kind: "options", card: {
      title: serverLine(deps.language(thread), "server.demands.noted", { what: title }), subtitle: "", options: [], requestId: newId(), answered: "allow", autoApplied: true,
      commitment: { demand: id, what: title, quote, ...(dueAt === null ? {} : { due: dayOf(dueAt) }) },
    } });
  }
  const commitments: Commitments = createCommitments({
    life, privateTo, show, now: Date.now, turn: (thread, id) => spokenTurn(store.activePath(thread), id),
    day(text) {
      const [year, month, day] = text.split("-").map(Number) as [number, number, number], at = (hour: number, minute: number) => zonedInstant({ year, month, day, hour, minute }, deps.zone());
      return { morning: at(9, 0), end: at(23, 59) };
    },
  });
  return {
    show,
    wanted: (thread: string): boolean => life() !== undefined && privateTo(thread) !== null,
    noticed(thread: string, turns: readonly string[], items: readonly Commitment[]): void {
      try { commitments.noticed(thread, turns, items); } catch (error) { console.error(`demands: what was promised was not kept (${error instanceof Error ? error.name : "error"})`); }
    },
    /** For a bot that notes it there and then. */
    promised: (thread: string, person: string, quote: string): boolean => privateTo(thread) === person && written(thread, person).some((text) => ownStatement(text, quote)),
    /** What they typed themselves in this conversation since then. */
    wordsOf: (thread: string, person: string, since: number): string[] => written(thread, person, since).map(ownWords),
    undo(thread: string, requestId: string, person: string | null | undefined): Undone {
      const message = store.messagesFor(thread).find(({ card }) => card?.requestId === requestId), card = message?.card;
      if (!message || !card?.commitment) return { claimed: false };
      if (card.undone) return { claimed: true, state: "already_undone" };
      const done = commitments.undo(card.commitment.demand, person ?? null);
      if (done === "not-yours") return { claimed: true, state: "invalid", error: "Only the person it was noted for can undo it.", status: 403 };
      if (done === "changed") return { claimed: true, state: "invalid", error: UNDO_STALE, status: 409, stale: true };
      store.patchMessage(thread, message.id, { card: { ...card, undone: true } });
      return { claimed: true, state: "undone" };
    },
  };
}

export type CommitmentsHost = ReturnType<typeof createCommitmentsHost>;
