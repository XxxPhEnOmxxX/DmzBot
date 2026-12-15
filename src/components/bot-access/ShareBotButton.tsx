import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { t } from "@/lib/i18n";
import { sameFields, useStoreSelector } from "@/state/store-select";

const TOAST_MS = 6_000;

/** The team's name, or null anywhere but a team. Only AccessOverview reads it, until the 2026-12-13-12 rewires it. */
export function useTeamName(): string | null {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const team = (state.config as { team?: { name?: unknown } } | null | undefined)?.team;
  return typeof team?.name === "string" && team.name ? team.name : null;
}

/** "Bob can now chat · Undo", for a few seconds; Undo puts the sharing back as it was. */
export function UndoToast({ text, onUndo, onDone, actionLabel = t("common.undo") }: { text: string; onUndo: () => Promise<unknown>; onDone: () => void; actionLabel?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(onDone, TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [onDone]);
  return createPortal(
    <div role="status" data-access-toast className="fixed bottom-5 left-1/2 z-[70] flex max-w-[min(420px,calc(100vw-32px))] -translate-x-1/2 items-center gap-3 rounded-xl border border-hairline/50 bg-card px-3.5 py-2.5 text-[13px] text-ink shadow-xl">
      <span className="min-w-0 flex-1">{failed ? t("botAccess.undoFailed") : text}</span>
      {!failed && (
        <button type="button" onClick={() => void onUndo().then(onDone, () => setFailed(true))} className="shrink-0 rounded-md px-1.5 py-0.5 font-medium text-accent hover:bg-raised">
          {actionLabel}
        </button>
      )}
    </div>,
    document.body,
  );
}
