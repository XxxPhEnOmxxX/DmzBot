import { useCallback, useEffect, useRef, useState } from "react";
import { Bot as BotIcon, X } from "lucide-react";

import { botOperator, personOperator, type BotOperatorsView, type OperatorKey, type OperatorView } from "../../../shared/bot-operators";
import { cn } from "@/lib/cn";
import { singleLineEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { api, type Bot } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";
import { useTeamPeople } from "@/state/team-people";
import { BotAvatar } from "../Avatar";
import { EntryFace } from "./ShareControls";
import { SuggestField, type Suggestion } from "./SuggestField";

const CARD = "min-w-0 rounded-xl border border-hairline/40 bg-card p-4";

/** Whether the bot's settings show its operators, to anyone who uses it: not before the single line, whose work they
 * open, nor on a person's own bot, which has none. */
export function useShowsOperators(bot: Pick<Bot, "defaultBot">): boolean {
  const on = useStoreSelector((state) => singleLineEnabled(state.config));
  return on && !bot.defaultBot;
}

/** Who may look and act across all of a bot's work (ADR 0034). The server says whether this person may change it. */
export function OperatorsSection({ bot }: { bot: Bot }) {
  return useShowsOperators(bot) ? <Operators key={bot.id} botId={bot.id} /> : null;
}

function Operators({ botId }: { botId: string }) {
  const [view, setView] = useState<BotOperatorsView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/api/bots/${botId}/operators`;

  const load = useCallback(async () => {
    setError("");
    try {
      setView(await api<BotOperatorsView>(path));
    } catch {
      setError(t("botAccess.operators.loadError"));
    }
  }, [path]);
  useEffect(() => { void load(); }, [load]);

  if (!view) {
    return error ? (
      <div data-bot-operators className={cn(CARD, "flex items-center gap-2 text-[13px]")}>
        <p role="alert" className="min-w-0 flex-1 text-danger">{error}</p>
        <button type="button" onClick={() => void load()} className="ui-button shrink-0 rounded-full px-3">{t("botAccess.grants.retry")}</button>
      </div>
    ) : null;
  }

  // Security: the route takes the whole list, so a change goes over what the server has now, or it would give back what someone
  // else took away since this list was read.
  const change = async (to: (now: OperatorView[]) => OperatorView[]) => {
    if (busy) return;
    const before = view;
    setBusy(true);
    setError("");
    setView({ ...view, operators: to(view.operators) });
    try {
      const now = (await api<BotOperatorsView>(path)).operators, keysOf = (list: OperatorView[]) => list.map(({ key }) => key);
      setView(await api<BotOperatorsView>(path, { method: "PUT", body: JSON.stringify({ operators: keysOf(to(now)), seen: keysOf(now) }) }));
    } catch (cause) {
      setView(await api<BotOperatorsView>(path).catch(() => before));
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-bot-operators className={CARD}>
      <OperatorsList view={view} busy={busy} onAdd={(one) => void change((now) => [...now.filter(({ key }) => key !== one.key), one])} onRemove={(one) => void change((now) => now.filter(({ key }) => key !== one.key))} />
      {error && <p role="alert" className="mt-1.5 text-[13px] text-danger">{error}</p>}
    </div>
  );
}

/** The operators, and to who may change them the way to add one and to take each off. */
export function OperatorsList({ view, busy, onAdd, onRemove }: { view: BotOperatorsView; busy: boolean; onAdd: (one: OperatorView) => void; onRemove: (one: OperatorView) => void }) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const team = useTeamPeople();
  const bots = useStoreSelector((state) => state.bots);
  const faceOf = (key: OperatorKey) => {
    if (key.startsWith("person:")) return <EntryFace person={team?.people.find((one) => one.key === key.slice(7)) ?? null} size={32} />;
    const known = bots.find((one) => one.id === key.slice(4));
    return known ? <BotAvatar bot={known} size={32} animated={false} label="" />
      : <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center text-ink-secondary"><BotIcon size={16} /></span>;
  };
  const candidates: Suggestion[] = [
    ...(team?.people ?? []).flatMap((one) => (one.key ? [{ key: personOperator(one.key), name: one.name, detail: one.email }] : [])),
    ...(view.connectable ?? []).map((one) => ({ key: botOperator(one.id), name: one.name, detail: t("botAccess.operators.bot") })),
  ].filter((one) => !view.operators.some((operator) => operator.key === one.key)).map((one) => ({ ...one, face: faceOf(one.key) }));
  const find = (query: string) => {
    const wanted = query.trim().toLowerCase();
    return wanted ? candidates.filter((one) => `${one.name}\n${one.detail}`.toLowerCase().includes(wanted)) : candidates;
  };
  const add = (key: string) => {
    const chosen = candidates.find((one) => one.key === key);
    if (chosen) onAdd({ key: chosen.key as OperatorKey, name: chosen.name });
  };
  const remove = (one: OperatorView) => {
    // The row goes with its button: the keyboard stays here.
    rootRef.current?.querySelector("input")?.focus();
    onRemove(one);
  };

  return (
    <div ref={rootRef}>
      <p className="mb-1.5 text-[12px] leading-relaxed text-ink-secondary">{t("botAccess.operators.hint")}</p>
      {view.operators.length === 0 ? (!view.mayChange && <p className="text-[13px] text-ink">{t("botAccess.operators.empty")}</p>) : (
        <ul aria-label={t("botAccess.operators")} className={cn("flex flex-col", view.mayChange && "mb-1.5")}>
          {view.operators.map((one) => (
            <li key={one.key} data-operator={one.key} className="flex min-h-[40px] items-center gap-3 py-1">
              {faceOf(one.key)}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] leading-[18px] text-ink" title={one.name}>{one.name}</span>
                {one.inactive && <span className="block truncate text-[12px] leading-4 text-ink-secondary">
                  {t(one.key.startsWith("bot:") ? "botAccess.operators.notConnected" : "botAccess.operators.disabled")}
                </span>}
              </span>
              {view.mayChange && (
                <button type="button" disabled={busy} onClick={() => remove(one)} className="ui-icon-button shrink-0"
                  aria-label={t("botAccess.operators.remove", { name: one.name })} title={t("botAccess.operators.remove", { name: one.name })}>
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {view.mayChange && (
        <SuggestField label={t("botAccess.operators.add")} find={find} disabled={busy} onPick={add}
          none={t("botAccess.operators.nobodyLeft")} noMatch={t("botAccess.operators.noMatch")} listClassName="mt-1 max-h-[min(200px,30vh)]" />
      )}
    </div>
  );
}
