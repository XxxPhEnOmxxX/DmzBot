/** The mandate of an automation (ADR 0021): what it may do with nobody watching, given beforehand by its responsible. It
 * only narrows what they may do; it never grants. server/host/mandate.ts decides with it. */
import { z } from "zod";

import type { ActionClass } from "./action-class.ts";

export const MANDATE_CLASSES = ["send-pay", "write", "delete", "grant-access"] as const satisfies readonly ActionClass[];
const classSchema = z.enum(MANDATE_CLASSES);
const id = z.string().min(1).max(200);
/** One page the automation may make public and keep up to date (ADR 0026): this bot, publishing exactly this file or
 * folder of its own, for this many days (null: no date). */
const publicPage = z.strictObject({ bot: id, source: z.string().min(1).max(1024), days: z.number().int().min(1).max(3650).nullable() });

export const mandateSchema = z.strictObject({
  classes: z.array(classSchema),
  /** Commands, files and clicks, which no class can tell apart: the bot's level ("free") or refused. */
  native: z.enum(["free", "refused"]),
  /** What happens to an action outside the mandate. */
  outside: z.enum(["refuse", "wait"]),
  waitMinutes: z.number().int().min(1).max(7 * 24 * 60).optional(),
  /** The responsible's own class for a tool of an MCP server or app. */
  overrides: z.array(z.strictObject({ tool: id, server: id.optional(), cls: z.union([classSchema, z.literal("read")]) })).optional(),
  /** Extension point of the agent network (ADR 0023): whom it may ask through a link. Read by `askPeer` once 2026-12-13-14 L8
   * arrives. */
  mayAsk: z.array(z.strictObject({ kind: z.enum(["bot", "group"]), id })).optional(),
  publicPages: z.array(publicPage).max(50).optional(),
});
export type Mandate = z.infer<typeof mandateSchema>;
export type Peer = NonNullable<Mandate["mayAsk"]>[number];

/** What the server can name the origin of unattended work as (the automation log's subjects). */
export interface WorkSubject { kind: "routine" | "webhook" | "app" | "channel" | "external-agent" | "group" | "link"; id: string }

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
}

export type MandateRefusal =
  | "outside-mandate" | "outside-link" | "responsible-lacks" | "bot-rule" | "no-answer" | "unknown-mandate";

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
}
