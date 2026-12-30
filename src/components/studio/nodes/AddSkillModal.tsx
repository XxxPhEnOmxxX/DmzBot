import { t } from "@/lib/i18n";
import { openExternalLink } from "@/lib/app-links";
import { SKILLS_SITE } from "@/lib/skill-import";
import { useCan } from "@/lib/use-permission";
import type { Bot } from "@/state/store";
import { useStoreDispatch } from "@/state/store-select";
import { AddSkill } from "../../bot-settings/AddSkill";
import { OrgSkillsCard } from "../../bot-settings/OrgSkillsCard";
import { useManagedSkills, useSkillImport } from "../../bot-settings/use-managed-skills";
import { WriteCommandCard } from "../../bot-settings/WriteCommandCard";
import { NodeModal } from "../open/NodeModal";

/** Every way a skill reaches this bot: from the library, by its address, written here, or from the organisation. */
export function AddSkillModal({ bot, libraryOn, onAdded, onClose }: { bot: Bot; libraryOn: boolean; onAdded: () => void; onClose: () => void }) {
  const managed = useManagedSkills(bot), { refresh, error, setError } = managed, organisation = useCan("server.manage") !== false;
  const dispatch = useStoreDispatch();
  // Where the panel looks for one: the installation's library when there is one, and the public site otherwise.
  const browse = () => (libraryOn ? dispatch({ type: "toggleAppSettings", open: true, section: "skills" }) : void openExternalLink(SKILLS_SITE));
  const added = async (left?: () => boolean) => { await refresh(left); onAdded(); };
  const imports = useSkillImport(bot.id, { refresh: added, setError }, t("skills.error.import"));
  const fromLibrary = async () => { await managed.addToBot(); onAdded(); };
  return <NodeModal onClose={onClose} steps={[{ title: t("studio.skills.adding"), body: <div className="flex flex-col gap-4">
    <div>
      <AddSkill libraryOn={libraryOn} managed={{ ...managed, addToBot: fromLibrary }} imports={imports} />
      {imports.imported && <p role="status" className="mt-2 text-[12px] leading-4 text-ink-secondary">{[...imports.imported, t("studio.skills.comesOff")].join(" ")}</p>}
      {error && <p role="alert" className="mt-2 text-[12px] leading-4 text-danger">{error}</p>}
      <button type="button" className="ui-button ui-button-sm mt-2" onClick={browse}>{t("botPanel.skills.browse")}</button>
    </div>
    <WriteCommandCard bot={bot} taken={managed.skills.map(({ name }) => name)} onSaved={() => void added()} />
    {organisation && <OrgSkillsCard bot={bot} onAdded={() => void added()} />}
  </div> }]} />;
}
