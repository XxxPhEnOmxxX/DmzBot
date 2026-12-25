// What a bot does to the groups for the person who asked (ADR 0014, item 4.2; Q773): it applies at once, with a receipt
// that can be undone, unless it gives someone access or takes something that cannot be put back, which waits for that
// person's yes. Security: the authority is always the person's (and the bot's owner's), asked of the structure at the
// moment of applying; the card is only what was shown.
import { createHash } from "node:crypto";
import { z } from "zod";

import type { OrgOperation, UnitDefaults, OrgRequestCard, OrgRole } from "../shared/org.ts";
import { newId } from "./contracts.ts";
import { UNDO_STALE } from "./direct-apply.ts";
import type { OrgHost } from "./host/org-host.ts";
import { OrgError, ORG_LIMITS, type OrgRefusal } from "./identity/org.ts";
import { serverLine, type ServerLineKey } from "./server-lines.ts";
import { unitDefaultsSchema } from "./unit-defaults.ts";
import { UNIT_CONTEXT_MAX_BYTES } from "./unit-context.ts";
import type { Message, Store } from "./store.ts";

const MAX_OPERATIONS = 40;
/** `parent` for the top of the tree: a blank string means "not given" to strict engines. */
const TOP = "top";
const COORDINATOR_REACH = { open: "server.org.coordinatorReach.open", coordinators: "server.org.coordinatorReach.coordinators", closed: "server.org.coordinatorReach.closed" } as const;
/** `group` of a bot taken out of its group. */
const NONE = "none";
const group = z.string().trim().min(1).max(ORG_LIMITS.name * 4);
const fields = { name: z.string().max(ORG_LIMITS.name * 4), parent: z.string().max(ORG_LIMITS.name * 4), label: z.string().max(ORG_LIMITS.label * 4), level: z.enum(["view", "chat"]) };
const operationSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("create_group"), name: fields.name, parent: fields.parent.optional(), label: fields.label.optional(), level: fields.level.optional() }).strict(),
  z.object({ op: z.literal("change_group"), group, name: fields.name.optional(), parent: fields.parent.optional(), label: fields.label.optional(), level: fields.level.optional() }).strict(),
  z.object({ op: z.literal("archive_group"), group }).strict(),
  z.object({ op: z.literal("add_person"), group, person: z.string().trim().min(1).max(254), role: z.enum(["member", "responsible"]).optional() }).strict(),
  z.object({ op: z.literal("remove_person"), group, person: z.string().trim().min(1).max(254) }).strict(),
  z.object({ op: z.literal("set_group_context"), group, text: z.string().refine((value) => Buffer.byteLength(value, "utf8") <= UNIT_CONTEXT_MAX_BYTES, `at most ${UNIT_CONTEXT_MAX_BYTES} bytes`) }).strict(),
  z.object({ op: z.literal("set_coordinator"), group, bot: z.string().trim().min(1).max(128) }).strict(),
  z.object({ op: z.literal("undo_group_context"), group }).strict(),
  z.object({ op: z.literal("set_group_defaults"), group, defaults: unitDefaultsSchema }).strict(),
  z.object({ op: z.literal("move_bot"), bot: z.string().trim().min(1).max(128), group, subgroups: z.boolean().optional() }).strict(),
]);
const isContextOperation = (one: { op: string }): boolean => one.op === "set_group_context" || one.op === "undo_group_context";
const planSchema = z.object({ reason: z.string().trim().min(1).max(500), org: z.array(operationSchema).min(1).max(MAX_OPERATIONS)
  // Its text is a file outside identity.db, which the transaction of a plan does not cover: it goes alone.
  .refine((all) => all.length === 1 || all.every((one) => !isContextOperation(one) && one.op !== "set_group_defaults"), "a change of a group's context or defaults goes alone in its plan") }).strict();
/** What the card showed. Going back also holds the version: a text changed and changed back has another one behind it. */
const seenMark = (op: string, current: string, previous: { version: number } | null) =>
  createHash("sha256").update(JSON.stringify(op === "undo_group_context" ? [current, previous?.version] : current)).digest("hex");

/** The plan of a team setup request that is about groups (`group_setup`); null when it is not one or is refused. */
export const readOrgPlan = (plan: unknown) => planSchema.safeParse(plan).data ?? null;
/** Whether a plan is about groups at all, well formed or not. */
export const isOrgPlan = (plan: unknown): boolean => Boolean(plan && typeof plan === "object" && "org" in plan);

export class OrgSetupError extends Error {
  readonly status: number;
  /** The words for a confirmation that failed for this. */
  readonly line: ServerLineKey;
  constructor(message: string, status = 400, line: ServerLineKey = "server.org.failed.ambiguous") {
    super(message);
    this.line = line;
    this.name = "OrgSetupError";
    this.status = status;
  }
}

/** Why a confirmation could not apply, in words. */
const FAILED: Record<OrgRefusal, ServerLineKey> = {
  denied: "server.org.failed.denied",
  missing: "server.org.failed.missing",
  person: "server.org.failed.person",
  name: "server.org.failed.name",
  cycle: "server.org.failed.cycle",
  depth: "server.org.failed.depth",
  units: "server.org.failed.units",
  people: "server.org.failed.people",
  "not-empty": "server.org.failed.not-empty",
  outside: "server.org.failed.outside",
  responsible: "server.org.failed.responsible",
  bot: "server.org.failed.bot",
};

/** Thrown to take back a run that only checks. */
class Rehearsal extends Error {}

/** The bots, which live outside identity.db. A plan stages where they would go, and places them only once it holds. */
export interface OrgBots {
  all(): readonly { id: string; name: string; unitId?: string; unitSubgroups?: boolean; defaultBot?: unknown }[];
  /** Whether this person may move the bot from one group to another (routes/bot-unit.ts). */
  may(person: string, botId: string, from: string | null, to: string | null): boolean;
  /** Where the bot is for whoever counts a group's bots, while a plan runs. */
  stage(botId: string, unitId: string | null): void;
  unstage(): void;
  place(person: string, botId: string, at: { unitId: string | null; subgroups: boolean }): void;
}

export interface OrgSetupRequestsDeps {
  org: OrgHost;
  bots: OrgBots;
  store: Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
  /** The language of the person the card is for. */
  language?(person: string): string | undefined;
}

interface Submit {
  botId: string;
  threadId: string;
  /** Who asked for the turn. */
  person: string;
  /** The bot's owner, whose authority the turn does not go beyond (ADR 0012). */
  owner: string | null;
  plan: unknown;
  from?: Message["from"];
}

type Answer = { status: number; body: Record<string, unknown> };
type Undone = { claimed: false } | { claimed: true; state: "undone" | "already_undone" } | { claimed: true; state: "invalid"; error: string; status: number; stale?: true };

export function createOrgSetupRequests({ org, bots, store, language }: OrgSetupRequestsDeps) {
  const sayTo = (person: string) => {
    const spoken = language?.(person);
    return (key: ServerLineKey, params?: Record<string, string>) => serverLine(spoken, key, params);
  };
  /** Runs the operations in order, in one transaction. `lines` is what each does, `undo` what takes it back (newest
   * first) and `confirm` whether one of them needs a yes. */
  function run(person: string, operations: readonly OrgOperation[], keep = true) {
    const say = sayTo(person);
    /** `shown` is what only the card carries: a group's text is not for the decision log. */
    const lines: string[] = [], shown: string[] = [], undo: OrgOperation[] = [];
    let confirm = false, undoable = true;
    const nameOf = (id: string) => org.units().find((unit) => unit.id === id)?.name ?? id;
    const find = (reference: string) => {
      const units = org.units();
      const found = units.find((unit) => unit.id === reference) ?? units.filter((unit) => unit.name.toLocaleLowerCase() === reference.toLocaleLowerCase());
      if (!Array.isArray(found)) return found;
      if (found.length === 1) return found[0]!;
      if (found.length > 1) throw new OrgSetupError(`more than one group is called ${reference}; use its id from group_setup`, 409);
      throw new OrgError("missing");
    };
    const parentId = (reference: string | undefined) => (reference === undefined || reference === TOP ? null : find(reference).id);
    const personOf = (reference: string) => org.people().find((one) => one.id === reference || one.email.toLowerCase() === reference.toLowerCase());
    const known = (reference: string) => personOf(reference) ?? (() => { throw new OrgError("person"); })();
    const roleIn = (unitId: string, personId: string): OrgRole | undefined => org.view(person).units.find((unit) => unit.id === unitId)?.people?.find((one) => one.id === personId)?.role;
    const places = new Map<string, { unitId: string | null; subgroups: boolean }>();
    const texts: { unitId: string; text: string }[] = [];
    const defaults: { unitId: string; value: UnitDefaults }[] = [];
    /** A group's defaults as the card shows them, one field a line, the instructions whole. */
    const listed = ({ modelSelection, approvalMode, capabilityProfile, soul }: UnitDefaults): string[] => {
      const lines = [
        modelSelection ? say("server.org.defaultsModel", { value: `${modelSelection.instanceId} · ${modelSelection.model}${modelSelection.effort ? ` · ${modelSelection.effort}` : ""}` }) : "",
        approvalMode ? say("server.org.defaultsApproval", { value: approvalMode }) : "",
        capabilityProfile ? say("server.org.defaultsProfile", { value: capabilityProfile }) : "",
        ...(soul?.trim() ? [say("server.org.defaultsSoul"), soul] : []),
      ].filter(Boolean);
      return lines.length ? lines : [say("server.org.defaultsNone")];
    };
    const botOf = (reference: string) => {
      const all = bots.all().filter((bot) => !bot.defaultBot);
      const named = all.filter((bot) => bot.name.toLocaleLowerCase() === reference.toLocaleLowerCase());
      const found = all.find((bot) => bot.id === reference) ?? (named.length === 1 ? named[0] : undefined);
      if (!found) throw new OrgError("bot");
      return found;
    };
    try { org.transaction(() => {
      for (const operation of operations) {
        if (operation.op === "create_group") {
          const unit = org.createUnit(person, { name: operation.name, parentId: parentId(operation.parent), label: operation.label, defaultLevel: operation.level });
          lines.push(unit.parentId ? say("server.org.createdInside", { name: unit.name, parent: nameOf(unit.parentId) }) : say("server.org.created", { name: unit.name }));
          undo.unshift({ op: "archive_group", group: unit.id });
          continue;
        }
        if (operation.op === "move_bot") {
          const bot = botOf(operation.bot);
          const before = places.get(bot.id) ?? { unitId: bot.unitId ?? null, subgroups: bot.unitSubgroups === true };
          const to = operation.group === NONE ? null : find(operation.group).id;
          const subgroups = to !== null && (operation.subgroups ?? (to === before.unitId && before.subgroups));
          if (!bots.may(person, bot.id, before.unitId, to)) throw new OrgError("denied");
          if (to === before.unitId && subgroups === before.subgroups) continue;
          places.set(bot.id, { unitId: to, subgroups });
          bots.stage(bot.id, to);
          let gained: string[] = [];
          if (to !== before.unitId) {
            if (to !== null) org.answerable(to);
            gained = org.moveBot(person, bot, to, before.unitId);
          }
          lines.push(to === null ? say("server.org.botOut", { bot: bot.name })
            : say(to === before.unitId ? "server.org.botUnder" : "server.org.botIn", { bot: bot.name, group: nameOf(to) }));
          if (gained.length) lines.push(say("server.org.botGains", { bot: bot.name, resources: gained.join(", ") }));
          // Giving a group the bot gives its people the bot's shared conversations (Q773).
          confirm ||= to !== null && (to !== before.unitId || (subgroups && !before.subgroups));
          undo.unshift({ op: "move_bot", bot: bot.id, group: before.unitId ?? NONE, subgroups: before.subgroups });
          continue;
        }
        const unit = find(operation.group);
        if (operation.op === "set_coordinator") {
          const to = operation.bot === NONE ? null : botOf(operation.bot);
          const before = org.view(person).units.find((one) => one.id === unit.id)?.coordinatorId ?? null;
          org.setCoordinator(person, unit.id, to?.id ?? null);
          if ((to?.id ?? null) === before) continue;
          lines.push(to ? say("server.org.coordinatorSet", { bot: to.name, group: unit.name }) : say("server.org.coordinatorCleared", { group: unit.name }));
          // What the yes gives, as the installation's setting stands (unit-wall.ts).
          if (to) lines.push(say(COORDINATOR_REACH[org.view(person).reach], { bot: to.name }));
          // Coordinating widens whom the bot reaches.
          confirm ||= to !== null;
          undo.unshift({ op: "set_coordinator", group: unit.id, bot: before ?? NONE });
          continue;
        }
        if (operation.op === "set_group_defaults") {
          const current = org.defaults(person, unit.id).own;
          if (operation.before !== undefined && operation.before !== seenMark(operation.op, JSON.stringify(current), null)) throw new OrgSetupError("the group's defaults changed", 409, "server.org.failed.defaultsChanged");
          lines.push(say("server.org.defaultsSet", { name: unit.name }));
          shown.push(say("server.org.defaultsNew"), ...listed(operation.defaults as UnitDefaults), say("server.org.defaultsNow"), ...listed(current));
          defaults.push({ unitId: unit.id, value: operation.defaults as UnitDefaults });
          confirm = true;
          undoable = false;
          continue;
        }
        if (operation.op === "set_group_context" || operation.op === "undo_group_context") {
          const { text: current, previous } = org.context(person, unit.id);
          if (operation.before !== undefined && operation.before !== seenMark(operation.op, current, previous)) throw new OrgSetupError("the group's context changed", 409, "server.org.failed.changed");
          if (operation.op === "undo_group_context" && !previous) throw new OrgSetupError("this group's context has no earlier version", 409);
          const text = operation.op === "set_group_context" ? operation.text : previous!.text;
          const bytes = String(Buffer.byteLength(text, "utf8"));
          lines.push(say(operation.op === "undo_group_context" ? "server.org.contextUndone" : text.trim() ? "server.org.contextSet" : "server.org.contextCleared", { name: unit.name, bytes }));
          if (operation.op === "undo_group_context") shown.push(say("server.org.contextBack"), text || say("server.org.contextNone"));
          else if (text.trim()) shown.push(say("server.org.contextNew"), text);
          shown.push(say("server.org.contextNow"), current || say("server.org.contextNone"));
          texts.push({ unitId: unit.id, text });
          confirm = true;
          undoable = false;
          continue;
        }
        if (operation.op === "change_group") {
          // Asked before the group moves: what its bots would get by it.
          const moves = operation.parent === undefined ? null : parentId(operation.parent);
          const gained = moves !== null && moves !== unit.parentId ? org.gainsUnder(unit.id, moves) : [];
          const after = org.changeUnit(person, unit.id, {
            ...(operation.name !== undefined ? { name: operation.name } : {}),
            ...(operation.parent !== undefined ? { parentId: parentId(operation.parent) } : {}),
            ...(operation.label !== undefined ? { label: operation.label } : {}),
            ...(operation.level !== undefined ? { defaultLevel: operation.level } : {}),
          });
          const changes = [
            after.name !== unit.name ? say("server.org.renamed", { name: after.name }) : "",
            after.parentId !== unit.parentId ? (after.parentId ? say("server.org.movedInside", { parent: nameOf(after.parentId) }) : say("server.org.movedTop")) : "",
            after.label !== unit.label ? say("server.org.labelled", { label: after.label }) : "",
            after.defaultLevel !== unit.defaultLevel ? say(after.defaultLevel === "chat" ? "server.org.levelChat" : "server.org.levelView") : "",
          ].filter(Boolean);
          lines.push(say("server.org.changedGroup", { name: unit.name, changes: changes.join(", ") || say("server.org.unchanged") }));
          if (gained.length) lines.push(say("server.org.groupGains", { resources: gained.join(", ") }));
          // Entering a released line gives the bots its resources, so it waits on the person as a single bot does.
          confirm ||= gained.length > 0 || (unit.defaultLevel === "view" && after.defaultLevel === "chat");
          undo.unshift({ op: "change_group", group: unit.id, name: unit.name, parent: unit.parentId ?? TOP, label: unit.label, level: unit.defaultLevel });
        } else if (operation.op === "archive_group") {
          org.archiveUnit(person, unit.id);
          lines.push(say("server.org.archived", { name: unit.name }));
          confirm = true;
          undoable = false;
        } else if (operation.op === "add_person") {
          const target = known(operation.person), before = roleIn(unit.id, target.id), role = operation.role ?? "member";
          org.setPerson(person, unit.id, target.id, role);
          lines.push(say(role === "member" ? "server.org.putMember" : "server.org.putResponsible", { name: target.name, email: target.email, group: unit.name }));
          confirm ||= before !== role;
          undo.unshift(before ? { op: "add_person", group: unit.id, person: target.id, role: before } : { op: "remove_person", group: unit.id, person: target.id });
        } else {
          const found = personOf(operation.person), personId = found?.id ?? operation.person;
          const before = roleIn(unit.id, personId);
          org.removePerson(person, unit.id, personId);
          lines.push(say("server.org.takenOut", { who: found ? `${found.name} (${found.email})` : personId, group: unit.name }));
          if (before) undo.unshift({ op: "add_person", group: unit.id, person: personId, role: before });
        }
      }
    });
    } finally {
      bots.unstage();
    }
    if (keep) {
      for (const [botId, at] of places) bots.place(person, botId, at);
      // Asks who manages the group once more, in the transaction that records the change.
      for (const { unitId, text } of texts) org.setContext(person, unitId, text);
      for (const { unitId, value } of defaults) org.setDefaults(person, unitId, value);
    }
    return { lines, shown, undo, confirm, undoable };
  }

  /** What the run would do, with nothing kept. */
  function rehearse(person: string, operations: readonly OrgOperation[]) {
    let seen: ReturnType<typeof run> | undefined;
    try {
      org.transaction(() => {
        seen = run(person, operations, false);
        throw new Rehearsal();
      });
    } catch (error) {
      if (!(error instanceof Rehearsal)) throw error;
    }
    return seen!;
  }

  const find = (threadId: string, requestId: string) => store.messagesFor(threadId).find(({ card }) => card?.requestId === requestId && card.orgRequest);

  function append(args: Pick<Submit, "threadId" | "from">, request: OrgRequestCard, card: { title: string; subtitle: string; options: string[] } & Record<string, unknown>): string {
    return store.appendMessage(args.threadId, { role: "bot", kind: "options", ...(args.from ? { from: args.from } : {}), card: { ...card, requestId: request.requestId, tool: "set_up_org", orgRequest: request } }).id;
  }

  return {
    submit(args: Submit) {
      const parsed = planSchema.safeParse(args.plan);
      if (!parsed.success) throw new OrgSetupError(`${parsed.error.issues[0]?.path.join(".") ?? ""}: ${parsed.error.issues[0]?.message ?? "invalid plan"}`);
      const { reason, org: operations } = parsed.data;
      if (args.owner && args.owner !== args.person) rehearse(args.owner, operations);
      const preview = rehearse(args.person, operations);
      const kept = operations.map((one): OrgOperation => {
        if (one.op !== "set_group_context" && one.op !== "undo_group_context" && one.op !== "set_group_defaults") return one;
        const unit = org.units().find((each) => each.id === one.group || each.name.toLocaleLowerCase() === one.group.toLocaleLowerCase())!;
        const { text, previous } = one.op === "set_group_defaults" ? { text: JSON.stringify(org.defaults(args.person, unit.id).own), previous: null } : org.context(args.person, unit.id);
        return { ...one, group: unit.id, before: seenMark(one.op, text, previous) } as OrgOperation;
      });
      const request: OrgRequestCard = { requestId: newId(), botId: args.botId, threadId: args.threadId, person: args.person, reason, operations: kept };
      const say = sayTo(args.person);
      const detail = [say("server.org.why", { reason }), ...preview.lines].join("\n");
      if (preview.confirm) {
        const messageId = append(args, request, { title: say("server.org.changeTitle"), subtitle: [detail, ...preview.shown].join("\n"), options: ["Confirm", "Cancel"], fixedOptions: true });
        return { requestId: request.requestId, messageId, title: say("server.org.changeTitle"), summary: say("server.org.changeTitle"), detail, applied: false, state: "pending" as const };
      }
      const done = run(args.person, operations);
      const messageId = append(args, { ...request, result: { state: "applied" }, ...(done.undoable && done.undo.length ? { undo: done.undo, version: org.version() } : {}) },
        { title: say("server.org.changedTitle"), subtitle: detail, options: [], answered: "allow", autoApplied: true });
      return { requestId: request.requestId, messageId, title: say("server.org.changedTitle"), summary: say("server.org.changedTitle"), detail, applied: true, state: "applied" as const };
    },

    /** Null when no groups card has this id. */
    respond({ threadId, requestId, behavior, person }: { threadId: string; requestId: string; behavior: string; person: string }): Answer | null {
      const message = find(threadId, requestId), card = message?.card, request = card?.orgRequest;
      if (!message || !card || !request) return null;
      if (behavior !== "allow" && behavior !== "deny") return { status: 400, body: { error: "Answer with Confirm or Cancel." } };
      if (request.person !== person) return { status: 403, body: { error: "Only the person who asked can answer this." } };
      if (card.answered || card.dismissed || card.expired) return { status: 200, body: { ok: true, outcome: request.result?.state === "applied" ? "allowed-once" : "rejected", alreadySettled: true } };
      let result: NonNullable<OrgRequestCard["result"]> = { state: "denied" };
      if (behavior === "allow") {
        try {
          run(person, request.operations);
          result = { state: "applied" };
        } catch (error) {
          if (!(error instanceof OrgError || error instanceof OrgSetupError)) throw error;
          // This file's own refusals at this point: a name two groups took, or a text changed, since the card was shown.
          result = { state: "failed", error: sayTo(person)(error instanceof OrgError ? FAILED[error.code] : error.line) };
        }
      }
      store.patchMessage(threadId, message.id, { card: { ...card, ...(result.state === "failed" ? { expired: true, options: [], held: result.error } : { answered: behavior }), orgRequest: { ...request, result } } });
      return { status: 200, body: { ok: true, outcome: result.state === "applied" ? "allowed-once" : "rejected", result, alreadySettled: false } };
    },

    /** Takes back what applied at once, while the structure is still as it left it. */
    undo({ threadId, requestId, person }: { threadId: string; requestId: string; person: string | undefined }): Undone {
      const message = find(threadId, requestId), card = message?.card, request = card?.orgRequest;
      if (!message || !card?.autoApplied || !request?.undo) return { claimed: false };
      if (card.undone) return { claimed: true, state: "already_undone" };
      const no = (error: string, status = 409, stale?: true): Undone => ({ claimed: true, state: "invalid", error, status, ...(stale ? { stale } : {}) });
      if (!person || request.person !== person) return no("Only the person who asked can undo this.", 403);
      if (org.version() !== request.version) return no(UNDO_STALE, 409, true);
      try {
        run(person, request.undo);
      } catch (error) {
        if (!(error instanceof OrgError)) throw error;
        return no(error.message);
      }
      store.patchMessage(threadId, message.id, { card: { ...card, undone: true } });
      return { claimed: true, state: "undone" };
    },
  };
}

export type OrgSetupRequests = ReturnType<typeof createOrgSetupRequests>;
