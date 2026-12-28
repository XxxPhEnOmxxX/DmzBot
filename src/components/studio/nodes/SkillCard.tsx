import { useCallback, useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { joinSkillScanWarnings } from "@/lib/skill-scan-warning";
import { api } from "@/state/api";
import { LoadFailed } from "../../LoadFailed";
import type { ManagedSkill } from "../../bot-settings/use-managed-skills";
import { ReadingCard } from "../open/ReadingCard";

/** A skill, to be read whole: its text, where it came from and what the scan said of it. */
export function SkillCard({ skill, path, onTurnOn, onClose }: { skill: ManagedSkill; /** Where its text is. */ path: string; /** Asks to turn it on, where the switch is. */ onTurnOn?: () => void; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => {
    let left = false;
    setText(null); setFailed(false);
    api<{ text?: string }>(path).then((read) => { if (!left) { if (read.text) setText(read.text); else setFailed(true); } }, () => { if (!left) setFailed(true); });
    return () => { left = true; };
  }, [path, tries]);
  const again = useCallback(() => setTries((now) => now + 1), []);
  return <ReadingCard title={skill.name} onClose={onClose} note={<>
    {skill.description && <p className="break-words">{skill.description}</p>}
    <p className="mt-1 break-all">{t("skills.source", { source: skill.source || t("skills.sourceUnknown") })}</p>
    {skill.sourceGone && <p className="mt-1">{t("skills.imported.sourceGone")}</p>}
    {skill.warnings.length > 0 && <p className="mt-1 break-words text-warning">{joinSkillScanWarnings(skill.warnings)}</p>}
    {onTurnOn && <button type="button" className="ui-button ui-button-sm mt-2" onClick={() => { onClose(); onTurnOn(); }}>{t("studio.skills.turnOn")}</button>}
  </>}>
    {failed ? <LoadFailed text={t("skills.error.load")} onRetry={again} /> : text === null ? <p role="status" className="text-ink-secondary">{t("skills.loading")}</p>
      : <pre aria-label={t("skills.fullSkill", { name: skill.name })} className="whitespace-pre-wrap break-words font-mono text-[12px] leading-[18px]">{text}</pre>}
  </ReadingCard>;
}
