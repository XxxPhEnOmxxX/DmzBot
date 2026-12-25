// The library skills a group gives its own bots (2026-12-13-11 F6b). Who manages the skills library sees it, as with the
// skills given to a department; for anyone else the server refuses the list and nothing is shown.
import { useCallback, useEffect, useState } from "react";

import { SettingsGroup, SettingsRows, Switch } from "@/components/SettingsPrimitives";
import { t } from "@/lib/i18n";
import { loadLibrarySkills, orgErrorText, saveSkillGroups, type GroupSkillRow } from "@/lib/org-api";

export function GroupSkills({ unitId }: { unitId: string }) {
  const [skills, setSkills] = useState<GroupSkillRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const result = await loadLibrarySkills();
    setSkills(result.ok ? result.data.skills ?? [] : []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const give = async (skill: GroupSkillRow, on: boolean) => {
    setBusy(true);
    setError(null);
    const others = (skill.groups ?? []).filter((id) => id !== unitId);
    const result = await saveSkillGroups(skill.name, on ? [...others, unitId] : others);
    setBusy(false);
    if (!result.ok) return setError(orgErrorText(result.refusal));
    await load();
  };

  if (!skills.length) return null;
  return (
    <SettingsGroup label={t("org.skillsTitle")} block="group-skills" footnote={t("org.skillsHint")}>
      <SettingsRows>
        {error && <p role="alert" className="px-4 py-3 text-[13px] text-danger">{error}</p>}
        {skills.map((skill) => (
          <div key={skill.name} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2">
            <span dir="auto" className="min-w-0 break-words text-[13px] text-ink">{skill.name}</span>
            <Switch compact checked={skill.groups?.includes(unitId) === true} disabled={busy} aria-label={t("org.skillGive", { name: skill.name })}
              onClick={() => void give(skill, !skill.groups?.includes(unitId))} />
          </div>
        ))}
      </SettingsRows>
    </SettingsGroup>
  );
}
