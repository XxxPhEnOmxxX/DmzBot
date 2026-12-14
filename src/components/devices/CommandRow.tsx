import { Check, Copy } from "lucide-react";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { PAIR_COMMANDS } from "@/lib/pair-commands";

export function CommandRow({ label, command }: { label: string; command: string }) {
  const { state, copy } = useCopyFeedback(command);
  return (
    <div className="flex flex-col gap-1">
      {label && <span className="text-[12px] leading-4 text-ink-secondary">{label}</span>}
      <div className="flex min-w-0 items-start gap-2 rounded-lg bg-ink/[0.05] py-1 ps-3 pe-1">
        <code data-server-command="" className="min-w-0 flex-1 select-text py-1.5 font-mono text-[12px] leading-4 text-ink [overflow-wrap:anywhere]">{command}</code>
        <button type="button" onClick={copy} aria-label={state === "failed" ? t("common.copyFailed") : t("devicesPage.addFlow.copyCommand")} title={t("devicesPage.addFlow.copyCommand")} className="ui-icon-button shrink-0">
          {state === "copied" ? <Check size={14} aria-hidden="true" className="text-success" /> : <Copy size={14} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

/** The two ways to make a pairing code on the server, one copyable line each: from a checkout, and in the Docker or Podman image. */
export function PairCommandLines({ access = "full" }: { access?: keyof typeof PAIR_COMMANDS }) {
  const commands = PAIR_COMMANDS[access];
  return (
    <div data-pair-commands={access} className="flex flex-col gap-2">
      <CommandRow label={t("pair.command.checkout")} command={commands.checkout} />
      <CommandRow label={t("pair.command.image")} command={commands.image} />
    </div>
  );
}
