// The links between agents as a family of the Studio's operations (2026-12-27-88). Who may do what stays in
// server/agent-links/, by the same functions the web's routes and the conversation use: a preview runs them over a copy
// of the links kept in memory, so what it says is what the apply does. Security invariant: what nobody may do on the web
// is not done here either (between people's agents, only the pauses and the end of who manages the shared bot asked), a
// link the person does not see answers as one that is not there, and no field releases anything.
import { z } from "zod";

import type { LinkWebAction } from "../../shared/agent-link-view.ts";
import type { AgentLink, LinkAbility, LinkEnd, LinkTermsInput } from "../../shared/agent-link.ts";
import type { StudioImpactLine } from "../../shared/studio.ts";
import { linkChange, linkFactKey, linkTermsNow } from "../agent-links/history.ts";
import { agentLinks, type LinkRefusal, type LinkResult } from "../agent-links/links.ts";
import { LINK_ROUNDS, linkStatus, sameDirection, type LinkFacts } from "../agent-links/policy.ts";
import type { AgentLinkStore } from "../identity/agent-links.ts";
import type { RequestAuth } from "../request-auth.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { StudioRefusal, type FamilyOutcome, type OperationFamily } from "./apply.ts";
import type { StoredOperation } from "./changes.ts";
import type { StudioViewer } from "./structure.ts";

/** `administration`: asked on the map as a link of the administration (ADR 0038); it counts only where who asks does not
 * grant, and a person is reached no other way. */
export type LinkAsk = { can?: LinkAbility[]; rounds?: number; days?: number; administration?: true } & (
  | { fromGroup: string; toGroup: string; allBots?: boolean }
  | { toBot: string; from: { kind: "group" | "bot" | "person"; id: string } }
  | { toPerson: string; from: { kind: "bot" | "person"; id: string } });

export interface LinkFamilyDeps {
  store: AgentLinkStore;
  facts: LinkFacts;
  /** The id of who this request speaks for, and what they ask as the rules take it; null when the web offers them no such
   * link to ask for. */
  proposal(auth: RequestAuth, ask: LinkAsk): { viewer: string; from: LinkEnd; to: LinkEnd; input: LinkTermsInput } | null;
  /** What the web offers this person on the link; null for one they do not see. */
  offered(auth: RequestAuth, linkId: string): { viewer: string; actions: readonly LinkWebAction[] } | null;
  /** The names of its two ends, as this person reads them. */
  names(auth: RequestAuth, link: AgentLink): { from: string; to: string };
  /** The name of a group a link would ask, which does not exist yet to be read by `names`. */
  groupName(groupId: string): string;
  /** The bot that would send over a link from this end and cannot, without “Teamwork”; null for a group, whose bots are many. */
  unconnected(from: LinkEnd): string | null;
  /** The other side hears of what was done, as after a route. */
  told(viewer: string, link: AgentLink, news: "invited" | "accepted" | "added" | "changed" | "paused" | "resumed" | "ended"): void;
  language?(person: string): string | undefined;
}

const end = z.object({ kind: z.enum(["group", "bot", "person"]), id: z.string().min(1).max(64) }).strict();
const terms = {
  can: z.array(z.enum(["ask", "work", "notify"])).min(1).max(3).optional(),
  rounds: z.number().int().min(1).max(100).optional(),
  days: z.number().int().min(1).max(3650).optional(),
};
const link = z.string().min(1).max(64);
const createSchema = z.object({ op: z.literal("create_agent_link"), from: end, to: end, allBots: z.boolean().optional(), bothWays: z.boolean().optional(), administration: z.literal(true).optional(), ...terms }).strict();
const changeSchema = z.object({ op: z.literal("change_agent_link"), link, ...terms }).strict()
  .refine(({ can, rounds, days }) => can !== undefined || rounds !== undefined || days !== undefined);
const toggle = <O extends "pause_agent_link" | "resume_agent_link" | "end_agent_link">(op: O) => z.object({ op: z.literal(op), link }).strict();

/** What undoing writes; the schemas above refuse its fields. */
type Restore = { op: "create_agent_link"; restore: { from: LinkEnd; to: LinkEnd; can: LinkAbility[]; maxRounds: number | null; expiresAt: number | null; administration?: true } };
type PutBack = { op: "change_agent_link"; link: string; terms: { can: LinkAbility[]; maxRounds: number | null; expiresAt: number | null } };
type Asked = z.infer<typeof createSchema> | z.infer<typeof changeSchema> | { op: "pause_agent_link" | "resume_agent_link" | "end_agent_link"; link: string; back?: true } | Restore | PutBack;

const DAY = 86_400_000;
/** A whole sentence for each, so that it reads well in every language. */
const CAN = { ask: "server.studio.link.can.ask", work: "server.studio.link.can.work", notify: "server.studio.link.can.notify" } as const satisfies Record<LinkAbility, ServerLineKey>;
const missing = () => new StudioRefusal(404, "missing", "server.studio.refused.missing");
const denied = () => new StudioRefusal(403, "denied", "server.org.failed.denied");
const invalid = () => new StudioRefusal(400, "invalid", "server.studio.refused.invalid");
/** Of one of the administration the refusal says whose it is, not only that this person may not. */
const administrations = () => new StudioRefusal(403, "administration", "server.studio.link.isAdministrations");
const refusal = (reason: LinkRefusal, to = ""): StudioRefusal => {
  if (reason === "administration") return administrations();
  if (reason === "no-reader") return new StudioRefusal(409, "no-reader", "server.studio.link.noReader", undefined, { to });
  if (reason === "exists") return new StudioRefusal(409, "exists", "server.studio.link.exists");
  if (reason === "personal-only") return new StudioRefusal(403, "personal", "server.studio.link.personalOnly");
  if (reason === "policy") return new StudioRefusal(403, "policy", "server.studio.link.policy");
  if (reason === "unknown" || reason === "ended") return missing();
  return reason === "invalid" ? invalid() : denied();
};

/** The links as they are, with what is written kept here alone. */
function rehearsalOf(store: AgentLinkStore): AgentLinkStore {
  const written = new Map<string, AgentLink>();
  const touches = (end: LinkEnd) => (one: AgentLink) => sameDirection(one, end, one.to) || sameDirection(one, one.from, end);
  return {
    ...store,
    get: (id) => written.get(id) ?? store.get(id),
    list: (at) => [...store.list(at).filter((one) => !written.has(one.id)), ...[...written.values()].filter(at ? touches(at) : () => true)],
    insert: (one) => void written.set(one.id, one),
    save: (one) => void written.set(one.id, one),
    audit: () => {},
    transaction: (run) => run(),
  };
}

export function linkFamily({ store, facts, proposal, offered, names, groupName, unconnected, told, language }: LinkFamilyDeps): OperationFamily {
  const sayTo = (viewer: StudioViewer) => (key: ServerLineKey, params?: Record<string, string>) => serverLine(language?.(viewer.person), key, params);

  /** The rules, run over `links`: what the link was and what it is after. */
  function act(viewer: StudioViewer, asked: Asked, links: AgentLinkStore): { before: AgentLink | null; after: AgentLink; who: string } {
    const ops = agentLinks({ store: links, facts });
    /** The group a link being made asks, for the refusal that names it. */
    let askedGroup = "";
    const done = (result: LinkResult, before: AgentLink | null, who: string) => {
      if (!result.ok) throw refusal(result.reason, askedGroup);
      return { before, after: result.link, who };
    };
    if (asked.op === "create_agent_link") {
      const restore = "restore" in asked ? asked.restore : null;
      const from = restore ? restore.from : (asked as z.infer<typeof createSchema>).from, to = restore ? restore.to : (asked as z.infer<typeof createSchema>).to;
      const { can, rounds, days, allBots } = restore ? { can: restore.can, rounds: undefined, days: undefined, allBots: restore.from.kind === "group" && restore.from.scope === "bots-all" } : asked as z.infer<typeof createSchema>;
      const { administration } = restore ?? (asked as z.infer<typeof createSchema>);
      let ask: LinkAsk;
      if (to.kind === "person") {
        if (from.kind === "group") throw invalid();
        ask = { toPerson: to.id, from: { kind: from.kind as "bot" | "person", id: from.id }, can, rounds, days };
      } else if (to.kind === "group") {
        if (from.kind !== "group") throw invalid();
        ask = { fromGroup: from.id, toGroup: to.id, allBots, can, rounds, days };
      } else ask = { toBot: to.id, from: { kind: from.kind as "group" | "bot" | "person", id: from.id }, can, rounds, days };
      const found = proposal(viewer.auth, administration ? { ...ask, administration } : ask);
      if (!found) throw denied();
      if (found.to.kind === "group") askedGroup = groupName(found.to.id);
      return done(ops.request(found.viewer, { from: found.from, to: found.to, administration, ...found.input, ...(restore ? { maxRounds: restore.maxRounds, expiresAt: restore.expiresAt } : {}) }), null, found.viewer);
    }
    const may = offered(viewer.auth, asked.link), before = links.get(asked.link);
    if (!may || !before || before.state === "ended") throw missing();
    const action = asked.op === "change_agent_link" ? "limit" : asked.op === "pause_agent_link" ? "pause" : asked.op === "resume_agent_link" ? "resume" : "end";
    if (!may.actions.includes(action)) throw before.origin === "administration" ? administrations() : denied();
    // Undoing a pause of a link to an archived group would answer done and leave it paused: nobody speaks for that end.
    if (asked.op === "resume_agent_link" && asked.back && [before.from, before.to].some((end) => end.kind === "group" && !facts.groupLives(end.id))) {
      throw new StudioRefusal(409, "no-group", "server.studio.link.groupArchived");
    }
    if (asked.op !== "change_agent_link") return done(ops[action as "pause" | "resume" | "end"](may.viewer, before.id), before, may.viewer);
    const over: Partial<LinkTermsInput> = "terms" in asked ? asked.terms : {
      ...(asked.can ? { can: asked.can } : {}), ...(asked.rounds !== undefined ? { maxRounds: asked.rounds } : {}),
      ...(asked.days !== undefined ? { expiresAt: Date.now() + asked.days * DAY } : {}),
    };
    return done(ops.change(may.viewer, before.id, over), before, may.viewer);
  }

  function outcomeOf(viewer: StudioViewer, asked: Asked, { before, after }: { before: AgentLink | null; after: AgentLink }, links: AgentLinkStore): FamilyOutcome {
    const say = sayTo(viewer), { from, to } = names(viewer.auth, before ?? after);
    const params = { from, to };
    const line = (family: ServerLineKey): StudioImpactLine => ({ family: "link", meaning: "routed", text: say(family, params) });
    const standing = linkStatus(after, facts, links.policy(), Date.now());
    // A link with no number of its own holds the installation's.
    const holds = links.rounds() ?? LINK_ROUNDS;
    const wider = before !== null && (after.can.some((one) => !before.can.includes(one)) || (after.maxRounds ?? holds) > (before.maxRounds ?? holds)
      || (before.expiresAt !== null && (after.expiresAt === null || after.expiresAt > before.expiresAt)));
    const gives = asked.op === "create_agent_link" || asked.op === "resume_agent_link" || wider;
    const takes = asked.op === "pause_agent_link" || asked.op === "end_agent_link" || (asked.op === "change_agent_link" && !wider);
    const lines = [
      ...(asked.op === "create_agent_link" || asked.op === "change_agent_link" ? after.can.map((one) => say(CAN[one], params)) : [say(asked.op === "pause_agent_link" ? "server.studio.link.paused" : asked.op === "resume_agent_link" ? "server.studio.link.resumed" : "server.studio.link.ended", params)]),
      ...(asked.op === "create_agent_link" || asked.op === "change_agent_link" ? [
        ...(after.maxRounds === null ? [] : [say("server.studio.link.rounds", { rounds: String(after.maxRounds) })]),
        ...(after.expiresAt === null ? [] : [say("server.studio.link.until", { date: new Date(after.expiresAt).toISOString().slice(0, 10) })]),
      ] : []),
      ...(asked.op === "end_agent_link" ? [] : [
        ...(standing.status === "pending" ? [say(standing.reason === "awaiting-admin" ? "server.studio.link.awaitsAdmin" : "server.studio.link.awaitsAccept", params)] : []),
        ...(standing.status === "paused" && standing.reason === "no-coordinator" ? [say("server.studio.link.noCoordinator")] : []),
        ...(asked.op === "create_agent_link" ? [say(after.from.kind === "group" && after.to.kind === "group" ? "server.studio.link.readsGroups"
          : after.origin === "administration" ? "server.studio.link.readsAdministered" : "server.studio.link.readsManager", params)] : []),
      ]),
    ];
    const change = linkChange(before, after), silent = asked.op === "create_agent_link" ? unconnected(after.from) : null;
    // The id of a link made in a rehearsal is another when it is made: nothing shown or kept for the yes carries it.
    return {
      ...(silent ? { warnings: [{ code: "no-teamwork", group: "", bot: silent }] } : {}),
      lines, shown: [], gains: gives ? [line("server.studio.link.gain")] : [], losses: takes ? [line("server.studio.link.loss")] : [],
      hidden: false, confirm: gives, undoable: change.undo !== null, undo: change.undo ?? [], kept: change.operations,
    };
  }

  /** "Both ways" is two links asked together, each by the rules of one. */
  const each = (asked: Asked): Asked[] => asked.op === "create_agent_link" && "bothWays" in asked && asked.bothWays
    ? [{ ...asked, bothWays: undefined }, { ...asked, bothWays: undefined, from: asked.to, to: asked.from }] : [asked];
  /** Several are one preview, one row of history and one undo. */
  const together = ([first, ...more]: FamilyOutcome[]): FamilyOutcome => more.reduce((all, one) => ({
    ...all, lines: [...new Set([...all.lines, ...one.lines])], gains: [...all.gains!, ...one.gains!], losses: [...all.losses!, ...one.losses!],
    ...(all.warnings || one.warnings ? { warnings: [...(all.warnings ?? []), ...(one.warnings ?? [])] } : {}),
    confirm: all.confirm || one.confirm, undoable: all.undoable && one.undoable, undo: [...all.undo, ...one.undo], kept: [...all.kept, ...one.kept],
  }), first!);
  /** Each is run over `links` in turn, so the second is judged with the first in place. */
  const acts = (viewer: StudioViewer, asked: readonly Asked[], links: AgentLinkStore) => asked.flatMap(each).map((one) => {
    const done = act(viewer, one, links);
    return { asked: one, done, outcome: outcomeOf(viewer, one, done, links) };
  });
  const plan = (viewer: StudioViewer, asked: readonly Asked[]) => together(acts(viewer, asked, rehearsalOf(store)).map(({ outcome }) => outcome));
  const rules = { paths: ["screen"], alone: true, touches: ({ link: id }: StoredOperation) => [linkFactKey(String(id))] } as const;
  return {
    name: "agent-links",
    operations: {
      create_agent_link: { ...rules, input: createSchema }, change_agent_link: { ...rules, input: changeSchema },
      pause_agent_link: { ...rules, input: toggle("pause_agent_link") }, resume_agent_link: { ...rules, input: toggle("resume_agent_link") }, end_agent_link: { ...rules, input: toggle("end_agent_link") },
    },
    valueOf: (key) => linkTermsNow(store.get(key.slice("link:".length, -".terms".length))),
    rehearse: (viewer, asked) => plan(viewer, asked as Asked[]),
    run(viewer, operations, { expect, record }) {
      const asked = operations as Asked[];
      expect(plan(viewer, asked));
      const made = store.transaction(() => {
        const made = acts(viewer, asked, store);
        record(together(made.map(({ outcome }) => outcome)));
        return made;
      });
      for (const { asked: one, done } of made) {
        const added = done.before === null && done.after.from.kind === "person" && done.after.from.id !== done.who;
        told(done.who, done.after, one.op === "create_agent_link" ? (done.after.grantedBy === null ? "invited" : added ? "added" : "accepted")
          : one.op === "change_agent_link" ? "changed" : one.op === "pause_agent_link" ? "paused" : one.op === "resume_agent_link" ? "resumed" : "ended");
      }
    },
  };
}
