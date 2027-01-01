/** The mandate of an automation (ADR 0021): what it may do with nobody watching, given beforehand by its responsible. It
 * only narrows what they may do; it never grants. server/host/mandate.ts decides with it. */
import { z } from "zod";

import type { ActionClass } from "./action-class.ts";
import { isCallingCode } from "./calling-codes.ts";

export const MANDATE_CLASSES = ["send-pay", "write", "delete", "grant-access"] as const satisfies readonly ActionClass[];
const classSchema = z.enum(MANDATE_CLASSES);
const id = z.string().min(1).max(200);
/** One page the automation may make public and keep up to date (ADR 0026): this bot, publishing exactly this file or
 * folder of its own, for this many days (null: no date). */
const publicPage = z.strictObject({ bot: id, source: z.string().min(1).max(1024), days: z.number().int().min(1).max(3650).nullable() });

const words = z.string().trim().min(1).max(300);
/** The most new people a day one authorisation may name; the screen offers no more. */
export const WRITE_OUTSIDE_PER_DAY_MAX = 1000;
/** Writing first to people outside (spec 2026-12-27-97, U2): to whom, why they expect it, where their number comes from
 * and how many a day. Given on the screen alone; absent, the automation writes to none. */
const writeOutside = z.strictObject({
  to: words,
  reason: words,
  source: z.discriminatedUnion("kind", [z.strictObject({ kind: z.literal("event"), field: id }), z.strictObject({ kind: z.literal("tool"), tool: id, server: id.optional() })]),
  perDay: z.number().int().min(1).max(WRITE_OUTSIDE_PER_DAY_MAX),
  /** The country code of the numbers the source brings without one; absent, such a number proves nothing. */
  defaultCountry: z.string().refine(isCallingCode, "not a country calling code").optional(),
  /** Who authorises declares that these people agreed to receive messages; a channel that starts only by an approved
   * template takes nothing from an automation without it (spec 2026-12-27-98, section 6). */
  agreed: z.literal(true).optional(),
});

export const mandateSchema = z.strictObject({
  classes: z.array(classSchema),
  /** Commands, files and clicks, which no class can tell apart: the bot's level ("free") or refused. */
  native: z.enum(["free", "refused"]),
  /** What happens to an action outside the mandate. */
  outside: z.enum(["refuse", "wait"]),
  waitMinutes: z.number().int().min(1).max(7 * 24 * 60).optional(),
  /** The responsible's own class for a tool of an MCP server or app. */
  overrides: z.array(z.strictObject({ tool: id, server: id.optional(), cls: z.union([classSchema, z.literal("read")]) })).optional(),
  /** Whom it may ask through a link (ADR 0023), read by `askPeer`; the link is still needed. */
  mayAsk: z.array(z.strictObject({ kind: z.enum(["bot", "group"]), id })).optional(),
  publicPages: z.array(publicPage).max(50).optional(),
  writeOutside: writeOutside.optional(),
});
export type Mandate = z.infer<typeof mandateSchema>;

/** The same field or tool, whatever the order of the keys. */
const sameSource = (one: NonNullable<Mandate["writeOutside"]>["source"], other: NonNullable<Mandate["writeOutside"]>["source"]) =>
  one.kind === "event" ? other.kind === "event" && one.field === other.field : other.kind === "tool" && one.tool === other.tool && one.server === other.server;

/** Whether writing to people outside stays as it was, but for a lower limit, or is taken away. */
export function writesNoMore(next: Mandate["writeOutside"], was: Mandate["writeOutside"]): boolean {
  if (!next) return true;
  return Boolean(was) && next.to === was!.to && next.reason === was!.reason && sameSource(next.source, was!.source) && next.perDay <= was!.perDay
    && (next.defaultCountry === undefined || next.defaultCountry === was!.defaultCountry)
    && (next.agreed === undefined || next.agreed === was!.agreed);
}

/** The tools of one connected app an automation may name as the source of a number, by the names people read. */
export interface SourceApp { app: string; tools: { slug: string; name: string }[] }

/** The ready-made mandate this one is (ADR 0021, 3.2); "own" when someone chose each part, "none" when there is none. */
export type MandateModel = "read" | "operate" | "all" | "own" | "none";
export function mandateModel(mandate: Pick<Mandate, "classes" | "native"> | undefined): MandateModel {
  if (!mandate) return "none";
  const held = MANDATE_CLASSES.filter((one) => mandate.classes.includes(one)).join(), free = mandate.native === "free";
  if (held === MANDATE_CLASSES.join()) return free ? "all" : "own";
  return free ? "own" : held === "" ? "read" : held === "send-pay,write" ? "operate" : "own";
}
export type Peer = NonNullable<Mandate["mayAsk"]>[number];

/** What the server can name the origin of unattended work as (the automation log's subjects). */
export const WORK_KINDS = ["routine", "webhook", "app", "channel", "messenger", "messenger-trigger", "external-agent", "group", "link", "demand"] as const;
export interface WorkSubject { kind: (typeof WORK_KINDS)[number]; id: string }

export interface TurnRef { botId: string; threadId: string; generation: string }

export interface ActionAsk extends TurnRef {
  /** "native": a command, a file or a click of the engine. */
  cls: ActionClass | "native";
  tool: string;
  /** The MCP server or connected app, when there is one. */
  server?: string;
  /** A short name of what is acted on, never the content. Derived from `args` when absent. */
  target?: string;
  /** The call's arguments: never kept, only a keyed hash that tells this call from another and a short readable target. */
  args?: unknown;
  /** Asking again after a wait: the answer is never "wait". */
  pendingId?: string;
  /** The same call, asked about once more right before it goes. */
  again?: true;
  /** The engine's own request, which nothing the bot or the person allows beforehand answered: a card would open. */
  opensCard?: true;
}

export type MandateRefusal =
  | "outside-mandate" | "outside-link" | "responsible-lacks" | "bot-rule" | "no-answer" | "unknown-mandate"
  /** In a turn the server woke a bot for (ADR 0036): it waits for a yes, or had a no. */
  | "asks-first" | "said-no";

export type MandateAnswer =
  | { kind: "not-unattended" }
  | { kind: "allow" }
  | { kind: "refuse"; reason: MandateRefusal; message: string }
  | { kind: "wait"; pendingId: string };

/** What the mandate says of one public page; asking changes nothing. */
export type PageAnswer =
  | { kind: "not-unattended" }
  | { kind: "allow"; automation: string; days: number | null }
  | { kind: "outside"; reason: MandateRefusal; wait: boolean };

export type SettledAnswer = Extract<MandateAnswer, { kind: "allow" | "refuse" }>;

export interface UnattendedTurn {
  /** Absent when the server knows no automation behind the turn; a gate then records nothing. */
  subject?: WorkSubject;
  responsible?: string;
  runId?: string;
  override(tool: string, server?: string): ActionClass | "read" | undefined;
  /** The server woke the bot for what a person asked: the bot's level decides as if they were there, and what would open a
   * card waits for them instead. */
  woken?: { opensCard(action: ActionAsk): boolean; /** Only a card of theirs does this, so it waits for them to write. */ needsPerson(): void };
}
