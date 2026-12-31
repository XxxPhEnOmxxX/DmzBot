// What a bot does to the groups for the person who asked (ADR 0014, item 4.2; Q773): it applies at once, with a receipt
// that can be undone, unless it gives someone access or takes something that cannot be put back, which waits for that
// person's yes. Security: the authority is always the person's (and the bot's owner's), asked of the structure at the
// moment of applying; the card is only what was shown.
import { z } from "zod";

import type { ArrangeOperation, OrgOperation, OrgRequestCard } from "../shared/org.ts";
import { newId } from "./contracts.ts";
import type { OrgHost } from "./host/org-host.ts";
import { OrgError } from "./identity/org.ts";
import { serverLine, type ServerLineKey } from "./server-lines.ts";
import type { StudioAsk } from "../shared/studio-asks.ts";
import { asksYes, LAYOUT_REFUSALS, OWN_UNDO_MS, type FamilyOutcome } from "./studio/apply.ts";
import { arrangeSchema, type ArrangeFamily } from "./studio/arrange-operations.ts";
import type { Changes, StoredOperation } from "./studio/changes.ts";
import { GROUP_TOUCHES, isAlone, plannedGroupSchema } from "./studio/group-operations.ts";
import type { Impact, ImpactMove } from "./studio/impact.ts";
import { LayoutError } from "./studio/layout.ts";
import { MAX_OPERATIONS } from "./studio/limits.ts";
import { createOperations, ORG_REFUSAL_LINES, OrgSetupError, seenMark, type OrgBots, type Outcome } from "./studio/operations.ts";
import type { StudioViewer } from "./studio/structure.ts";
import { changedSince, sinceLine, touchedBy, type Touches } from "./studio/touched.ts";
import type { Message, Store } from "./store.ts";
import { noteCard } from "./studio/card-marks.ts";
import { nodesOf } from "./studio/nodes-of.ts";

export { OrgSetupError, type OrgBots };

type Operation = OrgOperation | ArrangeOperation;
const isArrange = (one: Operation): one is ArrangeOperation => one.op === "arrange";
/** Strict engines leave a null out, so no `after` is the first place. */
const byBot = z.discriminatedUnion("op", [...plannedGroupSchema.options, arrangeSchema.extend({ after: arrangeSchema.shape.after.default(null) })]);
const planSchema = z.object({ reason: z.string().trim().min(1).max(500), org: z.array(byBot).min(1).max(MAX_OPERATIONS)
  .refine((all) => all.length === 1 || !all.some(isArrange), "an arrangement goes alone in its plan")
  // Its text is a file outside identity.db, which the transaction of a plan does not cover: it goes alone.
  .refine((all) => all.length === 1 || !all.some(isAlone), "a change of a group's context or defaults goes alone in its plan") }).strict();
/** The plan of a team setup request that is about groups (`group_setup`); null when it is not one or is refused. */
export const readOrgPlan = (plan: unknown) => planSchema.safeParse(plan).data ?? null;
/** Whether a plan is about groups at all, well formed or not. */
export const isOrgPlan = (plan: unknown): boolean => Boolean(plan && typeof plan === "object" && "org" in plan);

export interface OrgSetupRequestsDeps {
  org: OrgHost;
  bots: OrgBots;
  store: Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
  /** Where what a bot changed is kept, as what the screen changes is. */
  changes: Pick<Changes, "recordChange" | "find" | "undone">;
  /** The id of who has this key. */
  personId(person: string): string;
  /** What the Studio's host makes, after this one: arranging, and what a person sees now. Null until then, when no bot is
   * seen by anyone. */
  studio(): { family: ArrangeFamily; viewer(person: string): StudioViewer | null; impact(viewer: StudioViewer, move: ImpactMove): Impact } | null;
  /** The language of the person the card is for. */
  language?(person: string): string | undefined;
  now?(): number;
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
  /** The conversation holds content from outside: everything waits for the yes. */
  readOutside?: boolean;
}

type Answer = { status: number; body: Record<string, unknown> };
type Undone = { claimed: false } | { claimed: true; state: "undone" | "already_undone" } | { claimed: true; state: "invalid"; error: string; status: number; stale?: true };

export function createOrgSetupRequests({ org, bots, store, changes, personId, studio, language, now = Date.now }: OrgSetupRequestsDeps) {
  const sayTo = (person: string) => {
    const spoken = language?.(person);
    return (key: ServerLineKey, params?: Record<string, string>) => serverLine(spoken, key, params);
  };
  const groups = createOperations({ org, bots, language });

  /** Arranging with what this person may, its refusals said as the others are. */
  function arrange<T>(person: string, work: (family: ArrangeFamily, viewer: StudioViewer) => T): T {
    const made = studio(), viewer = made?.viewer(person);
    if (!made || !viewer) throw new OrgError("denied");
    try {
      return work(made.family, viewer);
    } catch (error) {
      if (!(error instanceof LayoutError)) throw error;
      const [status, line] = LAYOUT_REFUSALS[error.code];
      throw new OrgSetupError(error.message, status, line);
    }
  }
  /** Security: a bot the person does not see is answered like one that does not exist, as at the screen. */
  const seenBy = (person: string) => {
    const visible = studio()?.viewer(person)?.visible;
    return (botId: string): boolean => visible?.bot(botId) === true;
  };
  const touchesOf = (op: string): Touches | undefined => (op === "arrange" ? studio()?.family.operations.arrange?.touches : (GROUP_TOUCHES as Record<string, Touches>)[op]);
  /** What a fact is now, wherever it was changed from. */
  function valueOf(person: string, key: string): unknown {
    const made = key.endsWith(".place") ? studio() : null, viewer = made?.viewer(person);
    return made && viewer ? made.family.valueOf(key, viewer) : groups.valueOf(key);
  }
  /** The first thing the change touched that is no longer as it left it, in words. */
  function since(person: string, change: string): string | null {
    const key = changedSince(changes.find(change)?.touched ?? [], (one) => valueOf(person, one));
    if (key === null) return null;
    const sees = seenBy(person), { line, params } = sinceLine(key, (node) => {
      const [kind, id = ""] = node.split(":");
      return (kind === "unit" ? org.units().find((unit) => unit.id === id)?.name : sees(id) ? bots.all().find((bot) => bot.id === id)?.name : null) ?? null;
    });
    return sayTo(person)(line, params);
  }
  const rehearse = (person: string, operations: readonly Operation[], moving?: (move: ImpactMove) => void): FamilyOutcome | Outcome => (operations.some(isArrange)
    ? arrange(person, (family, viewer) => family.rehearse(viewer, operations, "bot")) : groups.rehearse(person, operations as OrgOperation[], "bot", { sees: seenBy(person), moving }));
  /** What the plan would do, with what its moves give and take as the screen tells it. Security (P4): what the person may
   * not read is said once, whatever it is and however much. */
  function look(person: string, operations: readonly Operation[]): { preview: FamilyOutcome | Outcome; moves: (Impact | null)[]; brings: string[]; gives: boolean } {
    const made = studio(), viewer = made?.viewer(person), moves: (Impact | null)[] = [];
    const preview = rehearse(person, operations, (move) => void moves.push(made && viewer ? made.impact(viewer, move) : null));
    const told = moves.flatMap((one) => [...one?.gains ?? [], ...one?.losses ?? []].map((line) => line.text));
    // What can't be read here may be something it gives.
    const gives = ("gives" in preview && preview.gives) || moves.some((one) => !one || one.hidden || one.gains.length > 0);
    return { preview, moves, gives, brings: [...told, ...(moves.some((one) => !one || one.hidden) ? [sayTo(person)("server.studio.impact.hidden")] : [])] };
  }
  const run = (person: string, operations: readonly Operation[], record: (outcome: FamilyOutcome | Outcome) => void): void => {
    if (operations.some(isArrange)) arrange(person, (family, viewer) => family.run(viewer, operations, { expect: () => {}, record }, "bot", personId(person)));
    else groups.run(person, operations as OrgOperation[], "bot", { sees: seenBy(person), record });
  };
  /** Runs them and keeps the change, in one transaction; what was already so leaves none. */
  function apply(person: string, botId: string, operations: readonly Operation[]): { undo?: Operation[]; change?: string } {
    let made: { undo?: Operation[]; change?: string } = {};
    run(person, operations, ({ kept, undo, undoable }) => {
      const back = undoable && undo.length > 0 && kept.length > 0 ? undo as Operation[] : undefined;
      made = back ? { undo: back } : {};
      if (kept.length) made.change = changes.recordChange({ by: personId(person), via: "bot", botId, operations: kept, undo: back ? back as unknown as StoredOperation[] : null, orgVersion: org.version(),
        touched: touchedBy(kept, touchesOf, (key) => valueOf(person, key)) });
    });
    return made;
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
      const { preview, brings } = look(args.person, operations);
      const kept = operations.map((one): Operation => {
        if (one.op !== "set_group_context" && one.op !== "undo_group_context" && one.op !== "set_group_defaults") return one;
        const unit = org.units().find((each) => each.id === one.group || each.name.toLocaleLowerCase() === one.group.toLocaleLowerCase())!;
        const { text, previous } = one.op === "set_group_defaults" ? { text: JSON.stringify(org.defaults(args.person, unit.id).own), previous: null } : org.context(args.person, unit.id);
        return { ...one, group: unit.id, before: seenMark(one.op, text, previous) } as OrgOperation;
      });
      const request: OrgRequestCard = { requestId: newId(), botId: args.botId, threadId: args.threadId, person: args.person, reason, operations: kept };
      const say = sayTo(args.person);
      const detail = [say("server.org.why", { reason }), ...preview.lines, ...brings].join("\n");
      if (asksYes(preview, { via: "bot", readOutside: args.readOutside })) {
        const messageId = append(args, request, { title: say("server.org.changeTitle"), subtitle: [detail, ...preview.shown].join("\n"), options: ["Confirm", "Cancel"], fixedOptions: true });
        return { requestId: request.requestId, messageId, title: say("server.org.changeTitle"), summary: say("server.org.changeTitle"), detail, applied: false, state: "pending" as const };
      }
      const { undo, change } = apply(args.person, args.botId, operations);
      const messageId = append(args, { ...request, result: { state: "applied" }, ...(change ? { change } : {}), ...(undo ? { undo } : {}) },
        { title: say("server.org.changedTitle"), subtitle: detail, options: [], answered: "allow", autoApplied: true });
      noteCard({ threadId: args.threadId, requestId: request.requestId, nodes: (change ? changes.find(change)?.operations ?? [] : []).flatMap(nodesOf), undoable: Boolean(undo && change), ...(change ? { change } : {}) });
      return { requestId: request.requestId, messageId, title: say("server.org.changedTitle"), summary: say("server.org.changedTitle"), detail, applied: true, state: "applied" as const };
    },

    /** A groups card that waits, for who asked: what its yes would do now. Security: told to who may answer it on the
     * conversation and to nobody else; null to them. `closed` once there is nothing to answer. */
    pending({ threadId, requestId, person }: { threadId: string; requestId: string; person: string }): StudioAsk | "closed" | null {
      const card = find(threadId, requestId)?.card, request = card?.orgRequest;
      if (!card || !request || card.answered || card.dismissed || card.expired) return "closed";
      if (request.person !== person || !studio()?.viewer(person)?.visible.thread(threadId)) return null;
      const unread: StudioAsk = { threadId, requestId, reason: request.reason, nodes: [], preview: null };
      try {
        const { preview, moves } = look(person, request.operations);
        return { ...unread, nodes: [...new Set((preview.kept as StoredOperation[]).flatMap(nodesOf))], preview: {
          // No mark: the yes is the card's own answer.
          mark: "", confirm: true, lines: preview.lines, shown: preview.shown, undoable: preview.undoable, warnings: preview.warnings,
          gains: moves.flatMap((one) => one?.gains ?? []), losses: moves.flatMap((one) => one?.losses ?? []), hidden: moves.some((one) => !one || one.hidden),
        } };
      } catch (error) {
        // One card's preview never takes the other requests of the map with it.
        if (!(error instanceof OrgError || error instanceof OrgSetupError)) console.error(`studio: a groups card's preview could not be read (${error instanceof Error ? error.message : "unknown"})`);
        return unread;
      }
    },

    /** Null when no groups card has this id. */
    respond({ threadId, requestId, behavior, person }: { threadId: string; requestId: string; behavior: string; person: string }): Answer | null {
      const message = find(threadId, requestId), card = message?.card, request = card?.orgRequest;
      if (!message || !card || !request) return null;
      if (behavior !== "allow" && behavior !== "deny") return { status: 400, body: { error: "Answer with Confirm or Cancel." } };
      if (request.person !== person) return { status: 403, body: { error: "Only the person who asked can answer this." } };
      if (card.answered || card.dismissed || card.expired) return { status: 200, body: { ok: true, outcome: request.result?.state === "applied" ? "allowed-once" : "rejected", alreadySettled: true } };
      let result: NonNullable<OrgRequestCard["result"]> = { state: "denied" }, change: string | undefined;
      if (behavior === "allow") {
        try {
          ({ change } = apply(person, request.botId, request.operations));
          result = { state: "applied" };
        } catch (error) {
          if (!(error instanceof OrgError || error instanceof OrgSetupError)) throw error;
          // This file's own refusals at this point: a name two groups took, or a text changed, since the card was shown.
          result = { state: "failed", error: sayTo(person)(error instanceof OrgError ? ORG_REFUSAL_LINES[error.code] : error.line) };
        }
      }
      store.patchMessage(threadId, message.id, { card: { ...card, ...(result.state === "failed" ? { expired: true, options: [], held: result.error } : { answered: behavior }), orgRequest: { ...request, ...(change ? { change } : {}), result } } });
      return { status: 200, body: { ok: true, outcome: result.state === "applied" ? "allowed-once" : "rejected", result, alreadySettled: false } };
    },

    /** Takes back what applied at once, while what it touched is still as it left it. Security: once it is no longer just
     * done, only what takes away what the change gave: a card shows no preview, so it gives nothing back later. */
    undo({ threadId, requestId, person }: { threadId: string; requestId: string; person: string | undefined }): Undone {
      const message = find(threadId, requestId), card = message?.card, request = card?.orgRequest;
      if (!message || !card?.autoApplied || !request?.undo || !request.change) return { claimed: false };
      if (card.undone) return { claimed: true, state: "already_undone" };
      const no = (error: string, status = 409, stale?: true): Undone => ({ claimed: true, state: "invalid", error, status, ...(stale ? { stale } : {}) });
      if (!person || request.person !== person) return no("Only the person who asked can undo this.", 403);
      let note = "";
      const settle = (state: "undone" | "already_undone"): Undone => {
        store.patchMessage(threadId, message.id, { card: { ...card, undone: true, ...(note ? { undoneNote: note } : {}) } });
        return { claimed: true, state };
      };
      // Undone from the screen meanwhile.
      const made = changes.find(request.change);
      if ((made?.undoneAt ?? null) !== null) return settle("already_undone");
      const moved = since(person, request.change);
      if (moved !== null) return no(moved, 409, true);
      try {
        if ((!made || now() - made.at > OWN_UNDO_MS) && look(person, request.undo).gives) {
          if (made) store.patchMessage(threadId, message.id, { card: { ...card, orgRequest: { ...request, undoLate: true } } });
          return no(sayTo(person)("server.org.undoLate"));
        }
        run(person, request.undo, ({ notices = [] }) => {
          changes.undone(request.change!, personId(person));
          note = notices.join("\n");
        });
      } catch (error) {
        if (!(error instanceof OrgError || error instanceof OrgSetupError)) throw error;
        return no(sayTo(person)(error instanceof OrgError ? ORG_REFUSAL_LINES[error.code] : error.line));
      }
      return settle("undone");
    },
  };
}

export type OrgSetupRequests = ReturnType<typeof createOrgSetupRequests>;
