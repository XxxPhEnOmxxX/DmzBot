import { BOT_PROFILE_LIMITS } from "../../../../shared/bot-profile";
import { t } from "@/lib/i18n";
import { utf8Bytes } from "@/lib/soul";
import { SoulField } from "../../SoulField";
import { SoulChanges } from "../../bot-panel/SoulChanges";
import { NodeModal } from "../open/NodeModal";
import { useCard, useCardDraft } from "./card-hold";

/** The instructions, whole. Nothing is saved until the person says so; closed, what was typed waits. */
export function InstructionsModal({ onClose }: { onClose: () => void }) {
  const { bot, who, save, saving, below } = useCard(), { field, draft, type, drop } = useCardDraft("instructions");
  const soul = bot.soul ?? "", text = draft?.text ?? soul, changed = draft !== null && draft.text !== soul;
  const off = !changed || saving("instructions") || utf8Bytes(text) > BOT_PROFILE_LIMITS.soul;
  const keep = async () => { if (!off && await save({ soul: text }, { at: "instructions", said: t("common.saved"), absent: { soul: "" }, draft: field })) onClose(); };
  // Only for a long description moved here: what is typed goes by Save.
  const moved = (patch: { soul?: string; description?: string }) => void save(patch, { at: "instructions", said: t("common.saved"), absent: { soul: "", description: "" } });
  return <NodeModal onClose={onClose} steps={[{
    title: t("studio.card.instructions"),
    body: <div className="space-y-4">
      {changed && draft.base !== soul && <p role="status" className="text-[13px] text-warning">{t("studio.card.instructions.since")}</p>}
      <SoulField bot={bot} typed={{ text, onText: (next) => type(next, soul), drift: who.setsUp }} onPatch={moved} />
      {below("instructions")}
      {who.setsUp && <SoulChanges bot={bot} />}
    </div>,
    foot: <>
      {changed && <button type="button" className="ui-button" onClick={drop}>{t("studio.card.discard")}</button>}
      <button type="button" className="ui-button ui-button-primary" disabled={off} onClick={() => void keep()}>{t("common.save")}</button>
    </>,
  }]} />;
}
