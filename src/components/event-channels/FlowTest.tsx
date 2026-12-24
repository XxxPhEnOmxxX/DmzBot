import { useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, Minus, Plus, X } from "lucide-react";

import type { ChannelCatalog, FlowDocument, FlowProblem } from "../../../shared/event-channel";
import type { ChannelContent } from "../../../shared/event-channel-edits";
import type { ChannelSeen, ChannelTestedEvent } from "../../../shared/event-channel-view";
import { Select } from "@/components/Select";
import { cn } from "@/lib/cn";
import { whyText } from "@/lib/event-channels";
import { type AskedField, insideTypes } from "@/lib/flow-options";
import { nodeById } from "@/lib/flow-links";
import { durationText, problemText, stepName, wayText } from "@/lib/flow-words";
import { t } from "@/lib/i18n";
import type { FlowDraft, QueryOutcome, TestOutcome, TestRequest } from "@/state/flow-draft";
import { Pick } from "./controls/picks";
import { CHANNEL_AREA, CHANNEL_INPUT } from "./field";
import { SeenFields, SeenLeftOut } from "./SeenFields";
import { SlotNames } from "./slot-names";

interface FlowTestProps {
  catalog: ChannelCatalog;
  draft: Pick<FlowDraft, "content" | "test" | "query">;
  /** The event shown, for the board to light its way; null once there is none. */
  onTested: (event: ChannelTestedEvent | null) => void;
  onOpen: (step: string) => void;
}
interface Pasted { key: number; body: string; headers: string }
/** An event from inside, with what was filled in by the name the bot gives each field. */
interface Inside { key: number; inside: string; values: Readonly<Record<string, string>> }
type Tried = Pasted | Inside;

/** As many as the server takes in one test. */
const MOST = 20;
const HEADING = "text-[13px] font-medium text-ink";
const readsHeaders = ({ nodes }: FlowDocument): boolean => JSON.stringify(nodes).includes('"@header.');

function headersOf(text: string): Record<string, string> {
  return Object.fromEntries(text.split("\n").flatMap((line) => {
    const at = line.indexOf(":"), name = line.slice(0, at).trim();
    return at > 0 && name ? [[name, line.slice(at + 1).trim()]] : [];
  }));
}

function effectOf({ effect }: ChannelTestedEvent): string {
  switch (effect.is) {
    case "wake": return effect.waitMs ? t("eventChannels.test.wakeAfter", { time: durationText(effect.waitMs) }) : t("eventChannels.test.wakeNow");
    case "state": return t(`eventChannels.test.state.${effect.set}`);
    case "unexpected": return t("eventChannels.test.unexpected", { what: effect.what });
    case "ignored": { const why = whyText(effect.why), nothing = t("eventChannels.effect.ignored"); return why ? `${nothing}: ${why}` : nothing; }
  }
}
const valueOf = (value: string | number | boolean): string => (typeof value === "boolean" ? t(value ? "eventChannels.test.value.yes" : "eventChannels.test.value.no") : String(value));

/** A subject's key is the list of the values that make it. */
function subjectName(key: string): string {
  try { const parts: unknown = JSON.parse(key); return Array.isArray(parts) ? parts.map(String).join(" · ") : key; } catch { return key; }
}
/** Each way looked at, in order, and whether the event fits it. */
function waysTried(checks: NonNullable<ChannelTestedEvent["steps"][number]["checks"]>): [way: string, fits: boolean][] {
  const tried = new Map<string, boolean>();
  for (const { port, held } of checks) tried.set(port, held && (tried.get(port) ?? true));
  return [...tried];
}

/** Events a person pastes, tried on the flow as it is on screen. They live in this component alone. */
export function FlowTest({ catalog, draft: { content, test, query }, onTested, onOpen }: FlowTestProps) {
  const [events, setEvents] = useState<Tried[]>([{ key: 0, body: "", headers: "" }]), [running, setRunning] = useState<"test" | "query" | null>(null), [at, setAt] = useState(0);
  const [came, setCame] = useState<{ outcome: TestOutcome | QueryOutcome; of: ChannelContent } | null>(null);
  const [wait, setWait] = useState<"busy" | "too-soon" | null>(null);
  const who = useContext(SlotNames), id = useId(), next = useRef(1), fields = useRef<HTMLDivElement>(null), headers = readsHeaders(content.flow), asks = content.flow.nodes.some(({ poll }) => poll !== undefined), inside = insideTypes(content.flow);
  /** Those before the first one from outside, which are about nothing. */
  const outside = events.findIndex((one) => !("inside" in one)), orphans = outside < 0 ? events.length : outside;
  // A result is of the flow it was tried on.
  const outcome = came && (came.of === content || came.outcome.is === "moved") ? came.outcome : null;
  const queried = outcome?.is === "queried" ? outcome.queried : null;
  const requests = outcome?.is === "tested" ? outcome.tested : queried?.is === "read" ? queried.tested : [], outcomes = requests.flatMap((one) => (one.read ? one.events : [])), shown = outcomes[at] ?? null;
  const unread = requests.flatMap((one, index) => (one.read ? [] : [index + 1])), omitted = requests.reduce((sum, one) => sum + (one.read ? one.omitted : 0), 0);

  const tell = useRef(onTested);
  tell.current = onTested;
  useEffect(() => { tell.current(shown); }, [shown]);
  useEffect(() => () => tell.current(null), []);

  const change = (key: number, more: Partial<Pasted> | Partial<Inside>) => setEvents((all) => all.map((one) => (one.key === key ? { ...one, ...more } as Tried : one)));
  const focusOn = (index: number) => requestAnimationFrame(() => fields.current?.querySelector<HTMLElement>(`[data-test-body="${index}"], [data-test-inside="${index}"] select`)?.focus());
  async function show(kind: "test" | "query", ask: () => Promise<TestOutcome | QueryOutcome>) {
    if (running) return;
    setRunning(kind);
    const answer = await ask();
    const waits = answer.is === "queried" && answer.queried.is === "wait" ? answer.queried.why : null;
    setWait(waits);
    // Nothing was asked: what is on screen still holds.
    if (!waits) { setCame({ outcome: answer, of: content }); setAt(0); }
    setRunning(null);
  }
  function run(event: FormEvent) {
    event.preventDefault();
    if (orphans) { focusOn(0); return; }
    const sent = events.map((one): TestRequest => {
      if ("inside" in one) return { inside: one.inside, ...given(inside.find(({ type }) => type === one.inside)?.fields ?? [], one.values) };
      const { body, headers: text } = one;
      const named = headers ? headersOf(text) : {}; return { body, ...(Object.keys(named).length ? { headers: named } : {}) };
    });
    void show("test", () => test(sent));
  }
  const step = (node: string, whole = false) => {
    const one = nodeById(content.flow, node), name = one ? stepName(catalog, content.flow, one, who) : node;
    if (whole) return <button type="button" data-test-stopped={node} onClick={() => onOpen(node)} className="ui-button ui-button-sm mt-1.5 max-w-full"><span className="truncate">{t("eventChannels.test.openStep", { step: name })}</span></button>;
    return <button type="button" onClick={() => onOpen(node)} aria-label={t("eventChannels.test.openStep", { step: name })} className="max-w-full break-words rounded text-start text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-focus">{name}</button>;
  };
  const problem = (one: FlowProblem, index: number) => <li key={index}>{one.node !== undefined && nodeById(content.flow, one.node) && <>{step(one.node)}{": "}</>}{problemText(one)}</li>;

  const form = (
    <form onSubmit={run} className="space-y-3">
      <div ref={fields} className="space-y-3">{events.map((one, index) => {
        const { key } = one, number = index + 1, many = events.length > 1;
        const takeOut = many && <button type="button" aria-label={t("eventChannels.test.remove", { number })} onClick={() => { setEvents(events.filter((other) => other.key !== key)); focusOn(Math.max(0, index - 1)); }} className="ui-icon-button ui-button-ghost"><X size={14} aria-hidden="true" /></button>;
        if ("inside" in one) return <InsideEvent key={key} {...{ index, one, takeOut }} types={inside} alone={index < orphans} onChange={(more) => change(key, more)} />;
        const { body, headers: text } = one;
        return (
          <div key={key} className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={`${id}-body-${key}`} className="text-ink-secondary">{many ? t("eventChannels.test.bodyAt", { number }) : t("eventChannels.test.body")}</label>
              {takeOut}
            </div>
            <textarea id={`${id}-body-${key}`} data-test-body={index} rows={6} dir="ltr" required autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} value={body} onChange={(event) => change(key, { body: event.target.value })} className={cn(CHANNEL_AREA, "font-mono text-[12px] leading-[18px]")} />
            {headers && <>
              <label htmlFor={`${id}-headers-${key}`} className="block text-ink-secondary">{many ? t("eventChannels.test.headersAt", { number }) : t("eventChannels.test.headers")}</label>
              <textarea id={`${id}-headers-${key}`} data-test-headers={index} rows={2} dir="ltr" placeholder="X-Event: value" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} value={text} onChange={(event) => change(key, { headers: event.target.value })} className={cn(CHANNEL_AREA, "font-mono text-[12px] leading-[18px]")} />
            </>}
          </div>
        );
      })}</div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" aria-disabled={running !== null} className={cn("ui-button ui-button-md", !asks && "ui-button-primary")}>{t(running === "test" ? "eventChannels.test.running" : "eventChannels.test.run")}</button>
        {events.length < MOST && <button type="button" onClick={() => { setEvents([...events, { key: next.current++, body: "", headers: "" }]); focusOn(events.length); }} className="ui-button ui-button-md ui-button-ghost"><Plus size={14} aria-hidden="true" />{t("eventChannels.test.add")}</button>}
        {inside.length > 0 && events.length < MOST && <button type="button" onClick={() => { setEvents([...events, { key: next.current++, inside: inside[0]!.type, values: {} }]); focusOn(events.length); }} className="ui-button ui-button-md ui-button-ghost"><Plus size={14} aria-hidden="true" />{t("eventChannels.test.inside.add")}</button>}
      </div>
    </form>
  );

  return (
    <section aria-labelledby={`${id}-title`} data-flow-test="" className="space-y-4 text-[13px] leading-[18px]">
      {asks && <div data-flow-query="" className="space-y-2 border-b border-hairline/40 pb-4">
        <div>
          <h3 className={HEADING}>{t("eventChannels.query.title")}</h3>
          <p className="mt-0.5 text-ink-secondary">{t(query ? "eventChannels.query.about" : "eventChannels.query.saveFirst")}</p>
        </div>
        {query && <button type="button" aria-disabled={running !== null} onClick={() => void show("query", query)} className="ui-button ui-button-md ui-button-primary">{t(running === "query" ? "eventChannels.query.running" : "eventChannels.query.run")}</button>}
        {wait && <p role="alert" data-query-said="wait" className="text-ink">{t(`eventChannels.query.${wait}`)}</p>}
        {!wait && queried && queried.is !== "read" && queried.is !== "wait" && <p role="alert" data-query-said={queried.is} className="text-ink">{queried.is === "failed" ? t("eventChannels.query.didNot", { why: whyText(queried.why, "poll-failed") ?? t("eventChannels.query.failed") }) : t(`eventChannels.query.${queried.why}`)}</p>}
        {queried && (queried.is === "read" || queried.is === "failed") && queried.seen && <Seen seen={queried.seen} />}
      </div>}
      {/* Where the system can be asked, pasting is the other way: its form stands aside for what came. */}
      {query && asks ? <details>
        <summary className="cursor-pointer rounded font-medium text-ink focus-visible:outline-2 focus-visible:outline-focus"><h3 id={`${id}-title`} className="inline">{t("eventChannels.test.title")}</h3></summary>
        <p className="mb-3 mt-0.5 text-ink-secondary">{t("eventChannels.test.about")}</p>
        {form}
      </details> : <div>
        <h3 id={`${id}-title`} className={HEADING}>{t("eventChannels.test.title")}</h3>
        <p className="mb-3 mt-0.5 text-ink-secondary">{t("eventChannels.test.about")}</p>
        {form}
      </div>}

      {outcome && ((outcome.is !== "tested" && outcome.is !== "queried") || unread.length > 0) && <div role="alert" className="space-y-1 text-ink">
        {outcome.is === "moved" && <p>{t("eventChannels.test.moved")}</p>}
        {outcome.is === "failed" && <p className="text-danger">{outcome.error}</p>}
        {outcome.is === "problems" && <><p className="font-medium">{t("eventChannels.test.fix")}</p><ul className="list-disc space-y-0.5 ps-4">{outcome.problems.map(problem)}</ul></>}
        {unread.map((number) => <p key={number}>{t("eventChannels.test.unread", { number })}</p>)}
      </div>}
      {(outcome?.is === "tested" || queried?.is === "read") && !outcomes.length && !unread.length && <p role="status" className="text-ink-secondary">{t("eventChannels.test.nothing")}</p>}

      {outcomes.length > 1 && <div role="group" aria-label={t("eventChannels.test.results")} className="space-y-1">
        <p className={HEADING}>{t("eventChannels.test.results")}</p>
        {outcomes.map((one, index) => (
          <button key={index} type="button" data-test-outcome={index} aria-pressed={index === at} onClick={() => setAt(index)}
            className={cn("block w-full rounded-lg px-2 py-1.5 text-start focus-visible:outline-2 focus-visible:outline-focus", index === at ? "bg-raised font-medium text-ink" : "text-ink-secondary hover:bg-ink/[0.06]")}>
            {t("eventChannels.test.outcome", { number: index + 1, effect: effectOf(one) })}
          </button>
        ))}
      </div>}
      {queried?.is === "read" && queried.more > 0 && <p className="text-ink-secondary">{t(queried.more === 1 ? "eventChannels.query.more.one" : "eventChannels.query.more.other", { count: queried.more })}</p>}
      {omitted > 0 && <p className="text-ink-secondary">{t("eventChannels.test.omitted", { count: omitted })}</p>}
      {shown && <Result {...{ catalog, step }} flow={content.flow} event={shown} />}
    </section>
  );
}

/** What was filled in, as the bot would send it. An empty one is not sent. */
function given(fields: readonly AskedField[], values: Inside["values"]): { fields?: Record<string, unknown> } {
  const filled = fields.flatMap(({ at, kind }) => (values[at]?.trim() ? [[at, kind === "boolean" ? values[at] === "true" : values[at]] as const] : []));
  return filled.length ? { fields: Object.fromEntries(filled) } : {};
}

interface InsideEventProps { index: number; one: Inside; types: ReturnType<typeof insideTypes>; /** Nothing from outside comes before it. */ alone: boolean; takeOut: ReactNode; onChange: (more: Partial<Inside>) => void }
/** An event a bot or DmzBot itself would make, about the subject of the one before it. */
function InsideEvent({ index, one: { inside, values }, types, alone, takeOut, onChange }: InsideEventProps) {
  const label = t("eventChannels.test.inside.type"), fields = types.find(({ type }) => type === inside)?.fields ?? [];
  const put = (at: string, value = "") => onChange({ values: { ...values, [at]: value } });
  return (
    <div role="group" aria-label={t("eventChannels.test.bodyAt", { number: index + 1 })} data-test-inside={index} className="space-y-2">
      <div className="flex items-center justify-between gap-2"><span className="text-ink-secondary">{t("eventChannels.test.bodyAt", { number: index + 1 })}</span>{takeOut}</div>
      <label className="flex flex-col gap-1.5 text-ink-secondary"><span>{label}</span><Pick label={label} value={inside} options={types.map(({ type }) => ({ value: type, label: type }))} onChange={(next) => { if (next) onChange({ inside: next, values: {} }); }} /></label>
      {alone ? <p role="alert" className="text-danger">{t("eventChannels.test.inside.first")}</p> : <p className="text-ink-secondary">{t("eventChannels.test.inside.about")}</p>}
      {fields.map(({ at, kind, values: listed }) => {
        const common = { "data-inside-field": at, value: values[at] ?? "" }, choices = kind === "boolean" ? [["true", t("eventChannels.test.value.yes")], ["false", t("eventChannels.test.value.no")]] as const : listed.map((value) => [value, value] as const);
        const typed = { ...common, dir: "auto" as const, autoComplete: "off", spellCheck: false };
        return <label key={at} className="flex flex-col gap-1.5 text-ink-secondary"><span className="break-words">{at}</span>
          {choices.length > 0 ? <Select size="sm" className="w-full" aria-label={at} {...common} onChange={(event) => put(at, event.target.value)}><option value="">{t("eventChannels.edit.choose")}</option>{choices.map(([value, word]) => <option key={value} value={value}>{word}</option>)}</Select>
            : kind === "text" ? <textarea rows={3} {...typed} onChange={(event) => put(at, event.target.value)} className={CHANNEL_AREA} />
              : <input type="text" {...typed} onChange={(event) => put(at, event.target.value)} className={CHANNEL_INPUT} />}</label>;
      })}
    </div>
  );
}

/** What a system's answer has: names and kinds, for finding where a value is. */
function Seen({ seen: { of, count, fields, hiddenNames, leftOut } }: { seen: ChannelSeen }) {
  return (
    <div data-query-seen={of} className="space-y-1">
      <p role="status" className="font-medium text-ink">{of === "answer" ? t("eventChannels.query.answer") : t(count === 1 ? "eventChannels.query.items.one" : "eventChannels.query.items.other", { count })}</p>
      <SeenFields fields={fields} open={of === "answer"} />
      <SeenLeftOut {...{ hiddenNames, leftOut }} />
    </div>
  );
}

function Result({ catalog, flow, event, step }: { catalog: ChannelCatalog; flow: FlowDocument; event: ChannelTestedEvent; step: (node: string, whole?: boolean) => ReactNode }) {
  const { fields, steps, subject, notice, effect } = event, stopped = effect.is === "ignored" || effect.is === "unexpected" ? effect.node : undefined;
  return (
    <div data-test-result="" className="space-y-4">
      <div role="status" className="space-y-0.5">
        <p className="font-medium text-ink">{effectOf(event)}</p>
        {subject && <p dir="auto" className="break-words text-ink-secondary">{subject.before && subject.before !== subject.after
          ? t("eventChannels.test.subjectWas", { key: subjectName(subject.key), before: t(`eventChannels.test.subject.${subject.before}`), after: t(`eventChannels.test.subject.${subject.after}`) })
          : t("eventChannels.test.subject", { key: subjectName(subject.key), after: t(`eventChannels.test.subject.${subject.after}`) })}</p>}
        {stopped !== undefined && step(stopped, true)}
      </div>
      {steps.length > 0 && <div>
        <h4 className={HEADING}>{t("eventChannels.test.way")}</h4>
        <ol className="mt-1 space-y-1">{steps.map(({ node, checks = [] }, index) => (
          <li key={index} data-test-step={node}>
            {step(node)}
            {checks.length > 0 && <ul className="mt-0.5 space-y-0.5 ps-3 text-ink-secondary">{waysTried(checks).map(([way, fits]) => (
              <li key={way} className="flex items-start gap-1.5">
                {fits ? <Check size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-ink" /> : <Minus size={14} aria-hidden="true" className="mt-0.5 shrink-0" />}
                <span className="min-w-0 break-words">{wayText(catalog, nodeById(flow, node)!, way)}: {t(fits ? "eventChannels.test.check.yes" : "eventChannels.test.check.no")}</span>
              </li>
            ))}</ul>}
          </li>
        ))}</ol>
      </div>}
      {fields.length > 0 && <Rows title={t("eventChannels.test.fields")} rows={fields.map(({ name, reading }) => ({ name, value: reading.is === "value" ? valueOf(reading.value) : t(`eventChannels.test.reading.${reading.is}`), plain: reading.is !== "value" }))} />}
      {notice && <div data-test-notice=""><Rows title={t("eventChannels.test.notice")} rows={notice.fields.map((field) => ("omitted" in field
        ? { name: field.name, value: t(`eventChannels.test.omitted.${field.omitted}`), plain: true }
        : { name: field.name, value: field.value === null ? t("eventChannels.test.reading.null") : valueOf(field.value), plain: field.value === null }))} /></div>}
    </div>
  );
}

function Rows({ title, rows }: { title: string; rows: { name: string; value: string; plain: boolean }[] }) {
  return (
    <div>
      <h4 className={HEADING}>{title}</h4>
      <dl className="mt-1 divide-y divide-hairline/30">{rows.map(({ name, value, plain }) => (
        <div key={name} data-test-field={name} className="flex gap-3 py-1">
          <dt dir="auto" className="w-2/5 shrink-0 break-words text-ink-secondary">{name}</dt>
          <dd dir="auto" className={cn("min-w-0 flex-1 whitespace-pre-wrap break-words", plain ? "text-ink-secondary" : "text-ink")}>{value}</dd>
        </div>
      ))}</dl>
    </div>
  );
}
