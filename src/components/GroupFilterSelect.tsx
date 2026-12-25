import { t } from "@/lib/i18n";
import type { GroupOption } from "@/lib/group-filter";
import { Select } from "./Select";

export function GroupFilterSelect({ options, value, onChange, label, className, quiet }: {
  options: readonly GroupOption[]; value: string; onChange: (value: string) => void; label: string; className?: string; quiet?: boolean;
}) {
  if (!options.length) return null;
  return (
    <Select variant={quiet ? "quiet" : undefined} size="sm" className={className} data-group-filter aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="all">{t("automations.allGroups")}</option>
      {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
    </Select>
  );
}
