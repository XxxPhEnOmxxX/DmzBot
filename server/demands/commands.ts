// The one way someone changes a demand (ADR 0036): a screen and a bot run the same commands, with the same authority and
// the same history. Security invariants: nothing here grants a permission; a bot says no yes, answers for nobody and
// cancels nothing a person asked for; an operator's change of a line that is not theirs is on record before it happens.
import { DEMAND_ACTIONS, DEMAND_LIMITS, isClosed, isFollowed, type Demand, type DemandAction, type DemandActor, type DemandLink, type DemandLinkKind, type DemandOwer, type DemandPatch, type NewDemand } from "../../shared/demands.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import { clip } from "../host/text-clip.ts";
import type { LineAccess } from "../work-lines/access.ts";
import type { Line, NamedKey } from "../work-lines/lines.ts";
import type { DemandLifecycle } from "./lifecycle.ts";
import { canLink } from "./links.ts";
import { saysLiterally } from "./quoted.ts";
import { groupWorkKey } from "./group-line.ts";
import { close, DEFAULT_CHECK_MS } from "./rules.ts";
import { DemandConflictError } from "./store.ts";
import type { DemandAsker, DemandView } from "./view.ts";

/** `version`: the one the change was decided on; another change since then refuses it. */
interface Of { id: string; version?: number }
export type DemandCommand =
  | { do: "create"; title: string; need?: string; bot?: string; unit?: string; owes?: DemandOwer; dueAt?: number; checkAt?: number; urgent?: boolean; /** What the person said they will do, for a turn to open it as theirs. */ quote?: string }
  | (Of & { do: "update"; title?: string; need?: string; owes?: DemandOwer; dueAt?: number | null; checkAt?: number; urgent?: boolean })
  | (Of & { do: "assign"; to: string })
  | (Of & { do: "take" })
  /** What the turn was asked is this one, already open: it goes on with it. */
  | (Of & { do: "same" })
  | (Of & { do: "link"; to: string; kind: DemandLinkKind })
  | (Of & { do: "answer"; text: string })
  /** `ask`: the action the yes or the no is for. */
  | (Of & { do: "authorize"; answer: "yes" | "no"; ask?: string })
  | (Of & { do: "close"; evidence?: string })
  | (Of & { do: "cancel" | "reopen" | "undo" });

/** `missing`: not there for them. `changed`: something else came first. `working`: a turn is at it. `unreachable`: that
 * bot cannot have it. `nothing`: no change to undo. */
export type DemandRefusal = "missing" | "changed" | "not-yours" | "closed" | "open" | "working" | "not-waiting" | "cycle" | "unreachable" | "no-person" | "nothing" | "bad" | "asked-to-stop";
export type DemandResult = { ok: true; demand: Demand } | { ok: false; refused: DemandRefusal };

export interface DemandCommandsDeps {
  life: Pick<DemandLifecycle, "demands" | "write" | "working" | "onlyFor" | "cameFrom">;
  access: Pick<LineAccess, "allows" | "operates" | "reachLine">;
  view: Pick<DemandView, "seen" | "atScreen" | "bot" | "group" | "below">;
  now(): number;
  /** An active person who talks to this bot. */
  uses(person: string, bot: string): boolean;
  /** The person whose work it is still gets to the bot. */
  reaches(person: string, bot: string): boolean;
  ofThread(thread: string, bot: string): Pick<Line, "id" | "label" | "origin"> | null;
  line(id: string): Line | null;
  lineFor(key: NamedKey): Line;
  /** This bot coordinates the group. */
  leads(bot: string, unit: string): boolean;
  /** demands/authority.ts, which says whose yes it takes. */
  authorize(demand: string, by: string, answer: "yes" | "no", ask?: string): { ok: true } | { ok: false; refused: "not-waiting" | "not-yours" };
  stop(bot: string, thread: string, person?: string): void;
  /** What the first conversation read counts as read by the second. */
  inherit(from: string, to: string): void;
  /** What this person wrote themselves in this conversation since then. */
  wordsOf(thread: string, person: string, since: number): readonly string[];
  /** They said in this private conversation of theirs, in these words, that they will do it (host/commitments-host.ts). */
  promised(thread: string, person: string, quote: string): boolean;
  /** Tells them there what a bot noted as theirs. */
  noted(thread: string, demand: Demand): void;
}

class Refused extends Error {
  readonly why: DemandRefusal;
  constructor(why: DemandRefusal) { super(why); this.why = why; }
}
const refuse = (why: DemandRefusal): never => { throw new Refused(why); };

const said = (text: string, max: number): string => clip(redactSecretsInText(text.trim()), max);
const titled = (text: string): string => said(text.replace(/\s+/gu, " "), DEMAND_LIMITS.title) || refuse("bad");
/** What is missing, and all of it beside when that is longer than what is shown. */
export const needed = (text: string): Pick<Demand, "need" | "note"> => {
  const whole = said(text, DEMAND_LIMITS.note);
  return { need: clip(whole, DEMAND_LIMITS.need), note: whole.length > DEMAND_LIMITS.need ? whole : undefined };
};
const personOf = ({ person, requester }: Demand): string | null => person ?? (requester.kind === "person" ? requester.ref : null);
const TO_THE_BOT = { status: "active", owes: "bot", reason: null, asked: 0, askedAt: null, idleWakes: 0 } as const satisfies DemandPatch;
/** What an undo gives back. */
const KEPT = ["line", "owner", "unit", "owes", "person", "title", "need", "note", "label", "status", "reason", "urgent", "dueAt", "nextCheckAt", "asked", "askedAt", "idleWakes", "evidence", "answer"] as const satisfies readonly (keyof DemandPatch)[];

export function createDemandCommands(deps: DemandCommandsDeps) {
  const { life, access, view, now } = deps, { demands, write } = life;
  const actorOf = ({ self, bot, person }: DemandAsker): DemandActor => (self ?? bot) !== undefined ? { kind: "bot", ref: (self ?? bot)! } : person === undefined ? refuse("missing") : { kind: "person", ref: person };

  function role(who: DemandAsker, { owner, line, requester }: Demand): "own" | "operator" | null {
    if (owner === null || line === null) { const person = view.atScreen(who); return person !== undefined && requester.kind === "person" && requester.ref === person ? "own" : null; }
    if (who.self !== undefined && who.self !== owner) return null;
    const as = access.allows(who, line, "demand");
    // Whoever only reads a line, as an item or as whose personal bot it is, changes nothing owed in it.
    return as === "item" || as === "owner" ? null : as;
  }
  const named = (who: DemandAsker, demand: Demand): boolean => { const person = view.atScreen(who); return person !== undefined && demand.person === person; };
  function leads(who: DemandAsker, unit: string | null): boolean {
    if (unit === null || who.bot !== undefined) return false;
    const person = view.atScreen(who);
    return person !== undefined ? view.group(person, unit) === "manages" : who.self !== undefined && deps.leads(who.self, unit);
  }
  /** As whom they end the step that is owed. */
  function endsAs(who: DemandAsker, demand: Demand): DemandOwer | null {
    if (demand.owes === "person") return named(who, demand) ? "person" : null;
    const as = demand.owes === "bot" ? role(who, demand) : null;
    return as === "operator" || (as === "own" && who.self !== undefined) ? "bot" : null;
  }

  /** Their own words, copied into the evidence, end the step a person owes. */
  function saidDone(who: DemandAsker, demand: Demand, evidence: string): boolean {
    return who.self !== undefined && who.thread !== undefined && demand.person !== null && role(who, demand) === "own" && deps.wordsOf(who.thread, demand.person, demand.createdAt).some((text) => saysLiterally(text, evidence));
  }

  /** What stands in the way of this change, whatever else it says. Null: nothing. */
  function against(who: DemandAsker, demand: Demand, action: DemandAction): DemandRefusal | null {
    const closed = isClosed(demand.status), as = role(who, demand), web = view.atScreen(who) !== undefined, free = demand.owner === null;
    const only = (may: boolean, otherwise: DemandRefusal | null = null): DemandRefusal | null => (may ? otherwise : "not-yours");
    const working = (): DemandRefusal | null => (life.working(demand.id) ? "working" : null);
    switch (action) {
      case "update": return only(as !== null, closed ? "closed" : null);
      case "link": return only(as !== null && !free, closed ? "closed" : null);
      case "assign": {
        // What was said in a room or by a contact does not go to one person's conversation by that person's hand.
        const line = demand.line === null ? null : deps.line(demand.line), theirs = as === "own" && web && line?.origin === "person" && line.ref === who.person;
        return only(leads(who, demand.unit) || as === "operator" || theirs, closed ? "closed" : working());
      }
      case "take": return only(demand.status === "unassigned" && who.self !== undefined && who.bot === undefined && view.bot(who.self)?.unit === demand.unit);
      case "answer": return only(web && (as !== null || named(who, demand)), closed ? "closed" : free || !(demand.status === "stalled" || (demand.status === "waiting" && demand.owes !== "bot")) ? "not-waiting" : working());
      case "authorize": return only(named(who, demand), demand.status === "authorization" ? null : "not-waiting");
      case "close": return closed ? only(as !== null, "closed") : only(!free && (endsAs(who, demand) !== null || (demand.owes === "person" && who.self !== undefined && as === "own")));
      case "cancel": return only(as === "operator" || (as === "own" && web) || (free && leads(who, demand.unit)), closed ? "closed" : null);
      case "reopen": return only(as !== null || named(who, demand) || (free && leads(who, demand.unit)), demand.status === "transferred" ? "closed" : closed || demand.status === "stalled" ? null : "open");
      case "undo": {
        const undo = demands.undoOf(demand.id), by = actorOf(who), did = undo?.by.kind === by.kind && "ref" in undo.by && "ref" in by && undo.by.ref === by.ref;
        return only(as !== null || did, !undo ? "nothing" : undo.version !== demand.version ? "changed" : (undo.before && undo.before.owner !== demand.owner ? working() : null));
      }
    }
  }

  /** On record, and only then done. */
  function entered(who: DemandAsker, ...of: Demand[]): void {
    for (const line of new Set(of.filter((one) => role(who, one) === "operator").map((one) => one.line!))) if (!access.reachLine(who, line, "demand").ok) refuse("missing");
  }
  /** Its words may come from what this conversation read. An operator's own conversation is no place for its turns. */
  function heardIn({ thread }: DemandAsker, { id, line, owner }: Demand): void {
    if (thread === undefined) return;
    if (owner === null || deps.ofThread(thread, owner)?.id === line) return write.saidIn(id, thread);
    const threads = demands.threadsOf(id);
    // Its first conversation, not there yet, takes that in when it opens.
    if (threads.length === 0) demands.addHeard(id, thread);
    for (const to of threads) if (to !== thread) deps.inherit(thread, to);
  }
  const later = (checkAt: number | undefined): number => (checkAt !== undefined && checkAt > now() ? checkAt : now() + DEFAULT_CHECK_MS);
  function kept(who: DemandAsker, before: Demand | null, after: Demand, link?: DemandLink): Demand {
    demands.keepUndo(after.id, { version: after.version, by: actorOf(who), before, ...(link ? { link } : {}) });
    return after;
  }

  /** The line this work is of once `bot` has it: the same contact's or item's, or the person's own with that bot. */
  function lineWith(bot: string, demand: Demand): string | null {
    const from = demand.line === null ? null : deps.line(demand.line), person = personOf(demand);
    if (from && from.origin !== "person" && from.origin !== "room") return deps.lineFor({ bot, origin: from.origin, source: from.source, ref: from.ref, ...(from.label === null ? {} : { label: from.label }) }).id;
    return person === null ? (demand.line === null ? deps.lineFor(groupWorkKey(bot, demand)).id : null) : deps.lineFor({ bot, origin: "person", source: "", ref: person }).id;
  }

  function create(who: DemandAsker, { title, need = "", bot, unit, owes = "bot", dueAt, checkAt, urgent = false, quote = "" }: DemandCommand & { do: "create" }): Demand {
    const screen = view.atScreen(who), person = who.person ?? null, by = actorOf(who), self = who.self;
    if (who.bot !== undefined || (screen === undefined && (self === undefined || who.thread === undefined))) refuse("missing");
    const name = titled(title);
    if (unit !== undefined ? bot !== undefined || owes !== "bot" : screen !== undefined ? bot === undefined : bot !== undefined && bot !== self) refuse("bad");
    if (owes === "person" && person === null) refuse("no-person");
    const theirs = owes === "person" && screen === undefined;
    if (theirs && !deps.promised(who.thread!, person!, quote)) refuse("not-yours");
    let line: Pick<Line, "id" | "label"> | null = null;
    if (unit !== undefined) { if (screen !== undefined ? view.group(screen, unit) === null : view.bot(self!)?.unit !== unit && !deps.leads(self!, unit)) refuse("missing"); }
    else if (screen !== undefined) line = view.bot(bot!) && deps.uses(screen, bot!) ? deps.lineFor({ bot: bot!, origin: "person", source: "", ref: screen }) : refuse("missing");
    else line = deps.ofThread(who.thread!, self!) ?? refuse("missing");
    const from = screen !== undefined ? { origin: { kind: "person", source: "chat", quote: name } as const, rootLine: null } : life.cameFrom(who.thread!) ?? refuse("missing");
    const input: NewDemand = {
      ...from, line: line?.id ?? null, owner: line === null ? null : bot ?? self!, unit: unit ?? null, requester: by.kind === "server" ? refuse("missing") : by, owes, person,
      title: name, ...needed(need), label: clip((line ?? (screen === undefined ? deps.ofThread(who.thread!, self!) : null))?.label ?? "", DEMAND_LIMITS.label), status: line === null ? "unassigned" : owes === "bot" ? "active" : "waiting", reason: null, urgent,
      dueAt: dueAt ?? null, nextCheckAt: checkAt === undefined && (line === null || (screen !== undefined && owes === "bot")) ? now() : later(checkAt), asked: 0, askedAt: null, idleWakes: 0, quote: screen !== undefined ? name : "", evidence: "",
    };
    // Their answer to being asked goes on with it, as with what they asked for.
    if (theirs) Object.assign(input, { requester: { kind: "person", ref: person! }, quote: said(quote, DEMAND_LIMITS.quote), nextCheckAt: later(checkAt ?? dueAt) } satisfies Partial<NewDemand>);
    const made = kept(who, null, write.make(input, by));
    heardIn(who, made);
    return made;
  }

  function update(who: DemandAsker, demand: Demand, { title, need, owes, dueAt, checkAt, urgent }: DemandCommand & { do: "update" }): Demand {
    const patch: DemandPatch = {
      ...(title === undefined ? {} : { title: titled(title) }), /** As it was shown: all of it stands. */ ...(need === undefined || need === demand.need ? {} : needed(need)),
      ...(dueAt === undefined ? {} : { dueAt }), ...(urgent === undefined ? {} : { urgent }),
    };
    const asks = owes === "person" && who.self !== undefined;
    if (owes !== undefined && (owes !== demand.owes || demand.status === "stalled")) {
      if (demand.owner === null) refuse("bad");
      Object.assign(patch, owes === "bot" ? TO_THE_BOT : owes === "outside" ? { status: "waiting", owes, reason: null }
        // Its turn asks them, so that is the first question; the end of the turn finds it counted.
        : { status: "waiting", owes, reason: null, ...(asks ? { asked: 1, askedAt: now() } : {}), person: personOf(demand) ?? view.atScreen(who) ?? refuse("no-person") });
    }
    if (checkAt === undefined && (Object.keys(patch) as (keyof DemandPatch)[]).every((key) => patch[key] === demand[key])) return demand;
    const woken = view.atScreen(who) !== undefined && checkAt === undefined && demand.owner !== null;
    if (isFollowed(patch.status ?? demand.status) && (demand.owner !== null || checkAt !== undefined)) patch.nextCheckAt = woken ? now() : later(checkAt);
    entered(who, demand);
    const next = kept(who, demand, write.change(demand, patch, "updated", actorOf(who), woken && patch.nextCheckAt !== undefined ? "edited" : undefined));
    // A name or a hurry says nothing of what is left to do.
    if (need !== undefined || owes !== undefined || checkAt !== undefined || dueAt != null) write.declare(next, patch.asked === 1 || undefined);
    return next;
  }

  function assign(who: DemandAsker, demand: Demand, to: string): Demand {
    const bot = view.bot(to), as = role(who, demand), person = personOf(demand);
    const inGroup = leads(who, demand.unit) && bot !== null && bot.personal === null && bot.unit !== null && view.below(demand.unit!).includes(bot.unit);
    const theirs = as === "operator" ? access.operates(who, to) : as === "own" && demand.owner !== null && deps.uses(who.person!, to);
    if (!bot || to === demand.owner || !(inGroup || theirs) || (person !== null && !deps.reaches(person, to))) refuse("unreachable");
    entered(who, demand);
    const line = lineWith(to, demand) ?? refuse("unreachable");
    return kept(who, demand, write.change(demand, { ...TO_THE_BOT, owner: to, line, nextCheckAt: now() }, "assigned", actorOf(who), "edited"));
  }

  function take(who: DemandAsker, demand: Demand): Demand {
    const self = who.self!, person = personOf(demand);
    if (person !== null && !deps.reaches(person, self)) refuse("unreachable");
    const line = lineWith(self, demand) ?? (who.thread === undefined ? null : deps.ofThread(who.thread, self)?.id) ?? refuse("unreachable");
    return kept(who, demand, write.change(demand, { ...TO_THE_BOT, owner: self, line, nextCheckAt: later(undefined) }, "taken", actorOf(who)));
  }

  function link(who: DemandAsker, demand: Demand, to: string, kind: DemandLinkKind): Demand {
    const other = demands.get(to);
    if (!other || view.seen(who, other) === null) return refuse("missing");
    if (role(who, other) === null || other.owner === null || (other.line !== demand.line && !(access.operates(who, demand.owner!) && access.operates(who, other.owner)))) refuse("not-yours");
    const near = new Set([demand.id, to]), links: DemandLink[] = [];
    for (const id of near) for (const one of demands.linksOf(id)) { links.push(one); near.add(one.from); near.add(one.to); }
    if (links.some((one) => one.from === demand.id && one.to === to && one.kind === kind)) return demand;
    if (!canLink(links, demand.id, to, kind)) refuse("cycle");
    entered(who, demand, other);
    demands.link(demand.id, to, kind, { kind: "linked", at: now(), by: actorOf(who) });
    write.told();
    return kept(who, demand, demand, { from: demand.id, to, kind });
  }

  function answer(who: DemandAsker, demand: Demand, text: string): Demand {
    const words = said(text, DEMAND_LIMITS.answer) || refuse("bad");
    entered(who, demand);
    return write.change(demand, { ...TO_THE_BOT, answer: { by: role(who, demand) === "operator" && !named(who, demand) ? "operator" : "person", text: words }, nextCheckAt: now() }, "answered", actorOf(who), "answer");
  }

  function authorize(who: DemandAsker, { id }: Demand, yes: "yes" | "no", ask?: string): Demand {
    const done = deps.authorize(id, who.person!, yes, ask);
    return done.ok ? demands.get(id)! : refuse(done.refused);
  }

  function end(who: DemandAsker, demand: Demand, evidence = ""): Demand {
    const as = endsAs(who, demand) ?? (saidDone(who, demand, evidence) ? "person" : refuse("not-yours")), patch = close(demand, as, redactSecretsInText(evidence.trim()));
    if ("refused" in patch) return refuse(patch.refused);
    entered(who, demand);
    // The person who owes it saying so is what confirms it.
    return kept(who, demand, write.change(demand, as === "person" ? { ...patch, status: "done" } : patch, "closed", actorOf(who)));
  }

  function cancel(who: DemandAsker, demand: Demand): Demand {
    entered(who, demand);
    return kept(who, demand, write.change(demand, { status: "cancelled", reason: null, nextCheckAt: null }, "cancelled", actorOf(who)));
  }

  function reopen(who: DemandAsker, demand: Demand): Demand {
    entered(who, demand);
    const free = demand.owner === null, woken = !free && who.self === undefined;
    return kept(who, demand, write.change(demand, { ...TO_THE_BOT, ...(free ? { status: "unassigned" as const } : {}), nextCheckAt: woken || free ? now() : later(undefined) }, "reopened", actorOf(who), woken ? "resumed" : undefined));
  }

  function undo(who: DemandAsker, demand: Demand): Demand {
    const { before, link: linked } = demands.undoOf(demand.id)!, by = actorOf(who);
    entered(who, demand);
    demands.keepUndo(demand.id, null);
    if (linked) { demands.unlink(linked, { kind: "undone", at: now(), by }); write.told(); return demand; }
    return write.change(demand, before ? Object.fromEntries(KEPT.map((key) => [key, before[key]])) as DemandPatch : { status: "cancelled", reason: null, nextCheckAt: null }, "undone", by);
  }

  function same(who: DemandAsker, demand: Demand): Demand {
    if (who.self === undefined || who.thread === undefined || role(who, demand) !== "own") return refuse("not-yours");
    if (isClosed(demand.status)) return refuse("closed");
    const joined = write.join(who.thread, demand);
    return typeof joined === "string" ? refuse(joined) : joined;
  }

  function run(who: DemandAsker, command: DemandCommand): Demand {
    if (command.do === "create") return create(who, command);
    const demand = demands.get(command.id);
    if (!demand || view.seen(who, demand) === null) return refuse("missing");
    if (command.version !== undefined && command.version !== demand.version) refuse("changed");
    // Security: who asked for no more is never a bot's to take up again; only a person, on screen.
    const retakes = command.do === "reopen" || command.do === "assign" || command.do === "same" || (command.do === "update" && command.owes !== undefined);
    if (retakes && demand.reason === "asked-to-stop" && view.atScreen(who) === undefined) refuse("asked-to-stop");
    if (command.do === "same") return same(who, demand);
    const no = against(who, demand, command.do);
    if (no) refuse(no);
    const done = (() => {
      switch (command.do) {
        case "update": return update(who, demand, command);
        case "assign": return assign(who, demand, command.to);
        case "take": return take(who, demand);
        case "link": return link(who, demand, command.to, command.kind);
        case "answer": return answer(who, demand, command.text);
        case "authorize": return authorize(who, demand, command.answer, command.ask);
        case "close": return end(who, demand, command.evidence);
        case "cancel": return cancel(who, demand);
        case "reopen": return reopen(who, demand);
        case "undo": return undo(who, demand);
      }
    })();
    if (done.version !== demand.version) heardIn(who, done);
    return done;
  }

  return {
    /** `heard`, from the server alone: a conversation holding the words this work is opened from, so whoever reads the
     *  work carries the marks of that conversation, or counts as having read outside once it is gone. */
    runDemand(who: DemandAsker, command: DemandCommand, heard?: string): DemandResult {
      try {
        const demand = write.together(() => {
          const made = run(who, command);
          if (heard !== undefined) demands.addHeard(made.id, heard);
          return made;
        });
        if (command.do === "create" && who.self !== undefined && demand.owes === "person") deps.noted(who.thread!, demand);
        if (command.do === "cancel" || (command.do === "undo" && demand.status === "cancelled")) for (const { bot, thread } of life.onlyFor(demand.id)) if (thread !== who.thread) deps.stop(bot, thread, who.person);
        return { ok: true, demand };
      } catch (error) {
        if (error instanceof Refused) return { ok: false, refused: error.why };
        if (error instanceof DemandConflictError) return { ok: false, refused: "changed" };
        throw error;
      }
    },
    /** By the group's own rule (assign.ts), which asks nobody. */
    give(demand: Demand, bot: string): void {
      const line = lineWith(bot, demand);
      if (line !== null) write.together(() => write.change(demand, { ...TO_THE_BOT, owner: bot, line, nextCheckAt: now() }, "assigned", { kind: "server" }, "edited"));
    },
    /** What they may do with it now, for a screen to offer. */
    may: (who: DemandAsker, demand: Demand): DemandAction[] => DEMAND_ACTIONS.filter((action) => against(who, demand, action) === null),
  };
}

export type DemandCommands = ReturnType<typeof createDemandCommands>;
