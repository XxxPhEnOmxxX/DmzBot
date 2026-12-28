// What the Automations screen shows of unattended work (ADR 0021, "Evento de acompanhamento"). Every neighbour writes
// through `record`, which joins the same event of one run into one line with a count.
// Security invariant: no field carries conversation content, a key or a full address; unknown fields are dropped.
import { readFileSync } from "node:fs";
import { z } from "zod";

import { MANDATE_CLASSES } from "../../shared/mandate.ts";
import { writeFileAtomic } from "../atomic.ts";

const eventSchema = z.object({
  at: z.number(),
  type: z.enum(["mandate-refused", "mandate-waiting", "mandate-answered", "gate-refused", "outside-content-read", "data-egress", "group-without-responsible", "resource-revoked", "peer-asked", "provider-refused"]),
  subject: z.object({ kind: z.enum(["routine", "webhook", "app", "channel", "messenger", "external-agent", "group", "link", "demand"]), id: z.string() }),
  responsible: z.string().optional(),
  runId: z.string().optional(),
  threadId: z.string().optional(),
  /** What a mandate event was about; "native" is a command, a file or a click. */
  cls: z.enum([...MANDATE_CLASSES, "native"]).optional(),
  tool: z.string().optional(),
  source: z.string().optional(),
  /** The agent link a refused request would have gone through: the network shows it there too. */
  link: z.string().optional(),
  /** A code the screen translates. */
  reason: z.string().optional(),
  needsAttention: z.boolean(),
});
export type WorkEvent = z.infer<typeof eventSchema>;
export type WorkLine = WorkEvent & { count: number };

const fileSchema = z.object({ v: z.literal(1), events: z.array(eventSchema.extend({ count: z.number() })), told: z.array(z.string()) });
const KEPT = 5_000;

const sameAs = (event: WorkEvent) => JSON.stringify([event.type, event.subject.kind, event.subject.id, event.runId, event.cls, event.tool, event.source, event.reason]);
/** A resource taken is one line per automation and resource, however it was taken and however often. */
const sameResource = (event: WorkEvent) => JSON.stringify([event.type, event.subject.kind, event.subject.id, event.source]);

export function createAutomationLog({ file, max = KEPT }: { file: string; max?: number }) {
  let events: WorkLine[] = [];
  let told: string[] = [];
  try {
    const saved = fileSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    if (saved.success) ({ events, told } = saved.data);
  } catch {
    // none yet, or unreadable: an empty log
  }
  const save = () => writeFileAtomic(file, JSON.stringify({ v: 1, events, told }), { mode: 0o600 });
  /** The same as claimNotice, of several at once: true when one of them is new. */
  function claimAny(keys: readonly string[]): boolean {
    const fresh = keys.filter((key) => !told.includes(key));
    if (fresh.length === 0) return false;
    told = [...told, ...fresh].slice(-max);
    save();
    return true;
  }

  return {
    record(event: WorkEvent): void {
      const clean = eventSchema.parse(event);
      const line = clean.type === "resource-revoked" ? events.find((one) => sameResource(one) === sameResource(clean))
        : clean.runId ? events.find((one) => sameAs(one) === sameAs(clean)) : undefined;
      if (line) Object.assign(line, { at: clean.at, needsAttention: clean.needsAttention, count: line.count + 1, ...(clean.type === "resource-revoked" ? { reason: clean.reason, responsible: clean.responsible } : {}) });
      else events = [...events, { ...clean, count: 1 }].slice(-max);
      save();
    },
    events: (): readonly WorkLine[] => events,
    /** True the first time it is asked about a run, across restarts: its responsible is told once. */
    claimNotice(runId: string): boolean {
      return claimAny([runId]);
    },
    claimAny,
  };
}

/** What a notice about a turn DmzBot woke is once for: each demand it was woken for or, with none left, the automation. */
export const wokenKeys = (demands: readonly string[], subject: { kind: string; id: string } | undefined): string[] =>
  demands.length ? demands.map((id) => `demand:${id}`) : subject ? [`${subject.kind}:${subject.id}`] : [];

export type AutomationLog = ReturnType<typeof createAutomationLog>;
