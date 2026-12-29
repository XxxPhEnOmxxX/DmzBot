// Who may ask a shared bot, on its panel (2026-12-13-14, L6h): the server names who may be chosen and refuses the rest,
// so who it does not let manage this bot sees nothing here.
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Select } from "@/components/Select";
import { t } from "@/lib/i18n";
import { focusChoice } from "./focus-choice";
import { api, ApiError } from "@/state/api";
import type { LinkAbility } from "../../../shared/agent-link";
import type { LinkAskers } from "../../../shared/agent-link-view";

const ABILITIES = ["ask", "work", "notify"] as const;
const KINDS = [["group", "groups", "agentLinks.askerGroup"], ["bot", "bots", "agentLinks.askerBot"], ["person", "people", "agentLinks.askerPerson"]] as const;

export function BotAskers({ botId, onAdded, titled = true, waiting = null, missing = null }: {
  botId: string;
  onAdded: () => void | Promise<void>;
  /** Whether it says itself what it is; not where its window does. */
  titled?: boolean;
  /** In its place while the server is asked, and when it did not say who may be chosen. */
  waiting?: ReactNode;
  missing?: ReactNode;
}) {
  const [askers, setAskers] = useState<LinkAskers | null>(null);
  const [refused, setRefused] = useState(false);
  const [chosen, setChosen] = useState("");
  const [can, setCan] = useState<LinkAbility[]>(["ask"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLElement>(null);
  useEffect(() => {
    let live = true;
    void api<LinkAskers>(`/api/agent-links/askers/${botId}`).then((got) => { if (live) setAskers(got); }, () => { if (live) setRefused(true); });
    return () => { live = false; };
  }, [botId]);
  if (!askers) return refused ? missing : waiting;

  const add = async () => {
    const [kind, id] = [chosen.slice(0, chosen.indexOf(":")), chosen.slice(chosen.indexOf(":") + 1)];
    setBusy(true);
    setError(null);
    try {
      await api("/api/agent-links", { method: "POST", body: JSON.stringify({ toBot: botId, from: { kind, id }, can }) });
      setChosen("");
      focusChoice(form.current);
      await onAdded();
    } catch (cause) {
      setError(t(cause instanceof ApiError && cause.status === 409 ? "agentLinks.exists" : "agentLinks.actionFailed"));
      focusChoice(form.current);
    }
    setBusy(false);
  };

  return (
    <section ref={form} data-link-askers aria-label={titled ? undefined : t("agentLinks.askers")} className="flex flex-col items-start gap-2 px-4 py-3">
      {titled && <h3 className="text-[13px] font-semibold text-ink">{t("agentLinks.askers")}</h3>}
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      <Select aria-label={t("agentLinks.askers")} value={chosen} onChange={(event) => setChosen(event.target.value)}>
        <option value="">{t("agentLinks.chooseAsker")}</option>
        {KINDS.flatMap(([kind, list, words]) => askers[list].map((one) => <option key={`${kind}:${one.id}`} value={`${kind}:${one.id}`}>{t(words, { name: one.name })}</option>))}
      </Select>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
        <legend className="mb-1 text-[12px] font-medium text-ink-secondary">{t("agentLinks.limitCan")}</legend>
        {ABILITIES.map((ability) => (
          <label key={ability} className="flex min-h-[36px] items-center gap-2 text-[13px] text-ink">
            <input type="checkbox" checked={can.includes(ability)} disabled={busy}
              onChange={() => setCan(can.includes(ability) ? can.filter((one) => one !== ability) : ABILITIES.filter((one) => one === ability || can.includes(one)))} />
            {t(`agentLinks.can.${ability}` as const)}
          </label>
        ))}
      </fieldset>
      <button type="button" data-link-asker-add className="ui-button ui-button-md rounded-full" disabled={busy || !chosen || can.length === 0} onClick={() => void add()}>{t("agentLinks.addAsker")}</button>
    </section>
  );
}
