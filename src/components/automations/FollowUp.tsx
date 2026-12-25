// One automation's follow-up in its panel (ADR 0021, 6): who answers for it, why it is paused, what waits for that
// person's yes or no, and what was refused. The server says who may answer; this only hides what they may not do.
import { useRef, useState } from "react";

import { codeText, useFollowUp } from "@/lib/automation-activity";
import { lastWhen, type Automation } from "@/lib/automations";
import { t } from "@/lib/i18n";
import { useMinuteTick } from "@/lib/minute-tick";
import { api } from "@/state/store";
import type { FollowUpPending } from "../../../shared/automation-follow-up";
import { TakeButton } from "./TakeButton";

/** Paused for want of authority; "awaiting-author" is a restored one, which has its own words. */
const AUTHORITY = new Set(["no-author", "author-inactive", "author-lacks-permission", "author-lacks-access"]);
const EVENTS_SHOWN = 10;
/** A tool's name; the route of a refused permission says nothing to a person. */
const toolName = (tool: string | undefined) => (tool && !tool.includes("/") ? tool : undefined);

export function FollowUp({ automation }: { automation: Automation }) {
  const minute = useMinuteTick();
  const { followUp, reload } = useFollowUp(automation.id, [automation.runs, automation.pausedReason, minute]);
  const [error, setError] = useState("");
  const answering = useRef(false);
  const [busy, setBusy] = useState(false);
  if (!followUp) return null;
  const { responsible, pendings } = followUp;
  const who = responsible.you ? t("automations.followUp.you") : responsible.name ?? t("automations.followUp.nobody");
  const events = followUp.events.filter((event) => event.type !== "mandate-waiting").slice(0, EVENTS_SHOWN);
  const paused = automation.pausedReason && AUTHORITY.has(automation.pausedReason) ? automation.pausedReason : null;

  const answer = async (pending: FollowUpPending, allow: boolean) => {
    // The ref, not `busy`: a second click before the page has drawn still sees `busy` false.
    if (answering.current) return;
    answering.current = true;
    setBusy(true);
    setError("");
    try { await api(`/api/automations/${automation.id}/pendings/${pending.id}`, { method: "POST", body: JSON.stringify({ allow }) }); }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { answering.current = false; setBusy(false); reload(); }
  };
  const what = (cls: string | undefined, tool: string | undefined) => [codeText("automations.class", cls), toolName(tool)].filter(Boolean).join(" · ");

  return (
    <section data-automation-follow-up="" className="space-y-2.5 text-[13px]">
      <h3 className="text-[12px] font-semibold uppercase tracking-wider text-ink-tertiary">{t("automations.followUp.title")}</h3>
      <p className="text-ink-secondary">{t("automations.followUp.responsible", { name: who })}</p>
      {paused && (
        <div className="space-y-1.5 rounded-xl border border-warning/40 bg-warning/10 p-3">
          <p className="text-ink">{codeText("automations.pausedReason", paused)}</p>
          {!responsible.you && <TakeButton automation={automation} label={t("automations.take.reactivate")} onTaken={reload} />}
        </div>
      )}
      {pendings.map((pending) => (
        <div key={pending.id} data-pending={pending.id} className="space-y-1.5 rounded-xl border border-hairline/45 bg-inset/50 p-3">
          <p className="text-ink">{pending.mine ? t("automations.followUp.waitingYou") : t("automations.followUp.waiting", { name: who })}</p>
          <p className="break-words text-ink-secondary">{[what(pending.cls, pending.tool), pending.target].filter(Boolean).join(" · ")}</p>
          {pending.mine && (
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={() => void answer(pending, true)} className="ui-button ui-button-sm">{t("automations.followUp.allow")}</button>
              <button type="button" disabled={busy} onClick={() => void answer(pending, false)} className="ui-button ui-button-sm">{t("automations.followUp.refuse")}</button>
            </div>
          )}
        </div>
      ))}
      {events.length > 0 && (
        <ul className="space-y-1">
          {events.map((event, index) => (
            <li key={index} data-follow-up-event={event.type} className="text-ink-secondary">
              <span className="text-ink">{codeText("automations.event", event.type)}</span>
              {[what(event.cls, event.tool), event.source?.replace(/^(mcp|app):/, ""), codeText("automations.why", event.reason), lastWhen(event.at), event.count > 1 ? `×${event.count}` : ""].filter(Boolean).map((part) => ` · ${part}`)}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
    </section>
  );
}
