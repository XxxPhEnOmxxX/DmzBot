// What a bot does to the groups for the person who asked (ADR 0014, item 4.2; Q773): it applies at once, with a receipt
// that can be undone, unless it gives someone access or takes something that cannot be put back, which waits for that
// person's yes. Security: the authority is always the person's (and the bot's owner's), asked of the structure at the
// moment of applying; the card is only what was shown.
import { z } from "zod";

import type { OrgOperation, OrgRequestCard } from "../shared/org.ts";
import { newId } from "./contracts.ts";
import { UNDO_STALE } from "./direct-apply.ts";
import type { OrgHost } from "./host/org-host.ts";
import { OrgError, ORG_LIMITS, type OrgRefusal } from "./identity/org.ts";
import { serverLine, type ServerLineKey } from "./server-lines.ts";
import { createOperations, OrgSetupError, seenMark, type OrgBots } from "./studio/operations.ts";
import { unitDefaultsSchema } from "./unit-defaults.ts";
import { UNIT_CONTEXT_MAX_BYTES } from "./unit-context.ts";
import type { Message, Store } from "./store.ts";

export { OrgSetupError, type OrgBots };

const MAX_OPERATIONS = 40;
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
/** The plan of a team setup request that is about groups (`group_setup`); null when it is not one or is refused. */
export const readOrgPlan = (plan: unknown) => planSchema.safeParse(plan).data ?? null;
/** Whether a plan is about groups at all, well formed or not. */
export const isOrgPlan = (plan: unknown): boolean => Boolean(plan && typeof plan === "object" && "org" in plan);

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
  const { rehearse, run } = createOperations({ org, bots, language });

  const find = (threadId: string, requestId: string) => store.messagesFor(threadId).find(({ card }) => card?.requestId === requestId && card.orgRequest);

  function append(args: Pick<Submit, "threadId" | "from">, request: OrgRequestCard, card: { title: string; subtitle: string; options: string[] } & Record<string, unknown>): string {
    return store.appendMessage(args.threadId, { role: "bot", kind: "options", ...(args.from ? { from: args.from } : {}), card: { ...card, requestId: request.requestId, tool: "set_up_org", orgRequest: request } }).id;
  }

  return {
    submit(args: Submit) {
      const parsed = planSchema.safeParse(args.plan);
      if (!parsed.success) throw new OrgSetupError(`${parsed.error.issues[0]?.path.join(".") ?? ""}: ${parsed.error.issues[0]?.message ?? "invalid plan"}`);
      const { reason, org: operations } = parsed.data;
      if (args.owner && args.owner !== args.person) rehearse(args.owner, operations, "bot");
      const preview = rehearse(args.person, operations, "bot");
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
      const done = run(args.person, operations, "bot");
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
          run(person, request.operations, "bot");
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
        run(person, request.undo, "bot");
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
