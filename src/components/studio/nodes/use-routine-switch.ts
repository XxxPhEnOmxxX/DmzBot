import { useCallback, useEffect, useRef, useState } from "react";
import type { StudioPreview } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import type { Routine } from "@/lib/routines";
import { api, ApiError } from "@/state/api";
import { useStoreDispatch } from "@/state/store-select";
import { chooseMandate, mandateWords, type MandateView } from "../../mandate/MandateDialog";

interface Said { key: number; id: string; text: string; failed?: boolean; undo?: () => void }
interface Asked { routine: Routine; preview: StudioPreview }

const words = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

/** What turning it on lets it do. Of somebody else's the server may tell only whose it is, and nothing is supposed. */
function previewOf({ mandate, responsible }: { mandate?: MandateView["mandate"]; responsible: MandateView["responsible"] }): StudioPreview {
  const lines = [
    ...(responsible.you ? [] : [responsible.name ? t("studio.routines.theirs", { name: responsible.name }) : t("studio.routines.somebodys")]),
    ...(mandate === undefined ? [] : [mandate ? t("automations.mandate.line", { what: mandateWords(mandate) }) : t("automations.mandate.notSet")]),
  ];
  return { mark: "", confirm: true, lines, shown: [], gains: [], losses: [], hidden: false, undoable: true };
}

/** A routine's switch: off holds at once, with an undo; on first shows what it may do by itself, or asks who answers for
 * it to choose. `hold` keeps the reading still while it asks. */
export function useRoutineSwitch({ hold }: { hold: () => () => void }) {
  const dispatch = useStoreDispatch(), [asked, setAsked] = useState<Asked | null>(null), [said, setSaid] = useState<Said | null>(null), [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false), keys = useRef(0), asking = asked !== null;
  useEffect(() => (asking ? hold() : undefined), [asking, hold]);

  const say = useCallback((id: string, text: string, more: Pick<Said, "failed" | "undo"> = {}) => setSaid({ key: ++keys.current, id, text, ...more }), []);
  /** One at a time: a second press is not a second change. */
  const once = useCallback(async (id: string, work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(id); setSaid(null);
    try { await work(); } catch (cause) { say(id, words(cause), { failed: true }); } finally { running.current = false; setBusy(null); }
  }, [say]);

  const write = useCallback(async ({ id, name }: Routine, enabled: boolean, undo?: () => void) => {
    const { routine } = await api<{ routine: Routine }>(`/api/routines/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ enabled }) });
    dispatch({ type: "routinePatched", routine });
    say(id, t(enabled ? "studio.routines.on" : "studio.routines.off", { name }), { undo });
  }, [dispatch, say]);
  const set = useCallback((routine: Routine, enabled: boolean) => write(routine, enabled, () => void once(routine.id, () => write(routine, !enabled))), [write, once]);

  const flip = useCallback((routine: Routine) => void once(routine.id, async () => {
    setAsked(null);
    if (routine.enabled) return set(routine, false);
    const view = await api<MandateView>(`/api/automations/${encodeURIComponent(routine.id)}/mandate`).catch((cause: unknown) => {
      if (cause instanceof ApiError && cause.status === 404) return null;
      throw cause;
    });
    if (!view) return set(routine, true);
    if (view.responsible.you && !view.mandate) {
      if (await chooseMandate(routine.id, routine.name, view)) await set(routine, true);
      return;
    }
    setAsked({ routine, preview: previewOf(view) });
  }), [once, set]);

  const apply = useCallback(() => {
    if (asked) void once(asked.routine.id, async () => { try { await set(asked.routine, true); } finally { setAsked(null); } });
  }, [asked, once, set]);
  return { asked, said, busy, flip, apply, cancel: useCallback(() => setAsked(null), []), dismiss: useCallback(() => setSaid(null), []) };
}
