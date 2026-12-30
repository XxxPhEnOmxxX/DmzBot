import { useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { applyChange } from "@/lib/studio/change-api";
import { api } from "@/state/api";
import { MESSENGER_KIND, type MessengerView, type Place } from "../../../../shared/messengers";
import { LoadFailed, Loading } from "../../LoadFailed";
import { Select } from "../../Select";
import { TextField } from "../../TextField";
import { NodeModal } from "../open/NodeModal";
import { ConnectModal } from "./ConnectModal";
import { useKinds } from "./use-channels";

/** A kind's own name, as the service is called: a proper name, never translated. */
const NAMES: Readonly<Record<string, string>> = { [MESSENGER_KIND.telegram]: "Telegram", [MESSENGER_KIND.whatsappQr]: "WhatsApp", [MESSENGER_KIND.whatsappOfficial]: "WhatsApp Business" };

/** A new channel: its kind and name, made where `place` says, and then connected in the same window. */
export function NewChannel({ place, hold, changed, onClose }: { place: Place; hold: () => () => void; changed: () => void; onClose: () => void }) {
  const { kinds, failed, again } = useKinds(true);
  const [picked, setPicked] = useState<string | null>(null), [name, setName] = useState("");
  const [made, setMade] = useState<MessengerView | null>(null), [refused, setRefused] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const running = useRef(false), kind = picked ?? kinds?.[0]?.kind;

  async function create() {
    if (running.current || !kind || !name.trim()) return;
    running.current = true;
    setBusy(true); setRefused(null);
    const release = hold();
    try {
      const list = () => api<{ channels: MessengerView[] }>("/api/messengers");
      // The order does not answer with what it made: it is the one that was not there before.
      const before = new Set((await list()).channels.map((one) => one.id));
      const answer = await applyChange({ op: "add_channel", kind, name: name.trim(), place });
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
    body: !kinds ? failed ? <LoadFailed onRetry={again} /> : <Loading /> : <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void create(); }}>
      {refused && <p role="alert" className="text-[13px] text-danger">{refused}</p>}
      <Select aria-label={t("studio.channels.kind")} value={kind} onChange={(event) => setPicked(event.target.value)}>
        {kinds.map((one) => <option key={one.kind} value={one.kind}>{NAMES[one.kind] ?? one.kind}</option>)}
      </Select>
      <TextField label={t("studio.channels.name")} maxLength={400} value={name} onChange={setName} />
      <div className="flex justify-end"><button type="submit" className="ui-button ui-button-primary touch:min-h-11" disabled={busy || !name.trim()}>{t("studio.channels.create")}</button></div>
    </form>,
  }]} />;
}
