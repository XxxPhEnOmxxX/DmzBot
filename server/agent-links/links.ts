// The operations on the links between agents: ask, accept, approve, change, pause, resume and undo. Each takes the person
// present in the turn (null when there is none, and then nothing is written), applies the rules and records it.
import { randomUUID } from "node:crypto";

import { linkEndSchema, linkTermsSchema, type AgentLink, type LinkEnd, type LinkPolicy, type LinkTerms, type LinkTermsInput } from "../../shared/agent-link.ts";
import type { AuditEventName } from "../../shared/identity/audit-events.ts";
import type { AgentLinkStore } from "../identity/agent-links.ts";
import type { OperationPath } from "../studio/operations.ts";
import { linkChange } from "./history.ts";
import { allowedBetween, controls, grants, isGoverned, linkStatus, lostGrant, onlyNarrows, ownerOf, sameDirection, stillReads, type LinkFacts } from "./policy.ts";

export type LinkRefusal =
  | "no-person" | "invalid" | "group-asks-only" | "unknown" | "not-yours" | "not-held" | "inactive" | "policy"
  | "exists" | "not-pending" | "not-paused" | "ended" | "personal-only" | "administration" | "no-reader";
export type LinkResult = { ok: true; link: AgentLink } | { ok: false; reason: LinkRefusal };

const no = (reason: LinkRefusal) => ({ ok: false as const, reason });

/** `via`: by which way what is done here is kept in the history; left out, whoever calls keeps it. */
export function agentLinks(deps: { store: AgentLinkStore; facts: LinkFacts; now?: () => number; newId?: () => string; via?: OperationPath }) {
  const { store, facts } = deps;
  const clock = deps.now ?? Date.now;

  const record = (actor: string, event: AuditEventName, link: AgentLink, now: number) =>
    store.audit({ actor, event, target: link.id, details: { fromKind: link.from.kind, fromId: link.from.id, toKind: link.to.kind, toId: link.to.id } }, now);

  const needsAdmin = (link: Pick<AgentLink, "from" | "to">) => store.policy() === "admin" && isGoverned(facts, link.from, link.to);
  const forbidden = (link: Pick<AgentLink, "from" | "to">) => store.policy() === "nobody" && isGoverned(facts, link.from, link.to);
  const beyond = (link: Pick<AgentLink, "from" | "to">, terms: LinkTerms): boolean => {
    const may = allowedBetween(facts, link.from, link.to);
    return !terms.can.every((ability) => may.can.includes(ability)) || (!may.releases && Object.keys(terms.released).length > 0);
  };
  const stateOf = (link: AgentLink): AgentLink["state"] => (link.grantedBy !== null && !(needsAdmin(link) && link.adminBy === null) ? "active" : "pending");

  /** Who would read the answering conversation of a link of the administration: the owner of who answers, or, of a group,
   * someone responsible for it. Never who made it (ADR 0038, item 2). */
  const readerOf = (to: LinkEnd, ...never: (string | null)[]): string | null =>
    to.kind === "group" ? facts.responsiblesOf(to.id).find((one) => !never.includes(one)) ?? null : ownerOf(facts, to);

  const termsFrom = (input: LinkTermsInput, now: number): LinkTerms | null => {
    const parsed = linkTermsSchema.safeParse(input);
    if (!parsed.success) return null;
    return parsed.data.expiresAt !== null && parsed.data.expiresAt <= now ? null : parsed.data;
  };
  const termsOf = ({ can, mode, released, maxRounds, expiresAt }: AgentLink): LinkTerms => ({ can, mode, released, maxRounds, expiresAt });

  /** Over by itself, not by a person's choice: the row stays, ended. */
  const retire = (link: AgentLink, now: number): AgentLink => {
    const gone: AgentLink = { ...link, state: "ended", endedAt: now, updatedAt: now };
    store.save(gone);
    record("system", "agents.link-ended", gone, now);
    return gone;
  };

  /** Runs `act` on a living link, inside the write transaction. */
  const onLink = (actor: string | null, id: string, act: (link: AgentLink, person: string, now: number) => LinkResult): LinkResult => {
    if (actor === null) return no("no-person");
    return store.transaction(() => {
      const link = store.get(id);
      if (!link) return no("unknown");
      if (link.state === "ended") return no("ended");
      return act(link, actor, clock());
    });
  };

  const write = (link: AgentLink, actor: string, event: AuditEventName, now: number): LinkResult => {
    const saved = { ...link, updatedAt: now };
    const before = deps.via && store.get(link.id);
    store.save(saved);
    if (before) store.keepChange(actor, deps.via!, linkChange(before, saved));
    record(actor, event, saved, now);
    return { ok: true, link: saved };
  };

  /** A link of the administration is the administrators' alone, and lets nothing of anyone's out (ADR 0038, items 3 to 5).
   * Who changes it, or takes it over, answers for it from then on; who reads it stays. */
  const changeAdministered = (link: AgentLink, person: string, now: number, over: Partial<LinkTermsInput>): LinkResult => {
    if (!facts.isAdmin(person)) return no("administration");
    const terms = termsFrom({ ...termsOf(link), ...over }, now);
    if (!terms) return no("invalid");
    if (terms.mode !== "requester" || Object.keys(terms.released).length > 0) return no("administration");
    const next: AgentLink = { ...link, ...terms };
    if (onlyNarrows(link, next)) return write(next, person, "agents.link-changed", now);
    if (forbidden(link)) return no("policy");
    if (beyond(link, terms)) return no("personal-only");
    return write({ ...next, grantedBy: person, grantedAt: now, adminBy: person, adminAt: now, madeBy: person }, person, "agents.link-changed", now);
  };
  const takeOver = (link: AgentLink, person: string, now: number, over: Partial<LinkTermsInput>): LinkResult => {
    if (!facts.isAdmin(person)) return no("administration");
    if (!lostGrant(link, facts)) return no("not-pending");
    if (forbidden(link)) return no("policy");
    const terms = termsFrom({ ...termsOf(link), ...over }, now);
    if (!terms || terms.mode !== "requester" || Object.keys(terms.released).length > 0) return no("invalid");
    if (beyond(link, terms)) return no("personal-only");
    const readerId = stillReads(link, facts) ? link.readerId : readerOf(link.to, link.requestedBy, link.madeBy, person);
    if (readerId === null) return no("no-reader");
    return write({ ...link, ...terms, grantedBy: person, grantedAt: now, adminBy: person, adminAt: now, madeBy: person, readerId }, person, "agents.link-accepted", now);
  };

  return {
    /** `administration`: an administrator links two ends on the screen (ADR 0038). It counts only when who is asked is not
     * theirs to grant; asking for it is never implied by being one. */
    request(actor: string | null, input: { from: LinkEnd; to: LinkEnd; pairId?: string; administration?: boolean } & LinkTermsInput): LinkResult {
      if (actor === null) return no("no-person");
      const { from: asking, to: answering, pairId = null, administration = false, ...rest } = input;
      const from = linkEndSchema.safeParse(asking);
      const to = linkEndSchema.safeParse(answering);
      const now = clock();
      const terms = termsFrom(rest, now);
      if (!from.success || !to.success || !terms) return no("invalid");
      const ends = { from: from.data, to: to.data };
      if (sameDirection({ ...ends, to: ends.from } as AgentLink, ends.from, ends.to)) return no("invalid");
      // Its responsible would otherwise be granting other people's own agents (ADR 0023, item 2.1).
      if (ends.to.kind === "group" && ends.to.scope === "people") return no("group-asks-only");
      return store.transaction(() => {
        // Of a group asked through the administration, a permission does not stand for the responsibility: it would read.
        const granting = administration && ends.to.kind === "group" ? facts.answersFor(actor, ends.to.id) : grants(facts, actor, ends.to);
        const administering = administration && !granting;
        // A group is asked this way only by another group's bots: what is read of that link is its responsibles' alone.
        if (administering && (!facts.isAdmin(actor) || (ends.to.kind === "group" && !(ends.from.kind === "group" && ends.from.scope !== "people")))) return no("not-yours");
        const reader = administering ? readerOf(ends.to, actor) : null;
        if (administering && reader === null) return no(ends.to.kind === "group" ? "no-reader" : "not-yours");
        if (!granting && !administering && !controls(facts, actor, ends.from)) return no("not-yours");
        const owners = [ownerOf(facts, ends.from), ownerOf(facts, ends.to)];
        if (owners.some((owner) => owner !== null && !facts.personActive(owner))) return no("inactive");
        if (forbidden(ends)) return no("policy");
        if (beyond(ends, terms)) return no("personal-only");
        if (reader !== null && (terms.mode !== "requester" || Object.keys(terms.released).length > 0)) return no("administration");
        if (granting && !facts.holds(actor, terms.released)) return no("not-held");
        for (const old of store.list(ends.from)) {
          if (old.state === "ended" || !sameDirection(old, ends.from, ends.to)) continue;
          if (linkStatus(old, facts, store.policy(), now).status !== "expired") return no("exists");
          retire(old, now);
        }
        const link: AgentLink = {
          id: deps.newId?.() ?? randomUUID(), pairId, ...ends, ...terms, state: "pending", requestedBy: actor,
          grantedBy: granting || reader !== null ? actor : null, grantedAt: granting || reader !== null ? now : null,
          // Making it is the admin's yes too, should the installation come to ask for one.
          adminBy: reader !== null ? actor : null, adminAt: reader !== null ? now : null,
          ...(reader !== null ? { origin: "administration" as const, madeBy: actor, readerId: reader } : { origin: "agreed" as const, madeBy: null, readerId: null }),
          fromPausedBy: null, toPausedBy: null, endedBy: null, endedAt: null, createdAt: now, updatedAt: now,
        };
        link.state = stateOf(link);
        store.insert(link);
        if (deps.via) store.keepChange(actor, deps.via, linkChange(null, link));
        record(actor, "agents.link-created", link, now);
        return { ok: true, link };
      });
    },

    /** The owner of who answers says yes, and may set other terms than were asked. On a link whose grantor lost the
     * authority, another who may grant takes it over: a new grant, that keeps nothing the former one released. */
    accept: (actor: string | null, id: string, over: Partial<LinkTermsInput> = {}): LinkResult => onLink(actor, id, (link, person, now) => {
      if (link.origin === "administration") return takeOver(link, person, now, over);
      if (!grants(facts, person, link.to)) return no("not-yours");
      const takeover = lostGrant(link, facts);
      if (link.grantedBy !== null && !takeover) return no("not-pending");
      if (link.grantedBy === null && !facts.personActive(link.requestedBy)) return no("inactive");
      if (forbidden(link)) return no("policy");
      const terms = termsFrom({ ...termsOf(link), ...(takeover ? { mode: "requester" as const, released: {} } : {}), ...over }, now);
      if (!terms) return no("invalid");
      if (beyond(link, terms)) return no("personal-only");
      if (!facts.holds(person, terms.released)) return no("not-held");
      const next: AgentLink = { ...link, ...terms, grantedBy: person, grantedAt: now, ...(takeover ? { adminBy: null, adminAt: null } : {}) };
      return write({ ...next, state: stateOf(next) }, person, "agents.link-accepted", now);
    }),

    /** The admin's yes, where the installation asks for it besides the owner's. */
    approve: (actor: string | null, id: string): LinkResult => onLink(actor, id, (link, person, now) => {
      if (!facts.isAdmin(person)) return no("not-yours");
      if (!needsAdmin(link) || link.adminBy !== null) return no("not-pending");
      const next: AgentLink = { ...link, adminBy: person, adminAt: now };
      return write({ ...next, state: stateOf(next) }, person, "agents.link-approved", now);
    }),

    /** Narrowing is either side's, at once. Anything else is the granting side's, and the admin looks again. On a link
     * whose grantor lost the authority, another who widens it starts from nothing that one released, as in `accept`. */
    change: (actor: string | null, id: string, over: Partial<LinkTermsInput>): LinkResult => onLink(actor, id, (link, person, now) => {
      if (link.origin === "administration") return changeAdministered(link, person, now, over);
      const granting = grants(facts, person, link.to);
      if (!granting && !controls(facts, person, link.from)) return no("not-yours");
      let terms = termsFrom({ ...termsOf(link), ...over }, now);
      if (!terms) return no("invalid");
      let next: AgentLink = { ...link, ...terms };
      if (!onlyNarrows(link, next)) {
        if (link.grantedBy !== person && lostGrant(link, facts)) {
          terms = termsFrom({ ...termsOf(link), mode: "requester", released: {}, ...over }, now);
          if (!terms) return no("invalid");
          next = { ...link, ...terms };
        }
        if (!granting) return no("not-yours");
        if (forbidden(link)) return no("policy");
        if (beyond(link, terms)) return no("personal-only");
        if (!facts.holds(person, terms.released)) return no("not-held");
        if (link.grantedBy !== null) next = { ...next, grantedBy: person, grantedAt: now, adminBy: null, adminAt: null };
        next.state = stateOf(next);
      }
      return write(next, person, "agents.link-changed", now);
    }),

    pause: (actor: string | null, id: string): LinkResult => onLink(actor, id, (link, person, now) => {
      if (link.origin === "administration") {
        return facts.isAdmin(person) ? write({ ...link, toPausedBy: person }, person, "agents.link-paused", now) : no("administration");
      }
      const asking = controls(facts, person, link.from);
      const answering = controls(facts, person, link.to);
      if (!asking && !answering) return no("not-yours");
      return write({ ...link, ...(asking ? { fromPausedBy: person } : {}), ...(answering ? { toPausedBy: person } : {}) }, person, "agents.link-paused", now);
    }),

    /** Each side takes back only its own pause. */
    resume: (actor: string | null, id: string): LinkResult => onLink(actor, id, (link, person, now) => {
      if (link.origin === "administration") {
        if (!facts.isAdmin(person)) return no("administration");
        if (link.fromPausedBy === null && link.toPausedBy === null) return no("not-paused");
        return write({ ...link, fromPausedBy: null, toPausedBy: null }, person, "agents.link-resumed", now);
      }
      const asking = controls(facts, person, link.from);
      const answering = controls(facts, person, link.to);
      if (!asking && !answering) return no("not-yours");
      if (!(asking && link.fromPausedBy !== null) && !(answering && link.toPausedBy !== null)) return no("not-paused");
      return write({ ...link, ...(asking ? { fromPausedBy: null } : {}), ...(answering ? { toPausedBy: null } : {}) }, person, "agents.link-resumed", now);
    }),

    /** Either side undoes it. Before the grant, the invited side's is a refusal. */
    end: (actor: string | null, id: string): LinkResult => onLink(actor, id, (link, person, now) => {
      if (link.origin === "administration") {
        return facts.isAdmin(person) ? write({ ...link, state: "ended", endedBy: person, endedAt: now }, person, "agents.link-ended", now) : no("administration");
      }
      const asking = controls(facts, person, link.from);
      if (!asking && !controls(facts, person, link.to)) return no("not-yours");
      const refusal = !asking && link.grantedBy === null;
      return write({ ...link, state: "ended", endedBy: person, endedAt: now }, person, refusal ? "agents.link-refused" : "agents.link-ended", now);
    }),

    /** The bot left the registry: its links end, whoever had them. No authority is asked here, the delete's was. */
    botGone: (botId: string): AgentLink[] => store.transaction(() => {
      const now = clock();
      return store.list({ kind: "bot", id: botId }).filter((link) => link.state !== "ended").map((link) => retire(link, now));
    }),

    setPolicy(actor: string | null, policy: LinkPolicy): { ok: true } | { ok: false; reason: LinkRefusal } {
      if (actor === null) return no("no-person");
      if (!facts.isAdmin(actor)) return no("not-yours");
      store.transaction(() => {
        store.setPolicy(policy);
        store.audit({ actor, event: "agents.link-policy", details: { policy } }, clock());
      });
      return { ok: true };
    },

    setRounds(actor: string | null, rounds: number): { ok: true } | { ok: false; reason: LinkRefusal } {
      if (actor === null) return no("no-person");
      if (!facts.isAdmin(actor)) return no("not-yours");
      store.transaction(() => {
        store.setRounds(rounds);
        store.audit({ actor, event: "agents.link-rounds", details: { rounds } }, clock());
      });
      return { ok: true };
    },
  };
}
