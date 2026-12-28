import { Trash2, Users } from "lucide-react";
import { t } from "@/lib/i18n";
import { joinSkillScanWarnings } from "@/lib/skill-scan-warning";
import { Switch } from "../SettingsPrimitives";
import { canUseOnAllBots, fromGroup, inFolder, onAllBots, skillSwitchOn, type ManagedSkill } from "./use-managed-skills";

/** The bot's skills, each with its switch and what may be done with it. */
export function SkillList({ skills, loading, libraryOn, working, onView, onToggle, onPutOnAllBots, onRemove }: {
  skills: readonly ManagedSkill[];
  loading: boolean;
  libraryOn: boolean;
  /** The skill something is being done to; empty when none is. */
  working: string;
  onView: (skill: ManagedSkill) => void;
  onToggle: (skill: ManagedSkill) => void;
  onPutOnAllBots: (skill: ManagedSkill) => void;
  onRemove: (skill: ManagedSkill) => void;
}) {
  return loading ? (
    <div className="mt-3 text-[12px] text-ink-secondary">{t("skills.loading")}</div>
  ) : skills.length === 0 ? (
    <div className="mt-3 rounded-lg bg-inset px-3 py-2 text-[12px] text-ink-secondary">{t("skills.empty")}</div>
  ) : (
    <div className="mt-3 divide-y divide-hairline/40 overflow-hidden rounded-lg border border-hairline/40">
      {skills.map((skill) => (
        <div key={skill.name} className="px-3 py-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onView(skill)}
              className="min-w-0 flex-1 text-left"
            >
              <div className="truncate font-mono text-[13px] text-ink">{skill.name}</div>
              {(libraryOn || onAllBots(skill) || skill.origin === "imported" || inFolder(skill)) && (
                <span
                  className="ml-1.5 rounded bg-control px-1 py-px font-mono text-[10px] uppercase tracking-wide text-ink-secondary"
                  title={onAllBots(skill) ? t("skills.allBots.tagHint") : fromGroup(skill) ? t("skills.origin.groupHint") : skill.origin === "imported" ? t("skills.origin.importedHint") : skill.origin === "native" ? t("skills.origin.nativeHint") : skill.origin === "project" ? t("skills.origin.projectHint") : undefined}
                >
                  {onAllBots(skill) ? t("skills.allBots.tag") : fromGroup(skill) ? t("skills.origin.group") : skill.origin === "imported" ? t("skills.origin.imported") : skill.origin === "native" ? t("skills.origin.native") : skill.origin === "project" ? t("skills.origin.project") : skill.origin === "library" ? t("skills.origin.library") : t("skills.origin.private")}
                </span>
              )}
              <div className="mt-0.5 line-clamp-2 text-[12px] text-ink-secondary">{skill.description}</div>
              <div className="mt-0.5 text-[11px] text-ink-secondary">{t(skill.enabled && skill.listed === false ? "skills.foundWhenNeeded" : "skills.usedWhenRelevant")}</div>
            </button>
            {skill.origin !== "project" && (
              <Switch
                checked={skillSwitchOn(skill)}
                aria-label={t(skillSwitchOn(skill) ? "skills.disableName" : "skills.enableName", { name: skill.name })}
                disabled={Boolean(working)}
                onClick={() => onToggle(skill)}
              />
            )}
            {canUseOnAllBots(skill) && (
              <button
                type="button"
                aria-label={t("skills.allBots.useName", { name: skill.name })}
                title={t("skills.allBots.use")}
                disabled={Boolean(working)}
                onClick={() => onPutOnAllBots(skill)}
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-control hover:text-ink disabled:opacity-40"
              >
                <Users size={15} />
              </button>
            )}
            {!inFolder(skill) && (
              <button
                aria-label={t("skills.removeName", { name: skill.name })}
                title={t("skills.remove")}
                disabled={Boolean(working)}
                onClick={() => onRemove(skill)}
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-danger/10 hover:text-danger disabled:opacity-40"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
          <div className="mt-1 truncate text-[11px] text-ink-secondary" title={skill.source}>{t("skills.source", { source: skill.source })}</div>
          {skill.sourceGone && <div className="mt-1 text-[11px] text-ink-secondary">{t("skills.imported.sourceGone")}</div>}
          {skill.warnings.length > 0 && (
            <div className="mt-1 text-[11px] text-warning">{joinSkillScanWarnings(skill.warnings)}</div>
          )}
        </div>
      ))}
    </div>
  );
}
