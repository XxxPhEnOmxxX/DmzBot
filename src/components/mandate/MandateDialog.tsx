// What an automation may do by itself (ADR 0021), chosen by its responsible: the step asked before it is turned on, and
// the line that shows and changes it. It takes the automation's id alone, so it serves every kind the server has a
// mandate for. The server decides what is allowed; what this dims is only a courtesy.
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { X } from "lucide-react";

import type { Mandate } from "../../../shared/mandate.ts";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import { LoadFailed } from "../LoadFailed";
import { NO_DRAFT, PublicPages, withDraft } from "./PublicPages";
import { type OutsideSource, type SourceApp, sourceUnavailable, writeOutsideOf, WriteOutside, writeOutsideDraft } from "./WriteOutside";

export interface MandateView {
  mandate: Mandate | null;
  responsible: { name: string | null; you: boolean };
  able: { classes: boolean; native: boolean; botAsksFirst: boolean; wait?: boolean; pages?: boolean; writeOutside?: OutsideSource[]; writeOutsideDeclares?: boolean; sourceTools?: SourceApp[]; sourceToolsFailed?: boolean; peers?: { id: string; name: string }[] };
  /** The automation's bot, whose pages a mandate names. */
  bot?: string;
}

const CLASSES = [
  ["send-pay", "automations.mandate.send"], ["write", "automations.mandate.write"],
  ["delete", "automations.mandate.delete"], ["grant-access", "automations.mandate.grant"],
] as const;
type Cls = (typeof CLASSES)[number][0];

const pathOf = (id: string) => `/api/automations/${encodeURIComponent(id)}/mandate`;

/** What it may do, in words. */
export function mandateWords(mandate: Mandate): string {
  const may = [...CLASSES.filter(([cls]) => mandate.classes.includes(cls)).map(([, key]) => t(key)), ...(mandate.native === "free" ? [t("automations.mandate.native")] : [])];
  if (mandate.publicPages?.length) may.push(t("automations.mandate.pagesWord"));
  if (mandate.writeOutside) may.push(t("automations.mandate.writeOutside.word"));
  return may.join(", ") || t("automations.mandate.nothing");
}

function MandateDialog({ name, view, tables, onSave, onReload, onClose }: { name: string; view: MandateView; tables: boolean; onSave(mandate: Mandate): Promise<void>; onReload(): Promise<MandateView>; onClose(): void }) {
  const { mandate: had } = view;
  // Held here: a list that could not be read is asked for again with the window open.
  const [able, setAble] = useState(view.able);
  // A second failure leaves the message and its button as they are.
  const reload = () => void onReload().then((next) => setAble(next.able), () => {});
  // Null until the person touches something: nothing is chosen for them.
  const [chosen, setChosen] = useState<Mandate | null>(had);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(NO_DRAFT);
  const [outsiders, setOutsiders] = useState(() => writeOutsideDraft(had?.writeOutside));
  const ref = useRef<HTMLDivElement>(null);
  const whyId = useId();
  useModalDialog(ref, onClose);
  const waits = able.wait !== false;
  const sources = able.writeOutside ?? [], apps = able.sourceTools ?? [], declares = able.writeOutsideDeclares === true;
  const picked: Mandate = chosen ?? { classes: [], native: "refused", outside: "refuse" };
  const now: Mandate = waits ? picked : { ...picked, outside: "refuse" };
  const change = (more: Partial<Mandate>) => setChosen({ ...now, ...more });
  const bot = view.bot ?? "", pages = now.publicPages ?? [];
  // No list is sent once none is left.
  const withPages = (list: NonNullable<Mandate["publicPages"]>): Mandate => {
    const { publicPages: _had, ...rest } = now;
    return list.length ? { ...rest, publicPages: list } : rest;
  };
  const asks = now.mayAsk ?? [];
  const askPeer = (id: string, on: boolean) => {
    const { mayAsk: _had, ...rest } = now;
    const list = on ? [...asks, { kind: "bot" as const, id }] : asks.filter((one) => one.id !== id);
    setChosen(list.length ? { ...rest, mayAsk: list } : rest);
  };
  const models = [
    { key: "read", label: t("automations.mandate.read"), off: false, classes: [] as Cls[], native: "refused" as const },
    { key: "operate", label: t("automations.mandate.operate"), off: !able.classes, classes: ["send-pay", "write"] as Cls[], native: "refused" as const },
    { key: "all", label: t("automations.mandate.all"), off: !able.classes, classes: CLASSES.map(([cls]) => cls), native: able.native ? "free" as const : "refused" as const },
  ];
  const same = (model: (typeof models)[number]) => chosen !== null && chosen.native === model.native && chosen.classes.length === model.classes.length && model.classes.every((cls) => chosen.classes.includes(cls));
  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const { writeOutside: kept, ...rest } = withPages(withDraft(pages, draft, bot));
      const outside = sources.length ? writeOutsideOf(outsiders, sources, apps, had?.writeOutside, declares) ?? undefined : kept;
      await onSave(outside ? { ...rest, writeOutside: outside } : rest);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSaving(false);
    }
  };
  const held = sources.length > 0 && outsiders.on && !writeOutsideOf(outsiders, sources, apps, had?.writeOutside, declares);
  // One reason at a time, and only those the fields themselves do not show. The declaration, where ticking it is enough.
  const blocker = !held ? null
    : writeOutsideOf({ ...outsiders, agreed: true }, sources, apps, had?.writeOutside, declares) ? "automations.mandate.writeOutside.agreedMissing" as const
    : sourceUnavailable(outsiders, sources, apps) ? "automations.mandate.writeOutside.sourceUnavailable" as const : null;
  const row = "flex items-start gap-2 text-[13px] text-ink";
  const why = "block text-[12px] text-ink-secondary";

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={t("automations.mandate.title", { name })} tabIndex={-1} className="flex max-h-[90vh] w-full max-w-[520px] flex-col overflow-hidden rounded-2xl border border-hairline/60 bg-panel shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-hairline/40 px-5 py-4">
          <div>
            <h2 className="text-[16px] font-semibold text-ink">{t("automations.mandate.title", { name })}</h2>
            <p className="mt-1 text-[12px] text-ink-secondary">{t("automations.mandate.intro")}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t("automations.panel.close")} className="rounded-full p-1.5 text-ink-secondary hover:bg-raised hover:text-ink"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <fieldset className="space-y-1.5">
            <legend className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-tertiary">{t("automations.mandate.models")}</legend>
            {models.map((model) => (
              <label key={model.key} className={cn(row, "rounded-xl border px-3 py-2", same(model) ? "border-accent/70 bg-accent/10" : "border-hairline/50", model.off && "opacity-50")}>
                <input type="radio" name="mandate-model" checked={same(model)} disabled={model.off} onChange={() => change({ classes: [...model.classes], native: model.native })} className="mt-0.5" />{model.label}
              </label>
            ))}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-tertiary">{t("automations.mandate.classes")}</legend>
            {CLASSES.map(([cls, key]) => (
              <label key={cls} className={cn(row, !able.classes && "opacity-50")}>
                <input type="checkbox" checked={now.classes.includes(cls)} disabled={!able.classes} onChange={(event) => change({ classes: event.target.checked ? [...now.classes, cls] : now.classes.filter((one) => one !== cls) })} className="mt-0.5" />
                <span>{t(key)}{cls === "delete" && tables && <span className={why}>{t("automations.mandate.deleteTables")}</span>}</span>
              </label>
            ))}
            <label className={cn(row, !able.native && "opacity-50")}>
              <input type="checkbox" checked={now.native === "free"} disabled={!able.native} onChange={(event) => change({ native: event.target.checked ? "free" : "refused" })} className="mt-0.5" /><span>{t("automations.mandate.native")}<span className={why}>{t("automations.mandate.nativeEffect")}</span></span>
            </label>
            {!able.classes ? <p className={why}>{t("automations.mandate.needsTrust")}</p> : !able.native && <p className={why}>{t("automations.mandate.nativeNeedsTrust")}</p>}
            {able.botAsksFirst && now.classes.includes("send-pay") && <p className="text-[12px] text-warning">{t("automations.mandate.asksFirst")}</p>}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-tertiary">{t("automations.mandate.outside")}</legend>
            {(waits ? (["refuse", "wait"] as const) : (["refuse"] as const)).map((outside) => (
              <label key={outside} className={row}>
                <input type="radio" name="mandate-outside" checked={now.outside === outside} onChange={() => change({ outside })} className="mt-0.5" />{t(outside === "wait" ? "automations.mandate.wait" : "automations.mandate.refuse")}
              </label>
            ))}
            {now.outside === "wait" && (
              <label className="flex items-center gap-2 text-[13px] text-ink-secondary">{t("automations.mandate.hours")}
                <input type="number" min={1} max={168} value={Math.ceil((now.waitMinutes ?? 24 * 60) / 60)} onChange={(event) => change({ waitMinutes: Math.min(168, Math.max(1, Math.round(Number(event.target.value) || 1))) * 60 })} className="w-20 rounded-lg border border-hairline/60 bg-inset px-2 py-1 text-ink" />
              </label>
            )}
          </fieldset>
          {able.peers && (
            <fieldset className="space-y-2">
              <legend className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-tertiary">{t("automations.mandate.mayAsk")}</legend>
              {able.peers.map((peer) => {
                const on = asks.some((one) => one.id === peer.id);
                return (
                  <label key={peer.id} className={cn(row, !able.classes && !on && "opacity-50")}>
                    <input type="checkbox" checked={on} disabled={!able.classes && !on} onChange={(event) => askPeer(peer.id, event.target.checked)} className="mt-0.5" />{peer.name}
                  </label>
                );
              })}
              <p className={why}>{t("automations.mandate.mayAskWhy")}</p>
            </fieldset>
          )}
          {(able.pages || pages.length > 0) && <PublicPages pages={pages} bot={bot} may={Boolean(able.pages)} draft={draft} onDraft={setDraft} onChange={(list) => setChosen(withPages(list))} />}
          {sources.length > 0 && <WriteOutside draft={outsiders} sources={sources} apps={apps} failed={able.sourceToolsFailed === true} declares={declares} onDraft={setOutsiders} onRetry={reload} />}
          {error && <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-[12px] text-danger">{error}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-hairline/40 px-5 py-3.5">
          {blocker && <p id={whyId} role="status" className="w-full text-[12px] text-warning">{t(blocker)}</p>}
          <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-[13px] text-ink-secondary hover:bg-raised hover:text-ink">{t("automations.newBox.cancel")}</button>
          <button type="button" disabled={saving || (!chosen && !draft.source.trim() && !outsiders.on) || held} aria-describedby={blocker ? whyId : undefined} onClick={() => void save()} className="rounded-xl bg-accent px-4 py-2 text-[13px] font-medium text-accent-ink hover:brightness-110 disabled:opacity-40">{t("automations.mandate.save")}</button>
        </div>
      </div>
    </div>
  );
}

/** The lines on screen that say what an automation may do: each reads it again once it is given, from wherever that was. */
const lines = new Set<(id: string) => void>();

/** Opens the step over whatever is on screen. True once a mandate was given, false when the person cancels. */
export async function chooseMandate(id: string, name: string, view: MandateView): Promise<boolean> {
  const config = await api<{ features?: { dataCleanup?: boolean } }>("/api/config").catch(() => null);
  return new Promise((resolve) => {
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    const end = (given: boolean) => {
      // Not while React is still handling the click that ends it.
      queueMicrotask(() => { root.unmount(); container.remove(); });
      resolve(given);
    };
    flushSync(() => root.render(
      <MandateDialog name={name} view={view} tables={config?.features?.dataCleanup === true} onClose={() => end(false)}
        onReload={() => api<MandateView>(pathOf(id))}
        onSave={async (mandate) => { await api(pathOf(id), { method: "PUT", body: JSON.stringify(mandate) }); end(true); for (const reads of lines) reads(id); }} />,
    ));
  });
}

/** Before an automation is turned on: asks its responsible for a mandate when it has none. False only when they cancel;
 * what this cannot read it leaves to the server, where no mandate means only read and reply. */
export async function askMandate(id: string, name: string): Promise<boolean> {
  const view = await api<MandateView>(pathOf(id)).catch(() => null);
  if (!view?.responsible?.you || view.mandate) return true;
  return chooseMandate(id, name, view);
}

/** Turns an automation on once its responsible has chosen its mandate; nothing happens if they cancel. */
export async function turnOnWithMandate(id: string, name: string, turnOn: () => unknown): Promise<void> {
  if (await askMandate(id, name)) await turnOn();
}

/** What one automation may do by itself, with the change for its responsible. */
export function MandateLine({ id, name }: { id: string; name: string }) {
  const [view, setView] = useState<MandateView | null>(null);
  const [failed, setFailed] = useState(false);
  // 404 says there is no mandate to show for this one; any other failure is a read that did not answer.
  const load = () => {
    setFailed(false);
    return api<MandateView>(pathOf(id)).then(setView, (error: unknown) => { setView(null); setFailed((error as { status?: number }).status !== 404); });
  };
  useEffect(() => {
    void load();
    const reads = (given: string) => { if (given === id) void load(); };
    lines.add(reads);
    return () => { lines.delete(reads); };
  }, [id]);
  if (failed) return <LoadFailed onRetry={() => void load()} className="text-[12px]" />;
  if (!view?.responsible) return null;
  return (
    <p data-mandate={view.mandate ? "given" : "none"} className="text-[12px] leading-relaxed text-ink-secondary">
      {view.mandate ? t("automations.mandate.line", { what: mandateWords(view.mandate) }) : t("automations.mandate.notSet")}{" "}
      {view.responsible.you
        ? <button type="button" onClick={() => void chooseMandate(id, name, view)} className="font-medium text-ink underline underline-offset-2">{t("automations.mandate.change")}</button>
        : view.responsible.name && t("automations.mandate.readOnly", { name: view.responsible.name })}
    </p>
  );
}
