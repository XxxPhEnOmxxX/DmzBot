// The history of the structure (2026-12-27-88, T16): what was changed, newest first, and its undo behind a preview. It
// draws what the server sends and decides nothing about who may see or undo what.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { intlLocale, t } from "@/lib/i18n";
import { previewUndo, undoChange } from "@/lib/studio/change-api";
import { useHistory } from "@/lib/studio/history";
import type { StudioPreview } from "../../../shared/studio";
import type { StudioHistoryRow } from "../../../shared/studio-history";
import { Layer } from "../Layer";
import { LoadFailed, Loading } from "../LoadFailed";
import { PreviewBody } from "./PreviewBody";

const when = (at: number) => new Intl.DateTimeFormat(intlLocale(), { dateStyle: "medium", timeStyle: "short" }).format(at);

const byWhichWay = ({ via, bot }: StudioHistoryRow) =>
  via === "screen" ? t("studio.history.onScreen") : bot === undefined ? t("studio.history.throughABot") : t("studio.history.throughBot", { bot });

const undoneText = ({ by, at }: NonNullable<StudioHistoryRow["undone"]>) =>
  by === null ? t("studio.history.undone", { when: when(at) }) : t("studio.history.undoneBy", { name: by, when: when(at) });

/** How far back the line asked for is looked for: ten pages. */
const LOOKED_AT = 300;

function Row({ row, asked, onGo, onUndo }: { row: StudioHistoryRow; asked: boolean; onGo: (node: string) => void; onUndo: () => void }) {
  const line = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!asked) return;
    line.current!.focus({ preventScroll: true });
    line.current!.scrollIntoView({ block: "center" });
  }, [asked]);
  return <li ref={line} data-change={row.id} tabIndex={asked ? -1 : undefined} aria-current={asked || undefined} className={`px-3 py-2.5 outline-none${asked ? " bg-ink/[0.06]" : ""}`}>
    <ul className={`text-[13px] leading-[18px] ${row.undone ? "text-ink-secondary" : "text-ink"}`}>{row.lines.map((line, at) => <li key={at} className="break-words">{line}</li>)}</ul>
    <p className="mt-0.5 text-[12px] leading-4 text-ink-secondary">{[row.by, when(row.at), byWhichWay(row)].filter(Boolean).join(" · ")}</p>
    {row.undone && <p className="text-[12px] leading-4 text-ink-secondary">{undoneText(row.undone)}</p>}
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      {row.node !== undefined && <button type="button" onClick={() => onGo(row.node!)} className="ui-button ui-button-sm touch:min-h-10">{t("studio.history.go")}</button>}
      {!row.undone && (row.undoable ? <button type="button" onClick={onUndo} className="ui-button ui-button-sm touch:min-h-10">{t("common.undo")}</button>
        : <span className="text-[12px] leading-4 text-ink-secondary">{t("studio.history.final")}</span>)}
    </div>
  </li>;
}

/** The yes to an undo, or why there is none. */
function UndoDialog({ change, onDone, onCancel }: { change: string; onDone: (notice: string) => void; onCancel: () => void }) {
  const [preview, setPreview] = useState<StudioPreview | null>(null), [error, setError] = useState<string>(), [sending, setSending] = useState(false);
  const card = useRef<HTMLDivElement>(null), title = useId(), leave = useRef(onCancel);
  leave.current = sending ? () => {} : onCancel;
  useEffect(() => {
    let left = false;
    void previewUndo(change).then((answer) => {
      if (left) return;
      if (answer.ok) setPreview(answer.data);
      else { setPreview(answer.preview ?? null); setError(answer.message); }
    });
    return () => { left = true; };
  }, [change]);
  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null, own = card.current!;
    own.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      leave.current();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  const refused = preview === null && error !== undefined;
  const yes = async () => {
    setSending(true);
    const answer = await undoChange(change, preview?.mark);
    if (answer.ok) return onDone(answer.data.notice ?? t("studio.undone"));
    setSending(false);
    setPreview(answer.preview ?? null);
    setError(answer.message);
  };
  return <Layer modal>
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) leave.current(); }}>
      <div ref={card} role="dialog" aria-modal="true" aria-labelledby={title} aria-busy={sending || (!preview && !refused)} tabIndex={-1}
        className="flex max-h-[85dvh] w-full max-w-[420px] flex-col rounded-2xl border border-hairline bg-menu text-ink shadow-xl outline-none motion-safe:animate-fade-in">
        <div className="min-h-0 overflow-y-auto px-5 pt-4">
          <h2 id={title} className="text-[15px] font-semibold leading-5">{t("studio.history.undoTitle")}</h2>
          {refused ? <p role="alert" className="mt-2 break-words text-[13px] leading-[18px]">{error}</p> : <PreviewBody preview={preview} error={error} />}
        </div>
        <div className="flex shrink-0 justify-end gap-2 px-5 pb-4 pt-4">
          {refused ? <button type="button" onClick={onCancel} className="ui-button">{t("common.close")}</button> : <>
            <button type="button" onClick={onCancel} disabled={sending} className="ui-button">{t("common.cancel")}</button>
            <button type="button" onClick={() => void yes()} disabled={sending || !preview} className="ui-button ui-button-primary">{t("common.undo")}</button>
          </>}
        </div>
      </div>
    </div>
  </Layer>;
}

/** `node`: the one in focus, which narrows the list until the person asks for all of it. `change`: the line to open on. */
export function StudioHistory({ node, change, onGo }: { node?: { id: string; name: string }; change?: string; onGo: (node: string) => void }) {
  const [all, setAll] = useState<string | null>(null), filter = node && change === undefined && all !== node.id ? node : undefined;
  const { rows, more, failed, older, reload } = useHistory(filter?.id);
  useEffect(() => {
    if (change !== undefined && more && rows && rows.length < LOOKED_AT && !rows.some((row) => row.id === change)) older();
  }, [change, rows, more, older]);
  const [asking, setAsking] = useState<string | null>(null), [notice, setNotice] = useState("");
  const cancel = useCallback(() => { setAsking(null); reload(); }, [reload]);
  return <div data-studio-history className="size-full overflow-y-auto">
    <div className="mx-auto w-full max-w-[720px] pb-24">
      {filter && <p className="flex flex-wrap items-center gap-2 px-3 py-2 text-[13px] leading-[18px]"><span className="min-w-0 break-words">{t("studio.history.onlyOf", { name: filter.name })}</span>
        <button type="button" onClick={() => setAll(filter.id)} className="ui-button ui-button-sm touch:min-h-10">{t("studio.history.all")}</button></p>}
      <p role="status" className="whitespace-pre-line px-3 text-[13px] leading-[18px] text-ink-secondary empty:hidden">{notice}</p>
      {failed && <LoadFailed onRetry={reload} className="px-3 py-3" />}
      {rows === null ? !failed && <Loading className="px-3 py-3" />
        : rows.length === 0 ? <p className="px-3 py-3 text-[13px] text-ink-secondary">{t("studio.history.none")}</p>
          : <ul aria-label={t("studio.history.label")} className="divide-y divide-hairline">{rows.map((row) => <Row key={row.id} row={row} asked={row.id === change} onGo={onGo} onUndo={() => { setNotice(""); setAsking(row.id); }} />)}</ul>}
      {more && <div className="border-t border-hairline p-3"><button type="button" onClick={older} className="ui-button ui-button-sm touch:min-h-10">{t("studio.history.older")}</button></div>}
    </div>
    {asking !== null && <UndoDialog change={asking} onCancel={cancel} onDone={(said) => { setNotice(said); setAsking(null); reload(); }} />}
  </div>;
}
