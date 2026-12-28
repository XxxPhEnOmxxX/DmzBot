import { BookOpen } from "lucide-react";
import { t } from "@/lib/i18n";
import { useEffect, useState } from "react";
import type { Bot } from "@/state/store";
import { useBotEditor } from "./BotEditorContext";
import { skillAuthoringEnabled, skillsLibraryEnabled } from "@/lib/feature-flags";
import { OrgSkillsCard } from "./OrgSkillsCard";
import { WriteCommandCard } from "./WriteCommandCard";
import { sameFields, useStoreSelector } from "@/state/store-select";
import { AddSkill } from "./AddSkill";
import { SkillList } from "./SkillList";
import { SkillReviewDialog, SkillViewDialog } from "./SkillReading";
import { useManagedSkills, useSkillImport, type ManagedSkill } from "./use-managed-skills";

export function SkillsSection({ bot }: { bot: Bot }) {
  const { request: api } = useBotEditor();
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const featureEnabled = skillAuthoringEnabled(state.config);
  const libraryOn = skillsLibraryEnabled(state.config);
  const {
    skills, staged, loading, working, setWorking, error, setError, note, reviewing, setReviewing, refresh, toggle, enableReviewed, putOnAllBots,
    libraryPool, addFromLibrary, setAddFromLibrary, assignmentBusy, addToBot,
  } = useManagedSkills(bot);
  const [viewing, setViewing] = useState<{ name: string; text: string } | null>(null);
  const { source, setSource, importing, imported, submit } = useSkillImport(bot.id, { refresh, setError }, t("skills.error.import"));

  useEffect(() => {
    setViewing(null);
  }, [bot.id]);

  const remove = async (skill: ManagedSkill) => {
    if (skill.origin === "imported") {
      const stale = skill.sourceGone === true;
      if (!window.confirm(t(stale ? "skills.imported.removeStaleConfirm" : "skills.imported.removeConfirm", { name: skill.name }))) return;
      setWorking(skill.name);
      setError("");
      try {
        await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}${stale ? "?scope=all-bots" : ""}`, { method: "DELETE" });
        await refresh();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t("skills.error.remove"));
      } finally {
        setWorking("");
      }
      return;
    }
    if (skill.origin === "library") {
      if (assignmentBusy.current) return;
      if (!window.confirm(t("skills.unassignConfirm", { name: skill.name }))) return;
      assignmentBusy.current = true;
      setWorking(skill.name);
      setError("");
      try {
        await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`, { method: "DELETE" });
        await refresh();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t("skills.error.unassign"));
      } finally {
        assignmentBusy.current = false;
        setWorking("");
      }
      return;
    }
    if (!window.confirm(t(skill.allBots ? "skills.allBots.removeConfirm" : "skills.removeLearnedConfirm", { name: skill.name }))) return;
    setWorking(skill.name);
    setError("");
    try {
      await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}${skill.allBots ? "/all-bots" : ""}`, { method: "DELETE" });
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.remove"));
    } finally {
      setWorking("");
    }
  };

  const view = async (skill: ManagedSkill) => {
    setError("");
    try {
      const result = skill.origin === "library"
        ? ((await api(`/api/skills-library/${encodeURIComponent(skill.name)}`)) as { text?: string })
        : ((await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`)) as { text?: string });
      setViewing({ name: skill.name, text: result.text ?? "" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.load"));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl bg-card p-4">
        <div className="flex items-center gap-2">
          <BookOpen size={16} className="text-ink-secondary" />
          <div className="text-[15px] font-medium text-ink">{t("skills.learned.title")}</div>
        </div>
        <div className="mt-1 text-[12px] leading-relaxed text-ink-secondary">
          {featureEnabled ? t("skills.learned.hintOn") : t("skills.learned.hintOff")}
        </div>

        <AddSkill
          libraryOn={libraryOn}
          managed={{ libraryPool, addFromLibrary, setAddFromLibrary, addToBot, working }}
          imports={{ source, setSource, importing, submit }}
        />
        {imported && <div role="status" className="mt-1 text-[12px] text-ink-secondary">{[...imported, t("skills.import.reviewBelow")].join(" ")}</div>}

        <SkillList
          skills={skills}
          loading={loading}
          libraryOn={libraryOn}
          working={working}
          onView={(skill) => void view(skill)}
          onToggle={(skill) => void toggle(skill)}
          onPutOnAllBots={(skill) => void putOnAllBots(skill)}
          onRemove={(skill) => void remove(skill)}
        />
        {staged.length > 0 && (
          <div className="mt-2 text-[12px] text-warning">
            {staged.length === 1 ? t("skills.stagedOne") : t("skills.stagedMany", { count: staged.length })}
          </div>
        )}
        {note && <div className="mt-2 text-[12px] text-ink-secondary">{note}</div>}
        {error && <div role="alert" className="mt-2 text-[12px] text-danger">{error}</div>}
      </div>

      <WriteCommandCard bot={bot} taken={skills.map((skill) => skill.name)} onSaved={() => void refresh()} />

      <OrgSkillsCard bot={bot} onAdded={() => void refresh()} />

      {reviewing && (
        <SkillReviewDialog
          skill={reviewing.skill}
          text={reviewing.text}
          error={error}
          working={working === reviewing.skill.name}
          onCancel={() => setReviewing(null)}
          onEnable={() => void enableReviewed()}
        />
      )}

      {viewing && <SkillViewDialog name={viewing.name} text={viewing.text} working={Boolean(working)} onClose={() => setViewing(null)} />}
    </div>
  );
}
