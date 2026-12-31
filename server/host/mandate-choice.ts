// The mandate a bot's automation call asks for (ADR 0021, 3.3 and 3.5; 2026-12-14-28). Nothing here gives one: it hands
// the choice to host/mandate-tool.ts once the automation is saved, which narrows at once and asks with a card to widen.
// Security invariants: the classes come from a closed list, what only the screen sets is refused, and only the
// responsible person is told what an automation may do.
import { z } from "zod";

import { MANDATE_CLASSES, type Mandate } from "../../shared/mandate.ts";
import type { MandateTool, MandateTurn } from "./mandate-tool.ts";

const asked = z.strictObject({
  classes: z.array(z.enum(MANDATE_CLASSES)),
  native: z.enum(["free", "refused"]).default("refused"),
  outside: z.enum(["refuse", "wait"]).default("refuse"),
  waitMinutes: z.number().int().min(1).max(7 * 24 * 60).optional(),
  // Absent keeps the ones it has; an empty list removes them.
  mayAsk: z.array(z.strictObject({ kind: z.literal("bot"), id: z.string().min(1).max(200) })).max(50).optional(),
  // Always the automation's own bot's pages; absent keeps the ones it has.
  public_pages: z.array(z.strictObject({ source: z.string().min(1).max(1024), days: z.number().int().min(1).max(3650).nullable().default(null) })).max(50).optional(),
});

/** How one is written: told in the answers, so the tool definitions carry only the field (they ride every turn). */
const HOW = "mandate is {classes: any of send-pay (send and pay), write (save and change), delete, grant-access (give access); native: free|refused (commands, files, browser); outside: refuse|wait; mayAsk: [{kind: \"bot\", id}], agents a link lets it ask; public_pages: [{source: the file or folder, days}], the only pages it may make public.}.";
const NOT_A_MANDATE = `That is not a mandate, so none was given. ${HOW}`;
const CARD = "A card asks the person to confirm what it may do by itself. That is not given yet: do not say it is.";
const NOW = "What it may do by itself is set now.";
const LATER = "Its mandate was not set: the change still waits for the person. After they confirm it, call trigger action=update with its trigger_id and mandate.";
const NONE = `Created with no mandate: by itself it may only read and reply. Ask the responsible which classes to allow, explaining each from the task, then call trigger action=update with its trigger_id and mandate. ${HOW}`;

const CHANNEL_NONE = `It has no mandate: by itself it may only read and reply. Ask the responsible which classes to allow, explaining each from the task, then call event_flow action=turn_on again with mandate. ${HOW}`;

type Turn = Omit<MandateTurn, "unattended">;
/** A trigger request as parsed (trigger-tools.ts). */
type Request = { mandate?: unknown } & (
  | { kind: "schedule"; proposal: { action: string; routineId?: string; changes?: unknown } }
  | { kind: "webhook"; operation: { action: string; webhookId?: string; changes?: unknown } }
  | { kind: "app"; operation: { action: string; triggerId?: string; changes?: unknown } });

export interface MandateChoiceDeps {
  tool: Pick<MandateTool, "request">;
  item(id: string): { createdBy?: string; botId: string } | undefined;
  get(id: string): Mandate | undefined;
  unattended(turn: Turn): boolean;
}

const partsOf = (request: Request) => request.kind === "schedule" ? { ...request.proposal, id: request.proposal.routineId }
  : request.kind === "webhook" ? { ...request.operation, id: request.operation.webhookId } : { ...request.operation, id: request.operation.triggerId };

/** A mandate as the agent reads and writes it. */
function told(mandate: Mandate): Mandate {
  const { publicPages, ...rest } = mandate;
  return publicPages ? { ...rest, public_pages: publicPages.map(({ source, days }) => ({ source, days })) } as Mandate : mandate;
}

export function createMandateChoice(deps: MandateChoiceDeps) {
  function ask(turn: Turn, id: string, { public_pages, mayAsk: names, ...chosen }: z.infer<typeof asked>) {
    // A conversation cannot write overrides, the names it does not give or whom it writes to outside, so it must not erase them.
    const { overrides, mayAsk: named, publicPages: had, writeOutside } = deps.get(id) ?? {};
    const mayAsk = names ? (names.length ? names : undefined) : named;
    const botId = deps.item(id)?.botId;
    const publicPages = public_pages ? botId && public_pages.length ? public_pages.map((page) => ({ bot: botId, ...page })) : undefined : had;
    const mandate = { ...chosen, ...(overrides && { overrides }), ...(mayAsk && { mayAsk }), ...(publicPages && { publicPages }), ...(writeOutside && { writeOutside }) };
    return deps.tool.request({ ...turn, unattended: deps.unattended(turn) }, id, mandate).is;
  }

  function note(turn: Turn, request: Request, body: Record<string, unknown>): string | undefined {
    const { action, id } = partsOf(request);
    if (action !== "create" && action !== "update") return;
    const result = (body.result ?? body) as { state?: string; resultId?: string };
    const saved = result.state === "applied" ? result.resultId ?? id : undefined;
    if (request.mandate === undefined) {
      return action === "create" && saved && deps.item(saved)?.createdBy ? NONE : undefined;
    }
    const mandate = asked.safeParse(request.mandate);
    if (!mandate.success) return NOT_A_MANDATE;
    if (!saved) return LATER;
    try {
      return ask(turn, saved, mandate.data) === "asks" ? CARD : NOW;
    } catch (error) {
      return `Its mandate was not set: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  return {
    /** The reply of a trigger request, with what became of its mandate. */
    wrap<R>(json: (res: R, status: number, body: unknown) => void, request: Request, turn: Turn) {
      return (res: R, status: number, body: unknown): void => {
        const said = status === 201 ? note(turn, request, body as Record<string, unknown>) : undefined;
        json(res, status, said ? { ...(body as object), mandateNote: said } : body);
      };
    },

    /** An update that names only the mandate changes nothing else; null for every other request. */
    alone(request: Request, turn: Turn): { status: number; body: Record<string, unknown> } | null {
      const { action, id, changes } = partsOf(request);
      if (action !== "update" || request.mandate === undefined || Object.keys((changes as object | undefined) ?? {}).length) return null;
      const mandate = asked.safeParse(request.mandate);
      if (!mandate.success) return { status: 400, body: { error: NOT_A_MANDATE } };
      try {
        const is = ask(turn, id ?? "", mandate.data);
        return { status: 201, body: { state: is === "asks" ? "asks" : "applied", mandate: is } };
      } catch (error) {
        return { status: (error as { status?: number }).status ?? 400, body: { error: error instanceof Error ? error.message : String(error) } };
      }
    },

    /** An entry channel's: event_flow turns it on, so it says and reads the mandate there. */
    channel(turn: Turn) {
      const mine = (id: string) => Boolean(turn.actor && deps.item(id)?.createdBy === turn.actor);
      return {
        said(id: string, chosen: unknown): string {
          if (chosen === undefined) return mine(id) && !deps.get(id) ? CHANNEL_NONE : "";
          return note(turn, { kind: "webhook", operation: { action: "update", webhookId: id }, mandate: chosen }, { state: "applied" })!;
        },
        of: (id: string): Mandate | undefined => { const had = mine(id) ? deps.get(id) : undefined; return had && told(had); },
      };
    },

    /** Each automation of `actor`'s with its mandate. */
    listed<T extends { id: string }>(triggers: readonly T[], actor: string | undefined): Array<T & { mandate?: Mandate }> {
      return triggers.map((one) => {
        const mandate = actor && deps.item(one.id)?.createdBy === actor ? deps.get(one.id) : undefined;
        return mandate ? { ...one, mandate: told(mandate) } : one;
      });
    },
  };
}

export type MandateChoice = ReturnType<typeof createMandateChoice>;
