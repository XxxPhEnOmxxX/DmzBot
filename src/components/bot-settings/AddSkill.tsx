import { t } from "@/lib/i18n";
import { inputCls } from "./field";
import { Select } from "../Select";
import type { useManagedSkills, useSkillImport } from "./use-managed-skills";

/** Adding a skill to the bot: from the server's library, or from an address. */
export function AddSkill({ libraryOn, managed, imports }: {
  libraryOn: boolean;
  managed: Pick<ReturnType<typeof useManagedSkills>, "libraryPool" | "addFromLibrary" | "setAddFromLibrary" | "addToBot" | "working">;
  imports: Pick<ReturnType<typeof useSkillImport>, "source" | "setSource" | "importing" | "submit">;
}) {
  const { libraryPool, addFromLibrary, setAddFromLibrary, addToBot, working } = managed;
  const { source, setSource, importing, submit } = imports;
  return libraryOn ? (
    <div className="mt-3 flex flex-col gap-1.5">
      {libraryPool.length > 0 ? (
        <div className="flex items-center gap-2">
          <Select size="lg" className="flex-1"
            aria-label={t("skills.library.addLabel")}
            value={addFromLibrary}
            disabled={Boolean(working)}
            onChange={(e) => setAddFromLibrary(e.target.value)}
          >
            <option value="">{t("skills.library.addPlaceholder")}</option>
            {libraryPool.map((skill) => (
              <option key={skill.name} value={skill.name}>{skill.name}</option>
            ))}
          </Select>
          <button
            type="button"
            disabled={!addFromLibrary || Boolean(working)}
            onClick={() => void addToBot()}
            className="shrink-0 rounded-lg bg-control px-3 py-2 text-[13px] text-ink hover:bg-raised-hover disabled:opacity-50"
          >
            {t("common.add")}
          </button>
        </div>
      ) : (
        <div className="text-[12px] text-ink-secondary">{t("skills.library.allAssigned")}</div>
      )}
      <div className="text-[12px] text-ink-secondary">{t("skills.library.manageHint")}</div>
    </div>
  ) : (
    <form
      className="mt-3 flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <input
        className={inputCls}
        placeholder={t("skills.import.placeholder")}
        aria-label={t("skills.import.label")}
        value={source}
        onChange={(e) => setSource(e.target.value)}
      />
      <button
        type="submit"
        disabled={Boolean(importing) || !source.trim()}
        className="shrink-0 rounded-lg bg-control px-3 py-2 text-[13px] text-ink hover:bg-raised-hover disabled:opacity-50"
      >
        {t(importing ? "skills.import.importing" : "skills.import.button")}
      </button>
    </form>
  );
}
