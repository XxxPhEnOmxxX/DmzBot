import { useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { Select } from "../../Select";
import { TextField } from "../../TextField";
import { NodeModal } from "../open/NodeModal";

const NOTE = "text-[13px] leading-[18px] text-ink-secondary";

/** Writes into a simulated channel, as oneself or as somebody made up. A channel of a real service has none. */
export function TestChat({ channel, onClose }: { channel: { id: string; name: string; simulated: boolean }; onClose: () => void }) {
  const [as, setAs] = useState<"me" | "contact">("me"), [name, setName] = useState(""), [text, setText] = useState("");
  const [sent, setSent] = useState<{ id: string; who: string; text: string }[]>([]), [refused, setRefused] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const running = useRef(false);
  if (!channel.simulated) return null;
  const ready = text.trim() !== "" && (as === "me" || name.trim() !== "");

  async function send() {
    if (running.current || !ready) return;
    running.current = true;
    setBusy(true); setRefused(null);
    try {
      const made = await api<{ id: string }>(`/api/messengers/${channel.id}/simulate`, { method: "POST", body: JSON.stringify({ as, ...(as === "contact" && { name: name.trim() }), text }) });
      setSent((held) => [...held, { id: made.id, who: as === "me" ? t("studio.test.me") : name.trim(), text }]);
      setText("");
    } catch (error) {
      setRefused((error as Error).message);
    }
    running.current = false;
    setBusy(false);
  }

  return <NodeModal onClose={onClose} steps={[{
    title: t("studio.test.title", { channel: channel.name }),
    body: <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <p className={NOTE}>{t("studio.test.where")}</p>
      {sent.length > 0 && <ul aria-label={t("studio.test.sent")} className="flex flex-col gap-1">{sent.map((one) => <li key={one.id} className="break-words rounded-md bg-inset px-3 py-1.5 text-[13px]"><bdi className="font-medium">{one.who}</bdi>: <bdi>{one.text}</bdi></li>)}</ul>}
      {refused && <p role="alert" className="text-[13px] text-danger">{refused}</p>}
      <Select aria-label={t("studio.test.as")} value={as} onChange={(event) => setAs(event.target.value as "me" | "contact")}>
        <option value="me">{t("studio.test.me")}</option>
        <option value="contact">{t("studio.test.contact")}</option>
      </Select>
      {as === "contact" && <TextField label={t("studio.test.name")} maxLength={80} value={name} onChange={setName} />}
      <TextField label={t("studio.test.text")} value={text} onChange={setText} />
      <div className="flex justify-end"><button type="submit" className="ui-button ui-button-primary touch:min-h-11" disabled={busy || !ready}>{t("studio.test.send")}</button></div>
    </form>,
  }]} />;
}
