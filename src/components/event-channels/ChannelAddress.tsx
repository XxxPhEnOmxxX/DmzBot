import { useState } from "react";
import { Copy } from "lucide-react";

import type { ChannelAddress as Address, ChannelView } from "../../../shared/event-channel-view";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import { ChannelSecret, withoutSecret } from "./ChannelSecret";
import type { ChannelChange } from "./use-channel-change";

/** Security: the address is asked for only by a click, and leaves with this component. */
export function ChannelAddress({ channel, busy, run }: { channel: ChannelView; busy: boolean; run: (change: ChannelChange) => void }) {
  const [address, setAddress] = useState<Address | null>(null);
  const [loading, setLoading] = useState(false), [copied, setCopied] = useState(false), [replacing, setReplacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const none = channel.state === "draft" && !channel.collecting;

  const show = async () => {
    setLoading(true); setError(null);
    try { setAddress(await api<Address>(`/api/event-channels/${channel.id}/address`)); }
    catch (cause) { setError((cause as Error).message); }
    finally { setLoading(false); }
  };
  const newSecret = () => run({
    method: "POST", path: "/secret", asks: { revision: channel.revision }, confirmLabel: t("eventChannels.address.create"),
    onAnswer: (answer) => { setCopied(false); setAddress(answer as Address); },
  });
  const copy = async () => {
    if (address && await copyText(address.url) === "copied") setCopied(true);
    else setError(t("automations.address.copyAddressFailed"));
  };

  return (
    <section className="space-y-2">
      <h3 className="text-[13px] font-medium text-ink">{t("eventChannels.address")}</h3>
      {!address && (none
        ? <button type="button" disabled={busy} onClick={newSecret} className="ui-button ui-button-md">{t("eventChannels.address.create")}</button>
        : <button type="button" disabled={loading} onClick={() => void show()} className="ui-button ui-button-md">{t("eventChannels.address.show")}</button>)}
      {address && <>
        <p className="break-all rounded-lg bg-inset px-2.5 py-2 font-mono text-[12px] text-ink">{withoutSecret(address.url, address.secret)}</p>
        <button type="button" onClick={() => void copy()} className="ui-button ui-button-sm"><Copy size={14} aria-hidden="true" />{t(copied ? "automations.address.copied" : "automations.address.copy")}</button>
        {address.header && <p className="break-words text-[13px] text-ink-secondary">{t("eventChannels.address.header", { header: address.header })}</p>}
        {address.secret && <ChannelSecret key={address.secret} secret={address.secret} onCopyFailed={() => setError(t("automations.address.copyFailed"))} />}
        <button type="button" disabled={busy} onClick={() => setReplacing(true)} className="ui-button ui-button-sm ui-button-ghost -ms-2.5">{t("eventChannels.secret.new")}</button>
      </>}
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      <ConfirmDialog open={replacing} title={t("eventChannels.secret.newTitle")} body={t("eventChannels.secret.newBody")} confirmLabel={t("eventChannels.secret.new")}
        onCancel={() => setReplacing(false)} onConfirm={() => { setReplacing(false); newSecret(); }} />
    </section>
  );
}
