// The one place that says whether an action with nobody watching may run (ADR 0021, "Contrato para as portas"): the
// responsible's permissions now, the bot's owner and rules, and the mandate given beforehand. Gates ask here and record
// nothing about the mandate themselves.
// Security invariants: it only narrows; no permission is saved; anything it cannot decide is a refusal.
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import type { ActionClass } from "../../shared/action-class.ts";
import { mandateSchema, type ActionAsk, type Mandate, type MandateAnswer, type PageAnswer, type MandateRefusal, type SettledAnswer, type TurnRef, type UnattendedTurn, type WorkSubject } from "../../shared/mandate.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { AuditEntry } from "../identity/audit.ts";
import { DRAFT_TOOL } from "../read-and-draft.ts";
import type { AutomationAuthority, AutomationItem } from "./automation-authority.ts";
import type { AutomationLog, WorkEvent } from "./automation-log.ts";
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
  "unknown-mandate": "Nobody is watching this work and there is no authorisation for it, so it was not done. Go on with what you can.",
};
const refuse = (reason: MandateRefusal): Extract<MandateAnswer, { kind: "refuse" }> => ({ kind: "refuse", reason, message: MESSAGES[reason] });
const forbidden = (message: string): Error => Object.assign(new Error(message), { status: 403 });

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

/** Whether `next` lets the automation do nothing that `was` did not. */
export function narrows(next: Mandate, was: Mandate): boolean {
  const within = <T>(some: readonly T[] | undefined, all: readonly T[] | undefined) => (some ?? []).every((one) => all?.some((other) => JSON.stringify(other) === JSON.stringify(one)));
  return within(next.classes, was.classes) && within(next.mayAsk, was.mayAsk) && within(next.overrides, was.overrides) && within(next.publicPages, was.publicPages)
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
  let linkOf: LinkSource | undefined;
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
    const given = mandates.get(item.id);
    return given && given.by === item.createdBy ? given.mandate : NOTHING;
  }

  function behind(turn: TurnRef): { item?: AutomationItem; subject?: WorkSubject; link?: LinkWork } | null {
    const link = linkOf?.(turn);
    if (link) return { subject: link.subject, link };
    if (deps.turns.byAutomation(turn.threadId, turn.generation)) {
      const id = deps.turns.automationOf(turn.threadId, turn.generation);
      const item = id === undefined ? undefined : deps.authority.item(id);
      const subject = item && deps.authority.subjectOf(item.id);
      return item && subject ? { item, subject } : {};
    }
    if (deps.turns.askersOf(turn.threadId, turn.generation).length) return null;
    const runId = deps.runOf(turn.threadId, turn.generation);
    if (runId !== undefined && deps.waitSetByPerson(runId)) return null;
    return deps.botApiThread(turn.threadId) ? null : {};
  }

  function unattended(turn: TurnRef): UnattendedTurn | null {
    const found = behind(turn);
    if (!found) return null;
    const { item, subject } = found;
    const runId = deps.runOf(turn.threadId, turn.generation);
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
    if (!about.subject) return;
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
  const sameCall = (pending: PendingAction, action: Identified): boolean => pending.botId === action.botId && pending.cls === action.cls && pending.tool === action.tool
    && pending.server === action.server && pending.target === action.target && pending.digest === action.digest && pending.threadId === action.threadId;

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
    if (!item || !subject) {
      deps.refused(action, runId === undefined ? {} : { runId }, action.cls, action.tool);
      return refuse("unknown-mandate");
    }
    const reason = outside(item, subject, action);
    if (!reason) return { kind: "allow" };
    // Waiting takes a run that goes on after the answer; without one it is a refusal.
    if (item.createdBy && current(item).outside === "wait" && !deps.confined(item.id) && runId !== undefined && deps.resumable(runId, action.botId, action.threadId)) {
      const call = identified(action);
      // One wait per call and run, however many times it is asked, across a restart too; a no is not asked again.
      const prior = pendings.all().findLast((one) => !one.page && one.runId === runId && sameCall(one, call) && !one.used);
      if (!prior) return open(call, item, subject, reason, runId);
      if (prior.state === "waiting") return { kind: "wait", pendingId: prior.id };
      const settled = settledFor(prior, found);
      // It goes through here: a later turn told to call it again would do it twice.
      if (settled.kind === "allow") pendings.patch(prior.id, { told: true });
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
    if (!pending.page) for (const heard of listeners) heard({ ...pending, state });
  }

  function arm(pending: PendingAction): void {
    if (clocks.has(pending.id)) return;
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
  function check(id: string, asked: Mandate, by: { person: string; unattended: boolean }) {
    const mandate = mandateSchema.parse(asked);
    const item = deps.authority.item(id), subject = item && deps.authority.subjectOf(id);
    if (!item || !subject || item.createdBy !== by.person) throw forbidden("Only the person responsible for this automation gives its mandate.");
    const bots = item.botIds ?? [item.botId];
    // Security: a new name is one the screen offers, so nobody names an agent they have not been shown.
    const known = new Set([...(current(item).mayAsk ?? []).map((one) => `${one.kind}/${one.id}`), ...(deps.peersOf?.(bots) ?? []).map((one) => `bot/${one.id}`)]);
    if (mandate.mayAsk?.some((one) => !known.has(`${one.kind}/${one.id}`))) throw forbidden("Only an agent this bot has a link to can be named.");
    if (by.unattended) {
      if (!narrows(mandate, current(item))) throw forbidden("Work nobody is watching can't widen a mandate.");
    } else {
      // Asking another agent alone is acting alone, as a class is.
      const classes = mandate.classes.length > 0 || Boolean(mandate.mayAsk?.length) || mandate.overrides?.some((one) => one.cls === "read");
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
    /** Whether commands, files and the browser are free to this turn's automation; null when a person asked for it.
     * Records nothing: a turn's level is chosen with it, before anything is asked. */
    nativeFree(turn: TurnRef): boolean | null {
      const found = behind(turn);
      if (!found) return null;
      const { item, subject } = found;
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
      if (now() >= pending.expiresAt) {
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
    give(id: string, asked: Mandate, by: { person: string; unattended: boolean }): void {
      const { mandate, subject } = check(id, asked, by);
      mandates.set(id, { mandate, by: by.person });
      deps.audit({
        actor: deps.personId(by.person) ?? "system", event: "agents.mandate-changed",
        details: { automation: id, kind: subject.kind, classes: mandate.classes.join(","), native: mandate.native, outside: mandate.outside },
      });
    },
    check: (id: string, asked: Mandate, by: { person: string; unattended: boolean }): void => void check(id, asked, by),
    /** What the automation's responsible may give it now, for the screen. */
    able(id: string): { classes: boolean; native: boolean; botAsksFirst: boolean; wait: boolean; pages: boolean; peers?: { id: string; name: string }[] } {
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
        // An agent from outside has no run of ours to go on after an answer: what would wait is refused.
        wait: deps.authority.subjectOf(id)?.kind !== "external-agent",
        pages: Boolean(person && item) && mayPublish(person!) && mayAuthorise(person!, item!.botId),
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
    /** An automation's request to another agent did not leave: recorded, and its responsible told once per run and reason. */
    peerRefused(turn: TurnRef, to: AskedPeer, linked: boolean): void {
      const outcome = peerOutcome(turn, to);
      if (outcome === "person") return;
      const reason = linked ? outcome ?? "outside-link" : "outside-link";
      const about = peerLine(turn, to, "mandate-refused", reason);
      if (!about?.responsible || !about.subject || !deps.log.claimNotice(`peer:${about.runId ?? `${turn.threadId}/${turn.generation}`}:${reason}`)) return;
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
      const found = behind(turn);
      if (!found?.item?.createdBy || !found.subject) return;
      const kept = reason === "bot-rule" || reason === "responsible-lacks" ? reason : "outside-mandate";
      open(identified({ ...turn, cls: "send-pay", tool: PAGE_TOOL, target: title }), found.item, found.subject, kept, deps.runOf(turn.threadId, turn.generation), page);
    },
    onPageSettled(settle: typeof pageSettled): void {
      pageSettled = settle;
      // A no or an expiry that came before this was set still drops its copy.
      for (const one of pendings.all()) if (one.page && (one.state === "refused" || one.state === "expired")) settle(one.page, one.responsible, false);
    },
    registerLinkSource(source: LinkSource): void { linkOf = source; },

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