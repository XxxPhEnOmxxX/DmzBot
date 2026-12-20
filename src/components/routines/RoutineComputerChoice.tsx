import { useId } from "react";
import { ROUTINE_COMPUTERS, type RoutineComputer } from "../../../shared/routines";
import type { FeatureFlagConfig } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { placeLabelKey, shownPlace } from "@/lib/place";
import { routineComputerLabel } from "@/lib/routine-display";
import type { Bot } from "@/state/store";
import { Select } from "../Select";

/** Where each run of a bot routine works: the bot's own Works on setting, or a computer the routine keeps, by default
 * the one its chat was set to when it was made. Choosing the first clears the routine's own computer. A routine saved on
 * "local" or "vm" shows where its runs end up (shownPlace); the saved value stays until another is chosen. */
export function RoutineComputerChoice({ value, bot, config, onChange }: {
  value: RoutineComputer | null;
  bot: Pick<Bot, "browser">;
  config: FeatureFlagConfig | null | undefined;
  onChange: (computer: RoutineComputer | null) => void;
}) {
  const id = useId();
  const shown = value ? shownPlace(value, bot, config) : null;
  return <div className="mt-3 min-w-0 space-y-1.5">
    <label htmlFor={id} className="block text-[12px] font-medium text-ink">{t("routines.computer.label")}</label>
    <Select className="w-full" id={id} aria-describedby={`${id}-help`} value={(shown === "off" ? value : shown) ?? ""}
      onChange={(event) => onChange(ROUTINE_COMPUTERS.find((computer) => computer === event.target.value) ?? null)}>
      <option value="">{t("routines.computer.worksOn")}</option>
      {(["cloud", "browser"] as const).map((computer) => <option key={computer} value={computer}>{routineComputerLabel(computer)}</option>)}
      {shown === "off" && <option value={value!}>{t(placeLabelKey("off"))}</option>}
    </Select>
    <p id={`${id}-help`} className="text-[11px] leading-relaxed text-ink-secondary">{t("routines.computer.help")}</p>
  </div>;
}
