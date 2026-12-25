// A group's context (ADR 0014): the text every bot of the group and of the groups below reads, written by who manages it.
import { useCallback, useEffect, useRef, useState } from "react";

import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { intlLocale, t } from "@/lib/i18n";
import { useOrgChanges } from "@/lib/org-events";
import { loadContext, orgErrorText, saveContext, type UnitContext } from "@/lib/org-api";

const button = "ui-button ui-button-md rounded-full";

export function GroupContext({ unitId }: { unitId: string }) {
  const [kept, setKept] = useState<UnitContext | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overtaken, setOvertaken] = useState(false);
  // What the box holds and what it was read from, for a read that lands while someone types.
  const shown = useRef({ text: "", from: "" });
  shown.current = { text, from: kept?.text ?? "" };
  const load = useCallback(async () => {
    setError(null);
    const result = await loadContext(unitId);
    if (!result.ok) return setError(orgErrorText(result.refusal));
    const { text: typed, from } = shown.current;
    setKept(result.data);
    if (typed === from || typed === result.data.text) {
      setText(result.data.text);
      setOvertaken(false);
    } else if (result.data.text !== from) setOvertaken(true);
  }, [unitId]);
  useEffect(() => { void load(); }, [load]);
  useOrgChanges(() => void load());

  const save = async () => {
    setBusy(true);
    setError(null);
    const result = await saveContext(unitId, text);
    setBusy(false);
    if (!result.ok) return setError(orgErrorText(result.refusal));
    setKept(result.data);
    setText(result.data.text);
    setOvertaken(false);
  };

  const bytes = new TextEncoder().encode(text).byteLength;
  const count = (value: number) => value.toLocaleString(intlLocale());
  const tooLong = kept !== null && bytes > kept.maxBytes;
  return (
    <SettingsGroup label={t("org.contextTitle")} block="group-context" footnote={t("org.contextHint")}>
      <SettingsRows>
        <div className="flex flex-col gap-2 px-4 py-3">
          {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
          {overtaken && <p role="status" className="text-[13px] text-warning">{t("org.newerVersion")}</p>}
          {!kept ? (
            error
              ? <button type="button" className={`${button} w-fit`} onClick={() => void load()}>{t("common.tryAgain")}</button>
              : <p role="status" className="text-[13px] text-ink-secondary">{t("org.contextLoading")}</p>
          ) : <>
            <textarea dir="auto" aria-label={t("org.contextTitle")} value={text} onChange={(event) => setText(event.target.value)} rows={6}
              className="w-full resize-y rounded-xl border border-hairline/60 bg-inset px-3 py-2 text-[13px] leading-relaxed text-ink outline-none focus:border-accent/50" />
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[12px] leading-4 text-ink-secondary">
              <span>{kept.inheritedBytes > 0 ? t("org.contextInherited", { bytes: count(kept.inheritedBytes) }) : ""}</span>
              <span className={`tabular-nums ${tooLong ? "text-danger" : ""}`}>{t("team.instructionsBytes", { bytes: count(bytes), limit: count(kept.maxBytes) })}</span>
            </div>
            {!tooLong && bytes + kept.inheritedBytes > kept.maxBytes && <p className="text-[12px] leading-4 text-warning">{t("org.contextOver", { limit: count(kept.maxBytes) })}</p>}
            <button type="button" data-group-context-save className={`${button} ui-button-primary w-fit`} disabled={busy || tooLong || text === kept.text} onClick={() => void save()}>{t("common.save")}</button>
          </>}
        </div>
      </SettingsRows>
    </SettingsGroup>
  );
}
