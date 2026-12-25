// The outside agents the signed-in person answers for, on the Automations page: the one place their mandate is chosen,
// since no conversation is theirs. Who answers for none sees nothing, so the page doesn't tell that any exist.
import { useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import { MandateLine } from "./MandateDialog";

interface Mine { id: string; name: string; botId: string; pausedReason?: string }

export function ExternalAgentsMine() {
  const [agents, setAgents] = useState<Mine[]>([]);
  useEffect(() => {
    void api<{ agents?: Mine[] }>("/api/automations/external-agents").then((answer) => setAgents(answer.agents ?? []), () => setAgents([]));
  }, []);
  if (!agents.length) return null;
  return (
    <section aria-label={t("automations.external.title")} className="mt-6">
      <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-ink-tertiary">{t("automations.external.title")}</h3>
      <p className="mb-2 text-[12px] leading-relaxed text-ink-secondary">{t("automations.external.reach")}</p>
      <ul className="space-y-2">
        {agents.map((agent) => (
          <li key={agent.id} className="rounded-xl border border-hairline/45 bg-inset/50 px-3.5 py-3">
            <p className="text-[13px] font-medium text-ink">{agent.name}{agent.pausedReason && <span className="ml-2 font-normal text-warning">{t("automations.external.stopped")}</span>}</p>
            <MandateLine id={agent.id} name={agent.name} />
          </li>
        ))}
      </ul>
    </section>
  );
}
