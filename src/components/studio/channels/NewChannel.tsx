import { useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { applyChange } from "@/lib/studio/change-api";
import { useStoreSelector } from "@/state/store-select";
import { api } from "@/state/api";
import { MESSENGER_KIND, type MessengerView, type Place } from "../../../../shared/messengers";
import { LoadFailed, Loading } from "../../LoadFailed";
import { Select } from "../../Select";
import { TextField } from "../../TextField";
import { NodeModal } from "../open/NodeModal";
import { kindText } from "./channel-words";
import { ConnectModal } from "./ConnectModal";
import { useKinds } from "./use-channels";

/** A kind's own name, as the service is called: a proper name, never translated. */
const NAMES: Readonly<Record<string, string>> = { [MESSENGER_KIND.telegram]: "Telegram", [MESSENGER_KIND.whatsappQr]: "WhatsApp", [MESSENGER_KIND.whatsappOfficial]: "WhatsApp Business" };

/** No bot has this id: ids have no colon. */
const OWN = "own:";

/** A new channel: its kind, its name and who answers on it, made where `place` says, and then connected in the same window. */
export function NewChannel({ place, hold, changed, onClose }: { place: Place; hold: () => () => void; changed: () => void; onClose: () => void }) {
  const { kinds, failed, again } = useKinds(true);
  const [picked, setPicked] = useState<string | null>(null), [name, setName] = useState("");
  const [made, setMade] = useState<MessengerView | null>(null), [refused, setRefused] = useState<string | null>(null), [busy, setBusy] = useState(false);
  // The test channel comes last, so that it is never the one already picked.
  const offered = kinds && [...kinds].sort((a, b) => Number(a.simulated) - Number(b.simulated));
  const running = useRef(false), kind = picked ?? offered?.[0]?.kind;
  // Who answers when no other does: a bot's own channel has it already; elsewhere the server refuses to make one without.
  const needs = place.at !== "bot", [answers, setAnswers] = useState("");
  const bots = useStoreSelector((state) => state.bots).filter((bot) => !bot.defaultBot);
  const unavailable = offered?.find((one) => one.kind === kind)?.available === false, ownBot = needs && answers === OWN && kind ? kindText(kind, "ownBot") : null;
  const ready = !unavailable && Boolean(name.trim()) && (!needs || answers !== "");

  async function create() {
    if (running.current || !kind || !ready) return;
    running.current = true;
    setBusy(true); setRefused(null);
    const release = hold();
    try {
      const list = () => api<{ channels: MessengerView[] }>("/api/messengers");
      // The order does not answer with what it made: it is the one that was not there before.
      const before = new Set((await list()).channels.map((one) => one.id));
      const bot = !needs ? {} : { bot: answers === OWN ? { own: true as const } : { bot: answers } };
      const answer = await applyChange({ op: "add_channel", kind, name: name.trim(), place, ...bot });
      if (!answer.ok) setRefused(answer.message);
      else {
        changed();
        const found = (await list()).channels.find((one) => !before.has(one.id));
        if (found) setMade(found);
        else onClose();
      }
    } catch (error) {
      setRefused((error as Error).message);
    }
    release();
    running.current = false;
    setBusy(false);
  }

  if (made) return <ConnectModal channel={made} onClose={onClose} changed={changed} />;
  return <NodeModal onClose={onClose} steps={[{
    title: t("studio.channels.add"),
    body: !offered ? failed ? <LoadFailed onRetry={again} /> : <Loading /> : <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void create(); }}>
      {refused && <p role="alert" className="text-[13px] text-danger">{refused}</p>}
      <div className="grid touch:min-h-11">
        <Select aria-label={t("studio.channels.kind")} value={kind} onChange={(event) => setPicked(event.target.value)}>
          {offered.map((one) => <option key={one.kind} value={one.kind}>{one.simulated ? t("studio.channels.testKind") : NAMES[one.kind] ?? one.kind}</option>)}
        </Select>
      </div>
      {unavailable && <p role="status" className="text-[13px] leading-[18px] text-ink-secondary">{t("studio.channels.kindNeedsAddress")}</p>}
      <TextField label={t("studio.channels.name")} maxLength={400} value={name} onChange={setName} />
      {needs && <label className="flex flex-col gap-1 text-[12px] leading-4 text-ink-secondary">{t("studio.channels.default")}
        <div className="grid touch:min-h-11">
          <Select aria-label={t("studio.channels.default")} value={answers} onChange={(event) => setAnswers(event.target.value)}>
            <option value="">{t("studio.channels.linkWhich")}</option>
            <option value={OWN}>{t("studio.channels.ownBot")}</option>
            {bots.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
          </Select>
        </div>
      </label>}
      {ownBot && <p role="status" className="text-[13px] leading-[18px]">{ownBot}</p>}
      <div className="flex justify-end"><button type="submit" className="ui-button ui-button-primary touch:min-h-11" disabled={busy || !ready}>{t("studio.channels.create")}</button></div>
    </form>,
  }]} />;
}
