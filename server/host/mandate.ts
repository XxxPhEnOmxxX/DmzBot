// The one place that says whether an action with nobody watching may run (ADR 0021, "Contrato para as portas"): the
// responsible's permissions now, the bot's owner and rules, and the mandate given beforehand. Gates ask here and record
// nothing about the mandate themselves.
// Security invariants: it only narrows; no permission is saved; anything it cannot decide is a refusal.
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import type { ActionClass } from "../../shared/action-class.ts";
import { userErrorThrown } from "../user-errors.ts";
import { mandateSchema, type ActionAsk, type Mandate, type MandateAnswer, type PageAnswer, type MandateRefusal, type SettledAnswer, type TurnRef, type UnattendedTurn, type WorkSubject } from "../../shared/mandate.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { AuditEntry } from "../identity/audit.ts";
import { DRAFT_TOOL } from "../read-and-draft.ts";
import type { AutomationAuthority, AutomationItem } from "./automation-authority.ts";
import { wokenKeys, type AutomationLog, type WorkEvent } from "./automation-log.ts";
import { actionTarget, createActionDigest } from "./mandate-action.ts";
import { createMandateFile, createPendingFile, type PendingAction } from "./mandate-store.ts";

const WAIT_MINUTES = 24 * 60;
const PAGE_TOOL = "publish_page";
const NOTHING: Mandate = { classes: [], native: "refused", outside: "refuse" };

const MESSAGES: Record<MandateRefusal, string> = {
  "outside-mandate": "This automation was not authorised to do that, so it was not done. Its responsible was told. Go on with what you can.",
  "outside-link": "The link between these agents does not release that, so it was not done. Go on with what you can.",
  "responsible-lacks": "Whoever is responsible for this automation may not do that now, so it was not done. Go on with what you can.",
  "bot-rule": "This bot always asks before sending and nobody is here to answer, so it was not sent. Go on with what you can.",
  "no-answer": "Nobody approved this, so it was not done. Go on with what you can.",
  "asks-first": "Not done yet: it waits for the yes of the person this is for, however long that takes. Do not try it again now: you will be woken with their answer. Go on with what you can.",
  "said-no": "The person said no to this. Do not try it again; go on without it.",
  "unknown-mandate": "Nobody is watching this work and there is no authorisation for it, so it was not done. Go on with what you can.",
};
const refuse = (reason: MandateRefusal): Extract<MandateAnswer, { kind: "refuse" }> => ({ kind: "refuse", reason, message: MESSAGES[reason] });
const forbidden = (message: string): Error => Object.assign(new Error(message), { status: 403 });
const unwritten = (key: "serverError.mandate.writeOutsideWeb" | "serverError.mandate.writeOutsideToolLater" | "serverError.mandate.writeOutsideEventOnly" | "serverError.mandate.writeOutsideFieldPath" | "serverError.mandate.writeOutsideToolGone"): Error => Object.assign(userErrorThrown(key), { status: 403 });
/** The automations whose run starts from an event the server keeps a number of: what a source "event" can name. */
const EVENT_STARTED: ReadonlySet<string> = new Set<WorkSubject["kind"]>(["channel", "webhook", "app"]);
/** The kinds whose runs are watched while they call a connected app. */
const TOOL_SOURCED: ReadonlySet<string> = new Set(["routine", "webhook", "app", "channel"]);
/** The sources this kind of automation may name for the numbers it writes to. */
const writeSources = (kind: string | undefined): ("event" | "tool")[] => [...(EVENT_STARTED.has(kind ?? "") ? ["event" as const] : []), ...(TOOL_SOURCED.has(kind ?? "") ? ["tool" as const] : [])];
/** A webhook's or an app event's field is a path of keys (routine-sources.ts): no list, no wildcard, five levels at most. */
const sourcePath = (field: string): boolean => /^[^.\s*[\]]+(\.[^.\s*[\]]+){0,4}$/.test(field);
/** Who changes a mandate. `screen`: the person themself, on the web screen. */
export interface MandateAuthor { person: string; unattended: boolean; screen?: true; sourceTools?: readonly string[] }

export interface MandateDeps {
  file: string;
  pendingFile: string;
  log: AutomationLog;
  authority: {
    item(id: string): AutomationItem | undefined;
    subjectOf(id: string): WorkSubject | undefined;
    blocked: AutomationAuthority["blocked"];
  };
  turns: {
    /** The automation that began this turn's work, however many hand-offs later. */
    automationOf(threadId: string, generation: string): string | undefined;
    byAutomation(threadId: string, generation: string): boolean;
    askersOf(threadId: string, generation: string): readonly string[];
  };
  /** The mandate of what keeps its own, a messenger's link: it is read there and given there, never here. */
  standing?(id: string): { mandate: Mandate; by: string } | undefined;
  runOf(threadId: string, generation: string): string | undefined;
  /** A run that follows up a wait a person's own turn set: theirs, as today. */
  waitSetByPerson(runId: string): boolean;
  /** A Bot API conversation keeps its own fence and has no mandate (ADR 0021, 7.4). */
  botApiThread(threadId: string): boolean;
  permissionsOf(key: string): ReadonlySet<Permission> | null;
  ownerOf(botId: string): string | null;
  /** The bot is this person's own agent: their DmzBot, which nobody else uses. */
  ownAgent(person: string, botId: string): boolean;
  botAsksBeforeSending(botId: string): boolean;
  /** A read-and-draft routine, whose mandate is fixed: the reply draft its fence allows and nothing else. */
  confined(automationId: string): boolean;
  /** Whether that run is this bot's own, in this conversation, so it can go on after an answer. */
  resumable(runId: string, botId: string, threadId: string): boolean;
  refused(turn: TurnRef & { args?: ActionAsk["args"] }, run: { responsible?: string; subject?: WorkSubject; runId?: string }, cls: ActionAsk["cls"], tool: string): void;
  /** The agents these bots have a link to (peer-asks.ts), and a bot's name. */
  /** Whether this automation of this person may write first, by this bot, by a channel that takes approved templates. */
  takesTemplates?(botId: string, person: string, automation: string): boolean;
  peersOf?(botIds: readonly string[]): { id: string; name: string }[];
  botName?(botId: string): string | undefined;
  /** The agent from outside whose own request this turn is: it has no turn the server recorded. */
  externalAgentOf?(turn: TurnRef): string | undefined;
  /** Tells the responsible their automation could not ask another agent. */
  peerRefused?(person: string, news: { botId: string; subject: WorkSubject; runId?: string; peer: string; reason: MandateRefusal }): void;
  waiting(person: string, news: { botId: string; subject: WorkSubject; runId?: string }): void;
  personId(key: string): string | undefined;
  audit(entry: AuditEntry): void;
  now?(): number;
}

/** The bot an automation asks. */
/** `link` is the one a refused request would have gone through. */
export interface AskedPeer { id: string; name?: string; link?: string }

/** A turn answering a link of the agent network (2026-12-13-14): the classes the link releases now, and who answers. */
export interface LinkWork { subject: WorkSubject; responsible?: string; classes: readonly ActionClass[] }
export type LinkSource = (turn: TurnRef) => LinkWork | undefined;

/** What the server woke a bot for (demands/authority.ts). `person`: who it is for; null when it cannot be told, and then
 * nothing is done. */
export interface DemandWork {
  ids: readonly string[];
  person: string | null;
  /** They have an account and reach the bot now. */
  stands(): boolean;
  /** With them there, it would open a card. */
  opensCard(action: ActionAsk): boolean;
  held(ids: readonly string[], person: string, tool: string, target?: string): void;
  needsPerson(): void;
  /** It was refused for having nobody behind it. */
  alone(): void;
  closed(demand: string): boolean;
}
export type DemandSource = (turn: TurnRef) => DemandWork | undefined;
interface Behind { item?: AutomationItem; subject?: WorkSubject; link?: LinkWork; demand?: DemandWork }

/** Whether writing to people outside stays as it was, but for a lower limit, or is taken away. */
function writesNoMore(next: Mandate["writeOutside"], was: Mandate["writeOutside"]): boolean {
  if (!next) return true;
  return Boolean(was) && next.to === was!.to && next.reason === was!.reason && JSON.stringify(next.source) === JSON.stringify(was!.source) && next.perDay <= was!.perDay
    && (next.defaultCountry === undefined || next.defaultCountry === was!.defaultCountry)
    && (next.agreed === undefined || next.agreed === was!.agreed);
}

/** Whether `next` lets the automation do nothing that `was` did not. */
export function narrows(next: Mandate, was: Mandate): boolean {
  const within = <T>(some: readonly T[] | undefined, all: readonly T[] | undefined) => (some ?? []).every((one) => all?.some((other) => JSON.stringify(other) === JSON.stringify(one)));
  return within(next.classes, was.classes) && within(next.mayAsk, was.mayAsk) && within(next.overrides, was.overrides) && within(next.publicPages, was.publicPages) && writesNoMore(next.writeOutside, was.writeOutside)
    && (next.native === "refused" || was.native === "free")
    && (next.outside === "refuse" || (was.outside === "wait" && (next.waitMinutes ?? WAIT_MINUTES) <= (was.waitMinutes ?? WAIT_MINUTES)));
}

export function createMandate(deps: MandateDeps) {
  const mandates = createMandateFile(deps.file);
  const pendings = createPendingFile(deps.pendingFile);
  const waiters = new Map<string, Array<(answer: SettledAnswer) => void>>();
  const clocks = new Map<string, ReturnType<typeof setTimeout>>();
  const listeners: Array<(settled: PendingAction) => void> = [];
  const digestOf = createActionDigest(deps.pendingFile);
  let linkOf: LinkSource | undefined, demandOf: DemandSource | undefined;
  /** Each yes that went through, by the turn it did in. */
  const passed = new Map<string, string>();
  const now = () => deps.now?.() ?? Date.now();

  const has = (person: string, permission: Permission) => deps.permissionsOf(person)?.has(permission) === true;
  /** Whether this person may let this bot act alone: `bots.trust`, theirs and the bot's owner's, or their own agent. */
  function mayAuthorise(person: string, botId: string): boolean {
    if (has(person, "bots.trust")) {
      const owner = deps.ownerOf(botId);
      if (owner === null || has(owner, "bots.trust")) return true;
    }
    return has(person, "mandate.own") && deps.ownAgent(person, botId);
  }
  /** Commands and files are never opened by the own-agent exception. */
  function mayFree(person: string, botId: string): boolean {
    const owner = deps.ownerOf(botId);
    return has(person, "bots.trust") && (owner === null || has(owner, "bots.trust"));
  }

  /** The automation's mandate as it stands now; one given by whoever is no longer its author is none. */
  function current(item: AutomationItem): Mandate {
    const own = deps.standing?.(item.id), given = own ?? mandates.get(item.id);
    if (!given || given.by !== item.createdBy) return NOTHING;
    // Nobody who could say yes is in a contact's conversation, so none of its turns waits, a woken one or for a page either.
    return own ? { ...own.mandate, outside: "refuse" } : given.mandate;
  }

  function behind(turn: TurnRef): Behind | null {
    const link = linkOf?.(turn);
    if (link) return { subject: link.subject, link };
    const demand = demandOf?.(turn);
    if (deps.turns.byAutomation(turn.threadId, turn.generation)) {
      const id = deps.turns.automationOf(turn.threadId, turn.generation);
      const item = id === undefined ? undefined : deps.authority.item(id);
      const subject = item && deps.authority.subjectOf(item.id);
      return item && subject ? { item, subject, ...(demand ? { demand } : {}) } : {};
    }
    if (demand) return { demand };
    if (deps.turns.askersOf(turn.threadId, turn.generation).length) return null;
    const runId = deps.runOf(turn.threadId, turn.generation);
    if (runId !== undefined && deps.waitSetByPerson(runId)) return null;
    return deps.botApiThread(turn.threadId) ? null : {};
  }

  function unattended(turn: TurnRef): UnattendedTurn | null {
    const found = behind(turn);
    if (!found) return null;
    const { item, subject, demand } = found;
    const runId = deps.runOf(turn.threadId, turn.generation);
    if (demand && !item) return { ...(demand.person === null ? {} : { responsible: demand.person }), override: () => undefined, woken: demand };
    return {
      ...(subject ? { subject } : {}),
      ...(item?.createdBy ? { responsible: item.createdBy } : found.link?.responsible ? { responsible: found.link.responsible } : {}),
      ...(runId === undefined ? {} : { runId }),
      override(tool, server) {
        if (!item?.createdBy) return undefined;
        const cls = current(item).overrides?.find((one) => one.tool === tool && one.server === server)?.cls;
        // Lowering a tool to reading widens the mandate: it takes what giving a class takes.
        return cls === "read" && !mayAuthorise(item.createdBy, turn.botId) ? undefined : cls;
      },
    };
  }

  function record(type: WorkEvent["type"], about: { subject?: WorkSubject; responsible?: string; runId?: string }, threadId: string, cls: string, tool: string, reason?: string): void {
    // A demand has its own history.
    if (!about.subject || about.subject.kind === "demand") return;
    deps.log.record({
      at: now(), type, subject: about.subject, threadId, cls: cls as ActionAsk["cls"], tool, needsAttention: type !== "mandate-answered",
      ...(about.responsible ? { responsible: about.responsible } : {}), ...(about.runId ? { runId: about.runId } : {}), ...(reason ? { reason } : {}),
    });
  }

  /** Why the automation may not do this by itself; null when it may. */
  function outside(item: AutomationItem, subject: WorkSubject, action: ActionAsk): PendingAction["reason"] | null {
    const person = item.createdBy;
    if (!person || deps.authority.blocked(subject.kind as Parameters<MandateDeps["authority"]["blocked"]>[0], item)) return "responsible-lacks";
    if (deps.confined(item.id)) return action.cls === "write" && action.tool === DRAFT_TOOL ? null : "outside-mandate";
    const mandate = current(item);
    if (action.cls === "native") {
      if (mandate.native !== "free") return "outside-mandate";
      return mayFree(person, action.botId) ? null : "responsible-lacks";
    }
    if (action.cls === "send-pay" && deps.botAsksBeforeSending(action.botId)) return "bot-rule";
    if (!mandate.classes.includes(action.cls)) return "outside-mandate";
    return mayAuthorise(person, action.botId) ? null : "responsible-lacks";
  }

  /** The call with what tells it apart, in place of its arguments. */
  function identified({ args, ...action }: ActionAsk) {
    return { ...action, target: action.target ?? actionTarget(args), digest: digestOf(args) };
  }
  type Identified = ReturnType<typeof identified>;
  const sameAction = (pending: PendingAction, action: Identified): boolean => pending.botId === action.botId && pending.cls === action.cls && pending.tool === action.tool
    && pending.server === action.server && pending.target === action.target && pending.digest === action.digest;
  const sameCall = (pending: PendingAction, action: Identified): boolean => sameAction(pending, action) && pending.threadId === action.threadId;

  const turnKey = ({ threadId, generation }: TurnRef): string => `${threadId}\n${generation}`;
  /** Its yes already let this call through in this turn: a door asks a second time right before the call goes. */
  const wentThrough = (pending: PendingAction, turn: TurnRef, person: string): boolean => pending.used === true && pending.responsible === person && passed.get(pending.id) === turnKey(turn);

  /** A settled wait answering its call: once, and what was taken away since the answer still wins. */
  function settledFor(pending: PendingAction, { item, subject }: { item?: AutomationItem; subject?: WorkSubject }): MandateAnswer {
    if (pending.state !== "allowed") return refuse(pending.state === "refused" ? pending.reason : "no-answer");
    if (!item || !subject || item.createdBy !== pending.responsible || deps.authority.blocked(subject.kind as never, item)) return refuse("responsible-lacks");
    pendings.patch(pending.id, { used: true });
    return { kind: "allow" };
  }

  /** Asking again about one wait: the same call, in the same run. */
  function again(found: { item?: AutomationItem; subject?: WorkSubject }, action: Identified): MandateAnswer {
    const pending = pendings.get(action.pendingId!);
    const same = pending && sameCall(pending, action) && !pending.used
      && (pending.runId === undefined ? pending.generation === action.generation : pending.runId === deps.runOf(action.threadId, action.generation));
    return same ? settledFor(pending, found) : refuse("unknown-mandate");
  }

  function open(action: Identified, item: AutomationItem, subject: WorkSubject, reason: PendingAction["reason"], runId: string | undefined, page?: PendingAction["page"]): MandateAnswer {
    const at = now(), responsible = item.createdBy!;
    const pending: PendingAction = {
      id: randomUUID(), botId: action.botId, threadId: action.threadId, generation: action.generation, cls: action.cls, tool: action.tool,
      ...(action.server === undefined ? {} : { server: action.server }), ...(action.target === undefined ? {} : { target: action.target }), digest: action.digest,
      subject, responsible, ...(runId === undefined ? {} : { runId }), ...(page ? { page } : {}), reason, state: "waiting", at, expiresAt: at + (current(item).waitMinutes ?? WAIT_MINUTES) * 60_000,
    };
    pendings.add(pending);
    record("mandate-waiting", pending, action.threadId, action.cls, action.tool, reason);
    deps.waiting(responsible, { botId: action.botId, subject, ...(runId === undefined ? {} : { runId }) });
    arm(pending);
    return { kind: "wait", pendingId: pending.id };
  }

  const demandsOf = (pending: PendingAction): readonly string[] => (pending.subject.kind === "demand" ? pending.demands ?? [pending.subject.id] : []);

  /** What a woken bot may do only with a yes: it waits with no end, and the turn goes on without it. `person`: whose yes.
   * One question at a time for a demand, so a yes is for the one that was shown. */
  function askFirst({ ids, held, closed }: DemandWork, action: Identified, person: string, page?: PendingAction["page"]): MandateAnswer {
    const [first] = ids;
    if (first === undefined) return refuse("unknown-mandate");
    for (const one of pendings.all()) if (one.state === "waiting" && demandsOf(one).length && demandsOf(one).every(closed)) close(one, "expired");
    const own = pendings.all().filter((one) => demandsOf(one).some((id) => ids.includes(id)));
    if (action.again && own.some((one) => sameAction(one, action) && wentThrough(one, action, person))) return { kind: "allow" };
    const prior = page ? undefined : own.findLast((one) => !one.page && !one.used && one.state !== "expired" && one.responsible === person && sameAction(one, action));
    if (prior?.state === "allowed") {
      pendings.patch(prior.id, { used: true, told: true });
      passed.set(prior.id, turnKey(action));
      return { kind: "allow" };
    }
    if (prior?.state === "refused") return refuse("said-no");
    // Whoever it waited for is no longer who may answer.
    for (const one of own) if (one.state === "waiting" && one.responsible !== person) close(one, "expired");
    if (!own.some((one) => pendings.get(one.id)?.state === "waiting")) {
      pendings.add({
        id: randomUUID(), botId: action.botId, threadId: action.threadId, generation: action.generation, cls: action.cls, tool: action.tool,
        ...(action.server === undefined ? {} : { server: action.server }), ...(action.target === undefined ? {} : { target: action.target }), digest: action.digest,
        subject: { kind: "demand", id: first }, demands: [...ids], responsible: person, ...(page ? { page } : {}), reason: "asks-first", state: "waiting", at: now(),
      });
      held(ids, person, action.tool, action.target);
    }
    return refuse("asks-first");
  }

  /** The person's authority as it is now, and the bot's level as if they were there. */
  function decideDemand(demand: DemandWork, action: ActionAsk): MandateAnswer {
    if (demand.person === null) { demand.alone(); return refuse("unknown-mandate"); }
    if (!demand.stands()) return refuse("responsible-lacks");
    return action.opensCard || demand.opensCard(action) ? askFirst(demand, identified(action), demand.person) : { kind: "allow" };
  }

  /** What the link releases, under the person who released it: allowed or refused, never a card or a wait. */
  function decideLink(link: LinkWork, action: ActionAsk, runId: string | undefined): MandateAnswer {
    const person = link.responsible;
    const reason: MandateRefusal | null = action.cls === "native" || action.cls === "grant-access" || !link.classes.includes(action.cls) ? "outside-link"
      : !person || !mayAuthorise(person, action.botId) ? "responsible-lacks"
      : action.cls === "send-pay" && deps.botAsksBeforeSending(action.botId) ? "bot-rule" : null;
    if (!reason) return { kind: "allow" };
    record("gate-refused", { subject: link.subject, ...(person ? { responsible: person } : {}), ...(runId === undefined ? {} : { runId }) }, action.threadId, action.cls, action.tool, reason);
    return refuse(reason);
  }

  function decide(action: ActionAsk): MandateAnswer {
    const found = behind(action);
    if (!found) return { kind: "not-unattended" };
    if (action.pendingId !== undefined) return again(found, identified(action));
    const { item, subject } = found;
    const runId = deps.runOf(action.threadId, action.generation);
    if (found.link) return decideLink(found.link, action, runId);
    if (found.demand && !item) return decideDemand(found.demand, action);
    if (!item || !subject) {
      deps.refused(action, runId === undefined ? {} : { runId }, action.cls, action.tool);
      return refuse("unknown-mandate");
    }
    const reason = outside(item, subject, action);
    if (!reason) return { kind: "allow" };
    if (found.demand && item.createdBy && current(item).outside === "wait" && !deps.confined(item.id) && !deps.authority.blocked(subject.kind as never, item)) return askFirst(found.demand, identified(action), item.createdBy);
    // Waiting takes a run that goes on after the answer; without one it is a refusal.
    if (item.createdBy && current(item).outside === "wait" && !deps.confined(item.id) && runId !== undefined && deps.resumable(runId, action.botId, action.threadId)) {
      const call = identified(action);
      // One wait per call and run, however many times it is asked, across a restart too; a no is not asked again.
      const asked = pendings.all().filter((one) => !one.page && one.runId === runId && sameCall(one, call));
      if (action.again && !deps.authority.blocked(subject.kind as never, item) && asked.some((one) => wentThrough(one, call, item.createdBy!))) return { kind: "allow" };
      const prior = asked.findLast((one) => !one.used);
      if (!prior) return open(call, item, subject, reason, runId);
      if (prior.state === "waiting") return { kind: "wait", pendingId: prior.id };
      const settled = settledFor(prior, found);
      // It goes through here: a later turn told to call it again would do it twice.
      if (settled.kind === "allow") {
        pendings.patch(prior.id, { told: true });
        passed.set(prior.id, turnKey(call));
      }
      return settled;
    }
    const about = { subject, ...(item.createdBy ? { responsible: item.createdBy } : {}), ...(runId === undefined ? {} : { runId }) };
    record("mandate-refused", about, action.threadId, action.cls, action.tool, reason);
    deps.refused(action, about, action.cls, action.tool);
    return refuse(reason);
  }

  /** Any failure while deciding refuses. */
  function ask(action: ActionAsk): MandateAnswer {
    try {
      return decide(action);
    } catch (error) {
      console.error("mandate: could not decide", error);
      return refuse("unknown-mandate");
    }
  }

  const answerOf = (pending: PendingAction): SettledAnswer =>
    pending.state === "allowed" ? { kind: "allow" } : refuse(pending.state === "refused" ? pending.reason : "no-answer");

  function close(pending: PendingAction, state: "allowed" | "refused" | "expired"): void {
    clearTimeout(clocks.get(pending.id));
    clocks.delete(pending.id);
    pendings.patch(pending.id, { state });
    if (pending.page) {
      try { pageSettled(pending.page, pending.responsible, state === "allowed"); } catch (error) { console.error("mandate: could not settle a page", error); }
    }
    record("mandate-answered", pending, pending.threadId, pending.cls, pending.tool, state);
    for (const done of waiters.get(pending.id) ?? []) done(answerOf({ ...pending, state }));
    waiters.delete(pending.id);
    if (!pending.page || pending.subject.kind === "demand") for (const heard of listeners) heard({ ...pending, state });
  }

  function arm(pending: PendingAction): void {
    if (clocks.has(pending.id) || pending.expiresAt === undefined) return;
    const clock = setTimeout(() => {
      const still = pendings.get(pending.id);
      if (still?.state === "waiting") close(still, "expired");
    }, Math.max(0, pending.expiresAt - now()));
    clock.unref?.();
    clocks.set(pending.id, clock);
  }
  for (const pending of pendings.all()) if (pending.state === "waiting") arm(pending);

  let pageSettled: (page: NonNullable<PendingAction["page"]>, person: string, allowed: boolean) => void = () => {};
  const mayPublish = (person: string) => has(person, "publish.create");

  /** The automation behind a turn, for a public page. */
  function pageAsk(turn: TurnRef, page: { person: string | undefined; source: string; roots: readonly string[] }): PageAnswer {
    const found = behind(turn);
    if (!found) return { kind: "not-unattended" };
    const outsideFor = (reason: MandateRefusal, wait = false): PageAnswer => ({ kind: "outside", reason, wait });
    const { item, subject } = found;
    if (subject?.kind === "link") return outsideFor("outside-link");
    if (found.demand && !item) {
      const { person, stands } = found.demand;
      return person === null || person !== page.person || !stands() || !mayPublish(person) ? outsideFor("responsible-lacks") : outsideFor("asks-first", true);
    }
    if (!item || !subject) return outsideFor("unknown-mandate");
    const person = item.createdBy;
    if (!person || person !== page.person || !mayPublish(person) || !mayAuthorise(person, turn.botId)
      || deps.authority.blocked(subject.kind as Parameters<MandateDeps["authority"]["blocked"]>[0], item)) return outsideFor("responsible-lacks");
    if (deps.confined(item.id)) return outsideFor("outside-mandate");
    const mandate = current(item);
    // Security: waiting for a link saves the page first, so only an automation that may write gets to wait.
    const wait = mandate.outside === "wait" && !outside(item, subject, { ...turn, cls: "write", tool: PAGE_TOOL });
    if (deps.botAsksBeforeSending(turn.botId)) return outsideFor("bot-rule", wait);
    // Security: the named path as written, never what it points at, so a link put there later reaches nothing.
    const entry = mandate.publicPages?.find((one) => one.bot === turn.botId && page.roots.some((root) => resolve(root, one.source) === page.source));
    return entry ? { kind: "allow", automation: item.id, days: entry.days } : outsideFor("outside-mandate", wait);
  }

  function peerBehind(turn: TurnRef): ReturnType<typeof behind> {
    const id = deps.externalAgentOf?.(turn);
    if (id === undefined) return behind(turn);
    const item = deps.authority.item(id), subject = item && deps.authority.subjectOf(id);
    return item && subject ? { item, subject } : {};
  }

  /** Why the automation behind this turn may not ask `to`; null when it may, "person" when a person asked. */
  function peerOutcome(turn: TurnRef, to: AskedPeer): MandateRefusal | "person" | null {
    const found = peerBehind(turn);
    if (!found) return "person";
    const { item, subject } = found;
    // Security: a turn that serves a link never asks on.
    if (subject?.kind === "link") return "outside-link";
    if (!item || !subject) return "unknown-mandate";
    const person = item.createdBy;
    if (!person || deps.authority.blocked(subject.kind as Parameters<MandateDeps["authority"]["blocked"]>[0], item)) return "responsible-lacks";
    if (deps.confined(item.id)) return "outside-mandate";
    if (!current(item).mayAsk?.some((one) => one.kind === "bot" && one.id === to.id)) return "outside-mandate";
    return mayAuthorise(person, turn.botId) ? null : "responsible-lacks";
  }

  /** What the acompanhamento keeps of one request to another agent: its name, never what was asked. */
  function peerLine(turn: TurnRef, to: AskedPeer, type: "peer-asked" | "mandate-refused", reason?: MandateRefusal) {
    const { item, subject } = peerBehind(turn) ?? {};
    if (!subject) return null;
    const runId = deps.runOf(turn.threadId, turn.generation);
    const about = { subject, ...(item?.createdBy ? { responsible: item.createdBy } : {}), ...(runId === undefined ? {} : { runId }) };
    deps.log.record({
      at: now(), type, subject, threadId: turn.threadId, tool: "coordinate_bots", source: to.name ?? to.id, needsAttention: type === "mandate-refused",
      ...(about.responsible ? { responsible: about.responsible } : {}), ...(about.runId ? { runId: about.runId } : {}), ...(reason ? { reason } : {}),
      ...(reason === "outside-mandate" && to.link ? { link: to.link } : {}),
    });
    return about;
  }

  /** Throws what `give` would, and changes nothing. */
  function check(id: string, asked: Mandate, by: MandateAuthor) {
    const mandate = mandateSchema.parse(asked);
    const item = deps.authority.item(id), subject = item && deps.authority.subjectOf(id);
    if (!item || !subject || item.createdBy !== by.person) throw forbidden("Only the person responsible for this automation gives its mandate.");
    if (deps.standing?.(id)) throw forbidden("What a channel lets whoever is unknown ask for is set with the channel.");
    // Security (ADR 0021, amendment of 2026-12-28): writing first to people outside is given and widened on the screen alone.
    if (!writesNoMore(mandate.writeOutside, current(item).writeOutside)) {
      if (!by.screen) throw unwritten("serverError.mandate.writeOutsideWeb");
      const { source } = mandate.writeOutside!;
      // A tool's number is proved only where its answer goes through the server, a connected app, and only an event's run keeps
      // an event: any other would never send.
      if (source.kind === "tool") {
        if (source.server !== "composio") throw unwritten("serverError.mandate.writeOutsideToolLater");
        if (!TOOL_SOURCED.has(subject.kind)) throw unwritten("serverError.mandate.writeOutsideEventOnly");
      } else {
        if (!EVENT_STARTED.has(subject.kind)) throw unwritten("serverError.mandate.writeOutsideEventOnly");
        if (subject.kind !== "channel" && !sourcePath(source.field)) throw unwritten("serverError.mandate.writeOutsideFieldPath");
      }
    }
    // Security: a save from the screen names only a tool the screen was given for this automation, also one that stays.
    const named = mandate.writeOutside?.source;
    if (by.screen && named?.kind === "tool" && !by.sourceTools?.includes(named.tool)) throw unwritten("serverError.mandate.writeOutsideToolGone");
    const bots = item.botIds ?? [item.botId];
    // Security: a new name is one the screen offers, so nobody names an agent they have not been shown.
    const known = new Set([...(current(item).mayAsk ?? []).map((one) => `${one.kind}/${one.id}`), ...(deps.peersOf?.(bots) ?? []).map((one) => `bot/${one.id}`)]);
    if (mandate.mayAsk?.some((one) => !known.has(`${one.kind}/${one.id}`))) throw forbidden("Only an agent this bot has a link to can be named.");
    if (by.unattended) {
      if (!narrows(mandate, current(item))) throw forbidden("Work nobody is watching can't widen a mandate.");
    } else {
      // Asking another agent alone is acting alone, as a class is.
      const classes = mandate.classes.length > 0 || Boolean(mandate.writeOutside) || Boolean(mandate.mayAsk?.length) || mandate.overrides?.some((one) => one.cls === "read");
      if (classes && !bots.every((botId) => mayAuthorise(by.person, botId))) throw forbidden("Letting this run alone needs the bots.trust permission, or that the bot is your own agent.");
      if (mandate.native === "free" && !bots.every((botId) => mayFree(by.person, botId))) throw forbidden("Commands, files and the browser alone need the bots.trust permission.");
      for (const page of mandate.publicPages ?? []) {
        if (!bots.includes(page.bot)) throw forbidden("A public page is of a bot this automation runs.");
        if (!mayPublish(by.person) || !mayAuthorise(by.person, page.bot)) throw forbidden("A public page needs the permission to publish pages, and to let this run alone.");
      }
    }
    return { mandate, subject };
  }

  return {
    unattended,
    ask,
    /** Whether this turn's automation was given access beforehand; false when a person asked for the turn, and when it
     * cannot be told. Records nothing and asks nobody: what it does not give is left out, not waited for (2026-12-27-89). */
    givesAccess(turn: TurnRef, tool: string): boolean {
      try {
        const { item, subject } = behind(turn) ?? {};
        return Boolean(item && subject && !outside(item, subject, { ...turn, cls: "grant-access", tool }));
      } catch {
        return false;
      }
    },
    /** Whether commands, files and the browser are free to this turn's automation; null when a person asked for it.
     * Records nothing: a turn's level is chosen with it, before anything is asked. */
    nativeFree(turn: TurnRef): boolean | null {
      const found = behind(turn);
      if (!found) return null;
      const { item, subject, demand } = found;
      // The engine runs at the bot's level, as with the person there.
      if (demand && !item) return demand.person !== null && demand.stands() ? null : false;
      return Boolean(item && subject && subject.kind !== "link" && !outside(item, subject, { ...turn, cls: "native", tool: "native" }));
    },
    /** Whether this automation may do such a thing alone with this bot, as things stand. For what a turn is told
     * beforehand: it records nothing, and the gate still decides each call. */
    mayAlone(id: string, botId: string, cls: ActionClass, tool: string): boolean {
      try {
        const item = deps.authority.item(id), subject = item && deps.authority.subjectOf(id);
        return Boolean(item && subject && !outside(item, subject, { botId, threadId: "", generation: "", cls, tool }));
      } catch {
        return false;
      }
    },
    /** This call had a no, or no answer in time, in this run: what it acts on, in short. Decides and spends nothing. */
    turnedDown(action: ActionAsk): string | null {
      const { item, subject, demand } = behind(action) ?? {}, runId = deps.runOf(action.threadId, action.generation);
      if (!item || !subject || demand || runId === undefined || !outside(item, subject, action)) return null;
      const call = identified(action), prior = pendings.all().findLast((one) => !one.page && one.runId === runId && sameCall(one, call) && !one.used);
      return prior?.state === "refused" || prior?.state === "expired" ? prior.target ?? "" : null;
    },
    onSettled(heard: (settled: PendingAction) => void): void { listeners.push(heard); },
    /** Whether this run still waits: for an answer, or for its bot to hear one. A public page's wait holds no run. */
    holds: (runId: string): boolean => pendings.all().some((one) => !one.page && one.runId === runId && !one.told),
    told: (pendingId: string): void => pendings.patch(pendingId, { told: true }),
    /** The run ended with the question still open: nobody's answer can do anything now. */
    drop(pendingId: string): void {
      const pending = pendings.get(pendingId);
      if (pending?.state === "waiting") close(pending, "expired");
      pendings.patch(pendingId, { told: true });
    },
    settled(pendingId: string): Promise<SettledAnswer> {
      const pending = pendings.get(pendingId);
      if (!pending) return Promise.resolve(refuse("unknown-mandate"));
      if (pending.state !== "waiting") return Promise.resolve(answerOf(pending));
      return new Promise((resolve) => { waiters.set(pendingId, [...(waiters.get(pendingId) ?? []), resolve]); });
    },
    /** The responsible's yes or no. False when it is not theirs, already answered or past its time. */
    answer(pendingId: string, allow: boolean, person: string): boolean {
      const pending = pendings.get(pendingId);
      if (!pending || pending.state !== "waiting" || pending.responsible !== person) return false;
      if (pending.expiresAt !== undefined && now() >= pending.expiresAt) {
        close(pending, "expired");
        return false;
      }
      close(pending, allow ? "allowed" : "refused");
      return true;
    },
    pendings: (): readonly PendingAction[] => pendings.all(),
    get(id: string): Mandate | undefined {
      const item = deps.authority.item(id);
      return item && mandates.get(id)?.by === item.createdBy ? mandates.get(id)!.mandate : undefined;
    },
    /** The responsible sets the mandate. A turn nobody watches may only narrow it; the card a widening by conversation asks
     * for is host/mandate-tool.ts's. */
    give(id: string, asked: Mandate, by: MandateAuthor): void {
      const { mandate, subject } = check(id, asked, by);
      mandates.set(id, { mandate, by: by.person });
      deps.audit({
        actor: deps.personId(by.person) ?? "system", event: "agents.mandate-changed",
        details: { automation: id, kind: subject.kind, classes: mandate.classes.join(","), native: mandate.native, outside: mandate.outside, ...(mandate.writeOutside?.agreed && { writeOutsideAgreed: true }), ...(mandate.writeOutside && { writeOutsidePerDay: mandate.writeOutside.perDay }) },
      });
    },
    check: (id: string, asked: Mandate, by: MandateAuthor): void => void check(id, asked, by),
    /** What the automation's responsible may give it now, for the screen. */
    able(id: string): { classes: boolean; native: boolean; botAsksFirst: boolean; wait: boolean; pages: boolean; writeOutside: ("event" | "tool")[]; writeOutsideDeclares: boolean; peers?: { id: string; name: string }[] } {
      const item = deps.authority.item(id), person = item?.createdBy;
      const bots = item ? item.botIds ?? [item.botId] : [];
      // What it may name, and what it already names though the link is gone.
      const peers = new Map((deps.peersOf?.(bots) ?? []).map((one) => [one.id, one.name]));
      for (const one of (item && current(item).mayAsk) ?? []) if (one.kind === "bot" && !peers.has(one.id)) peers.set(one.id, deps.botName?.(one.id) ?? one.id);
      return {
        ...(peers.size ? { peers: [...peers].map(([id, name]) => ({ id, name })) } : {}),
        classes: Boolean(person) && bots.every((botId) => mayAuthorise(person!, botId)),
        native: Boolean(person) && bots.every((botId) => mayFree(person!, botId)),
        botAsksFirst: bots.some((botId) => deps.botAsksBeforeSending(botId)),
        // An agent from outside and a messenger's contact have no run of ours to go on after an answer: what would wait is refused.
        wait: !["external-agent", "messenger"].includes(deps.authority.subjectOf(id)?.kind ?? ""),
        pages: Boolean(person && item) && mayPublish(person!) && mayAuthorise(person!, item!.botId),
        // For the screen to offer it; `check` refuses it on its own.
        writeOutside: writeSources(deps.authority.subjectOf(id)?.kind),
        // Whether the screen asks who authorises to declare that the people agreed.
        writeOutsideDeclares: Boolean(person) && writeSources(deps.authority.subjectOf(id)?.kind).length > 0 && bots.some((botId) => deps.takesTemplates?.(botId, person!, id) ?? false),
      };
    },
    /** The automation was deleted or changed hands. */
    forget(id: string): void { mandates.remove(id); },
    /** Channel ids are random and never given twice, so a channel deleted leaves only an orphan, dropped as the server starts. */
    sweep(): void {
      for (const id of mandates.ids()) if (id.startsWith("ch_") && !deps.authority.item(id)) mandates.remove(id);
    },
    /** Whether an automation may ask `to` through a link (2026-12-13-14 L8). The link itself is reach's to check. Records nothing. */
    askPeer(turn: TurnRef, to: AskedPeer): MandateAnswer {
      const outcome = peerOutcome(turn, to);
      return outcome === "person" ? { kind: "not-unattended" } : outcome ? refuse(outcome) : { kind: "allow" };
    },
    /** An automation's request to another agent did not leave: recorded, and its responsible told once per run, or per demand it was woken for, and reason. */
    peerRefused(turn: TurnRef, to: AskedPeer, linked: boolean): void {
      const outcome = peerOutcome(turn, to);
      if (outcome === "person") return;
      const reason = linked ? outcome ?? "outside-link" : "outside-link";
      const about = peerLine(turn, to, "mandate-refused", reason), woken = behind(turn)?.demand;
      const once = woken && about?.subject ? wokenKeys(woken.ids, about.subject) : [about?.runId ?? `${turn.threadId}/${turn.generation}`];
      if (!about?.responsible || !about.subject || !deps.log.claimAny(once.map((key) => `peer:${key}:${reason}`))) return;
      deps.peerRefused?.(about.responsible, { botId: turn.botId, subject: about.subject, ...(about.runId ? { runId: about.runId } : {}), peer: to.name ?? to.id, reason });
    },
    peerAsked(turn: TurnRef, to: AskedPeer): void {
      if (peerOutcome(turn, to) !== "person") peerLine(turn, to, "peer-asked");
    },
    /** Publishing or updating one public page with nobody watching (ADR 0026). `source` is the file or folder as the
     * server resolved it, `roots` the bot's folders, resolved too. */
    askPage: pageAsk,
    pageRefused(turn: TurnRef, reason: MandateRefusal): void {
      const about = unattended(turn);
      if (about) record("mandate-refused", about, turn.threadId, "send-pay", PAGE_TOOL, reason);
    },
    /** An automation's first word to someone outside did not leave by what authorises it: once in each run. */
    writeRefused(turn: TurnRef, why?: "no-country" | "invalid-number" | "no-consent"): void {
      const about = unattended(turn);
      if (about && deps.log.claimAny([`write:${about.runId ?? `${turn.threadId}/${turn.generation}`}`])) record("mandate-refused", about, turn.threadId, "send-pay", "write_first", why === "no-country" ? "no-country-code" : why ?? "outside-mandate");
    },
    /** A page went public, or its public copy changed, under the mandate. */
    pagePublished(turn: TurnRef): void {
      const about = unattended(turn);
      if (!about?.subject) return;
      deps.log.record({
        at: now(), type: "data-egress", subject: about.subject, threadId: turn.threadId, cls: "send-pay", tool: PAGE_TOOL, needsAttention: false,
        ...(about.responsible ? { responsible: about.responsible } : {}), ...(about.runId ? { runId: about.runId } : {}),
      });
    },
    /** Whether this page already waits for its person, so a later run does not change the copy they will see. */
    pageWaits: (pageId: string): boolean => pendings.all().some((one) => one.state === "waiting" && one.page?.pageId === pageId),
    waitForPage(turn: TurnRef, page: NonNullable<PendingAction["page"]>, title: string, reason: MandateRefusal): void {
      const found = behind(turn), asked = { ...turn, cls: "send-pay" as const, tool: PAGE_TOOL, target: title };
      if (found?.demand && (found.item ? found.item.createdBy : found.demand.person)) return void askFirst(found.demand, identified(asked), (found.item ? found.item.createdBy : found.demand.person)!, page);
      if (!found?.item?.createdBy || !found.subject) return;
      const kept = reason === "bot-rule" || reason === "responsible-lacks" ? reason : "outside-mandate";
      open(identified(asked), found.item, found.subject, kept, deps.runOf(turn.threadId, turn.generation), page);
    },
    onPageSettled(settle: typeof pageSettled): void {
      pageSettled = settle;
      // A no or an expiry that came before this was set still drops its copy.
      for (const one of pendings.all()) if (one.page && (one.state === "refused" || one.state === "expired")) settle(one.page, one.responsible, false);
    },
    registerLinkSource(source: LinkSource): void { linkOf = source; },
    registerDemandSource(source: DemandSource): void { demandOf = source; },

    /** The classes the automation behind this turn may use; null when no automation is behind it. */
    originClasses(threadId: string, generation: string): readonly ActionClass[] | null {
      if (!deps.turns.byAutomation(threadId, generation)) return null;
      const id = deps.turns.automationOf(threadId, generation);
      const item = id === undefined ? undefined : deps.authority.item(id);
      return item && !deps.confined(item.id) ? current(item).classes : [];
    },
  };
}

export type MandateHost = ReturnType<typeof createMandate>;