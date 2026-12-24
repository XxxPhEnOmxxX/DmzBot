import { useState } from "react";

import { t } from "@/lib/i18n";
import { copyText } from "@/lib/copy-text";

const HIDDEN = "••••••••";

/** Whether a person may see a channel's secret again is decided here alone. Kept in this component's memory, never stored. */
export function ChannelSecret({ secret, onCopyFailed }: { secret: string; onCopyFailed: () => void }) {
  const [shown, setShown] = useState(false), [copied, setCopied] = useState(false);
  const copy = async () => {
    if (await copyText(secret) === "copied") setCopied(true);
    else onCopyFailed();
  };
  return (
    <div data-secret={shown ? "shown" : "masked"} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
      <span className="text-ink-secondary">{t("eventChannels.secret")}</span>
      <span className="min-w-0 break-all font-mono text-[12px] text-ink">{shown ? secret : HIDDEN}</span>
      <button type="button" aria-label={t(shown ? "automations.address.hideSecretLabel" : "automations.address.showSecretLabel")} onClick={() => setShown(!shown)} className="ui-button ui-button-sm ui-button-ghost">
        {t(shown ? "automations.address.hideSecret" : "automations.address.revealSecret")}
      </button>
      <button type="button" aria-label={t("automations.address.copySecretLabel")} onClick={() => void copy()} className="ui-button ui-button-sm ui-button-ghost">
        {t(copied ? "automations.address.copied" : "automations.address.copySecret")}
      </button>
    </div>
  );
}

/** An address as it may be shown before the person asks to see the secret inside it. */
export const withoutSecret = (url: string, secret?: string): string => (secret ? url.replaceAll(secret, HIDDEN) : url);
