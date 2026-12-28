// What a person says they will do becomes theirs to do, and what a bot promises opens again what its answer had closed
// (ADR 0036, spec section 10), as the reading that keeps memories points them out.
// Security: a model only points. The words must stand, as a statement, in what that person typed or that bot answered in
// that turn, in the person's own private conversation: what was pasted, forwarded, quoted or attached is nobody's word
// there. It grants nothing: the demand is of the line and by the way its turn came.
import { DEMAND_LIMITS, isClosed, type Demand, type DemandActor } from "../../shared/demands.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import { clip } from "../host/text-clip.ts";
import { type Commitment, statedIn } from "../memory-capture.ts";
import type { DemandLifecycle } from "./lifecycle.ts";
import { saysLiterally } from "./quoted.ts";
import { DEFAULT_CHECK_MS } from "./rules.ts";

/** A turn as the conversation keeps it. `person`: who wrote what it answers; null when that is not one known person. */
export interface SpokenTurn { person: string | null; said: string; replied: string; at: number; repliedAt: number }

export interface CommitmentsDeps {
  /** Undefined while the single line is off. */
  life(): Pick<DemandLifecycle, "demands" | "write" | "demandsAt"> | undefined;
  turn(thread: string, id: string): SpokenTurn | null;
  /** The person whose private conversation it is; null for every other. */
  privateTo(thread: string): string | null;
  /** The hours of a day (YYYY-MM-DD) where the person is. */
  day(day: string): { morning: number; end: number };
  /** Tells the person, in the conversation, what was noted as theirs. */
  show(thread: string, demand: Demand): void;
  now(): number;
}

const SERVER: DemandActor = { kind: "server" }, HOUR = 60 * 60_000;
const LEFT_OUT = "\uFFFC";
/** An "if" or a maybe makes it no promise. On folded accents; "caso" only where it opens a clause ("no caso do Rui"). */
const DOUBT = /(?<!-)\bse\b|(?:^|[,;(])\s*caso\b|\b(?:talvez|quem sabe|quando (?:eu )?(?:der|puder)|if|unless|maybe|perhaps|might)\b/i;

/** What they typed themselves. A mark stays where something was left out, so the words around it never join. */
export function ownWords(text: string): string {
  return text.replace(/<pasted-text\b[\s\S]*<\/pasted-text>/g, LEFT_OUT).replace(/```[\s\S]*?(?:```|$)/g, LEFT_OUT).replace(/<attached-(?:image|file)\b[^>]*>/g, LEFT_OUT)
    .replace(/^[ \t]*>.*$/gm, LEFT_OUT).replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/g, LEFT_OUT);
}

/** Security: whether they said it themselves, as something they will do: whole words of it, in no question, "if" or maybe. */
export function ownStatement(text: string, quote: string): boolean {
  const words = ownWords(text);
  return saysLiterally(words, quote) && statedIn(words, quote, DOUBT);
}

const short = (text: string, max: number): string => clip(redactSecretsInText(text), max);

export function createCommitments(deps: CommitmentsDeps) {
  const { now } = deps;

  function accept(thread: string, item: Commitment, turn: SpokenTurn): Demand | null {
    const life = deps.life(), person = deps.privateTo(thread);
    if (!life || person === null) return null;
    const { demands, write } = life, asked = life.demandsAt(thread, turn.repliedAt).filter(({ requester, person: whose }) => requester.kind === "person" && requester.ref === person && whose === person);
    const of = asked.at(-1), day = item.due === undefined ? null : deps.day(item.due);
    if (!of || of.owner === null || of.line === null) return null;
    const since = demands.list({ line: of.line }).filter(({ createdAt }) => createdAt >= turn.at);

    if (item.by === "bot") {
      const done = asked.filter(({ status }) => status === "done" || status === "unconfirmed").sort((a, b) => a.closedAt! - b.closedAt!).at(-1);
      if (!done || asked.some(({ status }) => !isClosed(status)) || since.some(({ requester }) => requester.kind === "bot" && requester.ref === of.owner)) return null;
      const events = demands.events(done.id);
      if (events.findLast(({ kind }) => kind === "closed")?.by.kind === "person" || events.some(({ kind, at }) => kind === "reopened" && at >= turn.repliedAt)) return null;
      return write.change(done, {
        status: "active", owes: "bot", reason: null, need: short(item.what, DEMAND_LIMITS.need), evidence: "", asked: 0, askedAt: null, idleWakes: 0,
        ...(day ? { dueAt: day.end } : {}), nextCheckAt: day ? Math.max(day.morning, now() + HOUR) : now() + DEFAULT_CHECK_MS,
      }, "reopened", SERVER);
    }

    const quote = short(item.quote, DEMAND_LIMITS.quote);
    if (turn.person !== person) return null;
    // Said of the step the bot left them, or noted before, whatever became of it.
    if (asked.some(({ status, owes, need }) => !isClosed(status) && owes === "person" && need !== "")) return null;
    if (since.some((one) => one.owes === "person" && (saysLiterally(one.quote, quote) || saysLiterally(quote, one.quote)))) return null;
    const made = write.make({
      line: of.line, owner: of.owner, unit: null, requester: { kind: "person", ref: person }, origin: { ...of.origin, quote }, rootLine: of.rootLine ?? null,
      ...(of.run?.unconfirmed ? { run: { id: `made:${of.id}`, unconfirmed: true as const } } : {}), owes: "person", person,
      title: short(item.what, DEMAND_LIMITS.title), need: "", label: of.label, status: "waiting", reason: null, urgent: false,
      dueAt: day?.end ?? null, nextCheckAt: day && day.end > now() ? day.end : now() + DEFAULT_CHECK_MS, asked: 0, askedAt: null, idleWakes: 0, quote, evidence: "",
    }, SERVER);
    write.saidIn(made.id, thread);
    deps.show(thread, made);
    return made;
  }

  return {
    /** What was pointed out in these turns of a conversation, oldest first. Returns the demands made or opened again. */
    noticed(thread: string, turns: readonly string[], items: readonly Commitment[]): Demand[] {
      const spoken = turns.flatMap((id) => deps.turn(thread, id) ?? []);
      return items.flatMap((item) => {
        const turn = spoken.findLast(({ said, replied }) => ownStatement(item.by === "person" ? said : replied, item.quote));
        const made = turn && deps.life()?.write.together(() => accept(thread, item, turn));
        return made ? [made] : [];
      });
    },
    /** Only the person it was noted for takes it back, while nobody has closed it. */
    undo(id: string, person: string | null): "undone" | "changed" | "not-yours" {
      const life = deps.life(), demand = life?.demands.get(id);
      if (!life || !demand || isClosed(demand.status)) return "changed";
      if (person === null || demand.person !== person) return "not-yours";
      life.write.change(demand, { status: "cancelled", reason: null, nextCheckAt: null }, "undone", { kind: "person", ref: person });
      return "undone";
    },
  };
}

export type Commitments = ReturnType<typeof createCommitments>;
