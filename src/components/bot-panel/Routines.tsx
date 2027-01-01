import { useState, type ReactNode } from "react";
import { turnOnWithMandate } from "@/components/mandate/MandateDialog";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import type { Routine } from "@/lib/routines";
import type { Bot } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { RoutineEditor } from "../RoutinesPage";
import { RoutineList } from "../routines/RoutineList";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { NoteRow, panelCardSurfaceCls } from "./rows";

type Editing = Routine | "new" | null;

function BotRoutineEditor({ bot, editing, onClose }: { bot: Bot; editing: Editing; onClose: () => void }) {
  if (!editing) return null;
  return <RoutineEditor key={bot.id} routine={editing === "new" ? undefined : editing} bots={[bot]} lockedBotId={bot.id} onClose={onClose} />;
}

function useToggleRoutine() {
  const dispatch = useStoreDispatch();
  return (routine: Routine) => {
    const flip = () => dispatch({ type: "updateRoutine", routineId: routine.id, patch: { enabled: !routine.enabled } });
    if (routine.enabled) flip();
    else void turnOnWithMandate(routine.id, routine.name, flip);
  };
}

function RoutinesSurface({ children }: { children: ReactNode }) {
  const advanced = useAdvancedMode();
  return <div data-panel-card-surface="" className={cn("py-1", panelCardSurfaceCls(advanced))}>{children}</div>;
}

export function useRoutinesFailure() {
  return useStoreSelector((s) => s.config?.routinesUnreadable ? "unreadable" as const : s.routinesLoadState === "error" ? "error" as const : null);
}

export function RoutinesPage({ bot, derived, adding = false, onAdding }: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  adding?: boolean;
  onAdding?: (open: boolean) => void;
}) {
  const state = useStoreSelector((s) => ({ config: s.config, routineRuns: s.routineRuns, routinesLoadState: s.routinesLoadState }), sameFields), dispatch = useStoreDispatch();
  const toggle = useToggleRoutine();
  const routines = derived.botRoutines;
  const [editing, setEditing] = useState<Editing>(null);
  const loading = state.routinesLoadState === "loading" && routines.length === 0;
  const failed = state.routinesLoadState === "error" || Boolean(state.config?.routinesUnreadable);
  return (
    <>
      {routines.length === 0 && !loading && !failed
        ? <RoutinesSurface><NoteRow>{t("botPanel.routines.emptyHint")}</NoteRow></RoutinesSurface>
        : <RoutineList
            routines={[...routines]}
            runs={state.routineRuns}
            pausedBots={state.config?.pausedBots}
            heldBots={state.config?.heldBots}
            loading={loading}
            error={state.routinesLoadState === "error"}
            unreadable={state.config?.routinesUnreadable}
            onOpen={setEditing}
            onLogs={(routine) => dispatch({ type: "showRoutines", section: "logs", botId: bot.id, routineId: routine.id })}
            onToggle={toggle}
          />}
      <p className="mx-1 text-[13px] leading-normal text-ink-secondary">{t("botPanel.routines.ask", { name: bot.name })}</p>
      <BotRoutineEditor bot={bot} editing={adding ? "new" : editing} onClose={() => { setEditing(null); onAdding?.(false); }} />
    </>
  );
}
