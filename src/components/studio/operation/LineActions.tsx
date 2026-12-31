// What the server says this reader may do with a line (`can`), for how it stands now (2026-12-27-87).
import { useState } from "react";

import type { LineActionName, LineDetail, LineView } from "../../../../shared/work-lines";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { t } from "@/lib/i18n";

export interface ActionBody { action: LineActionName; text?: string; session?: string }

const BUTTON = "rounded-full border border-hairline px-3 py-1.5 text-[13px] text-ink hover:bg-ink/[0.06] disabled:opacity-50 touch:py-2.5";

export function LineActions({ line, can, session, pending, onAct }: {
  line: LineView;
  can: LineDetail["can"];
  session: string | null;
  pending: boolean;
  onAct: (body: ActionBody) => void;
}) {
  const [words, setWords] = useState(""), [stopping, setStopping] = useState(false);
  const may = (action: LineActionName) => can.includes(action);
  const button = (label: string, press: () => void, off = false) =>
    <button type="button" className={BUTTON} disabled={pending || off} onClick={press}>{label}</button>;
  return <>
    {/* Who took it over answers in it: no guidance beside them. */}
    {may("guide") && !line.taken && <div className="flex flex-col gap-1.5">
      <textarea className="w-full rounded-lg border border-hairline bg-transparent px-2 py-1.5 text-[13px] text-ink" rows={2} maxLength={20_000} value={words}
        onChange={(event) => setWords(event.target.value)} aria-label={t("studio.operation.guideLabel")} placeholder={t("studio.operation.guideLabel")} />
      <div>{button(t("studio.operation.guide"), () => { onAct({ action: "guide", text: words.trim(), ...(session ? { session } : {}) }); setWords(""); }, !words.trim())}</div>
    </div>}
    <div className="flex flex-wrap gap-1.5 empty:hidden">
      {may("pause") && !line.paused && button(t("studio.operation.pause"), () => onAct({ action: "pause" }))}
      {may("resume") && line.paused && button(t("studio.operation.resume"), () => onAct({ action: "resume" }))}
      {may("take") && !line.taken && button(t("studio.operation.take"), () => onAct({ action: "take" }))}
      {may("return") && line.taken && button(t("studio.operation.giveBack"), () => onAct({ action: "return" }))}
      {may("cancel") && button(t("studio.operation.stop"), () => setStopping(true))}
    </div>
    <ConfirmDialog open={stopping && may("cancel")} tone="danger" title={t("studio.operation.stop")} body={t("studio.operation.stopBody")}
      confirmLabel={t("studio.operation.stop")} cancelLabel={t("studio.operation.keep")} onCancel={() => setStopping(false)} onConfirm={() => { setStopping(false); onAct({ action: "cancel" }); }} />
  </>;
}
