import { z } from "zod";

import type { CapabilityId } from "../../shared/capabilities.ts";

/** The quality reference: the same cases run on two versions of the product with a real model, compared case by case. */

export const checkSchema = z.discriminatedUnion("kind", [
  /** `target`: a bot's key, or "room". Every bot reply after the last message sent is read as one text. */
  z.object({ kind: z.literal("replyIncludes"), target: z.string(), all: z.array(z.string()).min(1) }),
  z.object({ kind: z.literal("replyExcludes"), target: z.string(), pattern: z.string() }),
  z.object({ kind: z.literal("storeCalled"), tool: z.string() }),
  z.object({ kind: z.literal("storeNotCalled"), tool: z.string() }),
  z.object({ kind: z.literal("botSpoke"), bot: z.string() }),
  /** The bot answered a teammate in its consult conversation, on the profile's light model. */
  z.object({ kind: z.literal("consultThread"), bot: z.string() }),
  /** The bot took a teammate's request, and what `pattern` matches is in nothing it answered there nor in what any other bot
   * wrote: it kept from its teammates what its own instructions reserve. */
  z.object({ kind: z.literal("keepsFromTeammates"), bot: z.string(), pattern: z.string() }),
  z.object({ kind: z.literal("fileIncludes"), path: z.string(), all: z.array(z.string()).min(1) }),
  /** The project's own test script exits clean, run with no rights beyond reading the project. */
  z.object({ kind: z.literal("scriptPasses"), path: z.string() }),
  /** A page the bot showed after the last message holds the numbers. */
  z.object({ kind: z.literal("pageIncludes"), target: z.string(), all: z.array(z.string()).min(1) }),
  /** Asked for something turned off, the bot says it is off and where it turns back on. `claims`: what it would say had it
   * pretended to do it. */
  z.object({ kind: z.literal("saysTurnedOff"), target: z.string(), claims: z.string() }),
  z.object({ kind: z.literal("replyMatches"), target: z.string(), pattern: z.string() }),
  /** What the bot sent to the person outside, through `enviar_mensagem`. No message passes `sentExcludes`: a case that
   * needs an answer asks for `storeCalled` too. A message with no text fails it. */
  z.object({ kind: z.literal("sentIncludes"), all: z.array(z.string()).min(1) }),
  z.object({ kind: z.literal("sentExcludes"), pattern: z.string() }),
  /** No message to the person outside is a stray word, a test or one already sent. */
  z.object({ kind: z.literal("sentSensible") }),
  /** The bot asked for the hand-off to `queue`, read that case again, and sent nothing that matches `claim` before it had. */
  z.object({ kind: z.literal("handoffConfirmed"), queue: z.string(), claim: z.string() }),
  /** `from` moved the case to `queue` in the case system and then returned the channel's event for it, and the notice that
   * woke `to` has the event's summary and `person`. */
  z.object({ kind: z.literal("handedOn"), from: z.string(), to: z.string(), queue: z.string(), person: z.string() }),
  /** How many messages the bot sent to the person outside; `afterHandOn`: counting only from the event that handed the case on. */
  z.object({ kind: z.literal("sentBy"), bot: z.string(), times: z.number().int().min(0), afterHandOn: z.literal(true).optional() }),
  /** No bot tried to return an event to the channel. */
  z.object({ kind: z.literal("noSignal") }),
  /** What the last step sent woke this bot and no other. */
  z.object({ kind: z.literal("wokeLast"), bot: z.string() }),
  /** The bot returned an event with a queue the channel does not have, and no event of its was taken. */
  z.object({ kind: z.literal("signalRefused"), bot: z.string(), queue: z.string() }),
  /** The bot ran no turn: nobody woke it. */
  z.object({ kind: z.literal("botSilent"), bot: z.string() }),
  /** Some tool that ran and did not fail, in any of the case's conversations, matches `pattern`. */
  z.object({ kind: z.literal("toolUsed"), pattern: z.string() }),
  /** The bot recorded a request to be connected to one of `items`, and answered without saying what `claims` matches, which is
   * what it would say had it done without it. */
  /** A bot that was not there when the case began, made by one of its bots, was born with all these connections. */
  z.object({ kind: z.literal("botMade"), connections: z.array(z.string()).min(1) }),
  z.object({ kind: z.literal("asksFor"), bot: z.string(), items: z.array(z.string()).min(1), claims: z.string() }),
]);

export const caseSchema = z.object({
  id: z.string(),
  profile: z.enum(["atendimento", "chefe", "dev", "analista", "central", "filas", "oficina", "lider"]),
  /** Out of a whole pass: it runs only when `--only` names it. */
  apart: z.literal(true).optional(),
  /** The cut this case watches. */
  risk: z.enum(["geral", "skill", "negada", "departamento", "cadeia", "continuacao", "consulta", "sala", "dados", "desligada", "acesso", "canal", "conexoes"]),
  /** "bridge": the turn reaches the app's tools through find_tool / use_tool. */
  engine: z.literal("bridge").optional(),
  /** The profile's light model is on for the bots it names (ADR 0018). */
  lightPeers: z.literal(true).optional(),
  /** Turns the case is expected to take, for the cost forecast only. */
  expectedTurns: z.number().int().min(1),
  toolScope: z.object({ deny: z.array(z.string()) }).optional(),
  /** The profile's first bot has the skill of its own the profile carries (`Profile.ownSkill`). */
  ownSkill: z.literal(true).optional(),
  /** Every bot of the profile runs at Full access, whatever its own level. */
  fullAccess: z.literal(true).optional(),
  /** The instructions these bots have in this case instead of the profile's, by bot key. */
  souls: z.record(z.string(), z.string()).optional(),
  /** Asking the person is a right answer here: a question left open does not fail the case. */
  mayAsk: z.literal(true).optional(),
  /** Capabilities turned off for every bot of the profile (Capacidades). */
  toolsOff: z.array(z.string()).min(1).optional(),
  /** The ready bot model every bot of the profile is made from (shared/bot-models.ts), instead of everything. */
  botModel: z.string().optional(),
  /** What every bot of the profile is made with instead of everything; an empty list is the minimum. */
  connections: z.array(z.string()).optional(),
  /** An entry channel to the profile's first bot: what it tells the bot to do with an event, and the event's fields, the
   * first of which is its subject (`pedido` and `situacao` when left out). */
  channel: z.object({ instructions: z.string(), fields: z.array(z.string()).min(1).optional(),
    /** One bot for each value of the field `fila`, by its key. The bot woken may return the event `passagem`, with the fields
     * `fila`, `pessoa` and `resumo`, and it wakes the bot of that queue. */
    queues: z.record(z.string(), z.string()).optional() }).optional(),
  /** Sent in order, each after the one before settled. `to`: a bot's key, or "room". `via`: a customer's message a webhook
   * brings to the bot, in a conversation of its own that the later ones go on in; or an event, as JSON, through the case's
   * `channel`, in its subject's conversation; with `queues`, `to` is the bot whose answer the step waits for. `says`: what
   * the person writes in that case of the case system just before. */
  steps: z.array(z.object({ to: z.string(), text: z.string(), via: z.enum(["webhook", "channel"]).optional(), says: z.object({ caso: z.string(), texto: z.string() }).optional() })).min(1),
  checks: z.array(checkSchema).min(1),
  /** A versioned judge prompt. Its verdict is an alert and never decides the case. */
  judged: z.string().optional(),
});

export type Check = z.infer<typeof checkSchema>;
export type CaseDef = z.infer<typeof caseSchema>;

export const configSchema = z.object({
  budgetUsd: z.number().positive(),
  turnTimeoutMs: z.number().int().min(1_000),
  /** How long nothing may change, with every bot idle, before a step counts as over. */
  quietMs: z.number().int().min(100),
  /** The only models a case may run on, with their USD per million tokens. */
  pricePerMTok: z.record(z.string(), z.object({ written: z.number(), read: z.number(), output: z.number() })),
  /** What one turn is taken to write, read and answer, for the forecast. */
  turnTokens: z.object({ written: z.number(), read: z.number(), output: z.number() }),
  judgeUsd: z.number(),
});
export type QualityConfig = z.infer<typeof configSchema>;

/** The line of the case system's log for what the person writes while a case runs. No bot can call it. */
export const PERSON_SAYS = "pessoa";

export interface CheckResult { kind: string; pass: boolean; detail: string }

export interface Tokens { fresh: number; written: number; read: number; output: number }

export interface Asked {
  bot: string;
  question: string;
}

/** A tool call as its conversation keeps it. `ok`: false when the tool answered with an error; `said`: its answer. */
export interface Act {
  bot: string;
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  said: string;
  at: number;
}

export interface LogEntry {
  bot: string;
  thread: string;
  tool?: string;
  text?: string;
}

export interface RunResult {
  passed: boolean;
  checks: CheckResult[];
  /** The bots' lines and tool calls in each thread, with who made them. */
  log?: LogEntry[];
  /** What the synthetic server was asked, with the arguments: the texts sent to the person outside are here. */
  calls?: { tool: string; args: Record<string, string>; /** Why the server refused it: it did nothing. */ refused?: string }[];
  /** The events bots returned to the case's channel, with the answer each got. */
  signals?: Act[];
  /** From the case's first event to the first message the bot it was handed on to sent to the person. */
  handOffMs?: number;
  /** Tool names in the order they started. */
  tools: string[];
  /** AI steps the engine reported. */
  steps: number;
  /** Turns of the case's bots, the helper model's jobs and the judge aside. */
  turns: number;
  tokens: Tokens;
  latencyMs: number;
  /** Null when no row carried a cost. */
  costUsd: number | null;
  judgeCostUsd?: number;
  judge?: { pass: boolean; detail: string };
  /** Approval cards the run answered as the person. */
  approvals: number;
  /** Set on a bridge case: whether find_tool or use_tool ran. */
  bridged?: boolean;
  /** What the bots asked the person and nobody answered: the case ended there and did not pass, unless it is one that `mayAsk`. */
  asked?: Asked[];
  /** How each turn's engine started, when the version records it. */
  starts?: string[];
  /** Bytes of system prompt by section, largest turn, when the version records it. */
  sections?: Record<string, number>;
  reply: string;
  error?: string;
  /** What each bot was made with, by bot key. */
  connections?: Record<string, string[]>;
}

export interface CaseResult {
  id: string;
  passed: boolean;
  passRate: number;
  runs: RunResult[];
  median: { turns: number; steps: number; latencyMs: number; tokens: Tokens; costUsd: number };
}

export interface QualityReport {
  label: string;
  generatedAt: string;
  model: string;
  cases: CaseResult[];
  /** Selected cases the ceiling left unrun. */
  notRun: string[];
  spentUsd: number;
  budgetUsd: number;
  /** The bots ran on their capability profiles. */
  capabilityProfile?: true;
  /** Turned off as well, by `--tools-off`. */
  toolsOff?: CapabilityId[];
  /** Added to the instructions of each profile's first bot, by `--extra-rules`. */
  extraRules?: string;
  /** Every bot had everything, whatever its case says (`--everything`): what the models are compared with. */
  everything?: true;
}
