// Settings → Security → the agents' internet access (2026-12-14-28), for who holds agents.network: Free or only
// allowed destinations, the list of destinations, and in Free the destinations the agents reached. A change saves at
// once; the fixed blocks (internal, private and metadata networks) are said, never offered.
import { useCallback, useEffect, useReducer, useRef, useState, type FormEvent } from "react";
import { Loader2, Trash2 } from "lucide-react";

import { DataList, type DataListRow } from "@/components/DataList";
import { Segmented, SettingRow, SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { TextField } from "@/components/TextField";
import { identityGet, identityPut } from "@/identity/identity-api";
import { intlLocale, t } from "@/lib/i18n";
import { useStoreSelector } from "@/state/store-select";
import { useTeamPeople } from "@/state/team-people";
import {
  botLabel, destinationText, personLabel, POLICY_PATH, reachedPath, reachedReducer, withDestination, withoutDestination,
  type AgentNetworkMode, type AgentNetworkPolicy, type ReachedPage,
} from "./agent-network-state";

const SMALL_BUTTON = "ui-button ui-button-md rounded-full max-sm:min-h-11";
/** Add, beside a `TextField`: as tall as the field, and as far down as the field's label line (18px) and its 4px gap. */
export const ADD_BESIDE_FIELD = "ui-button ui-button-lg rounded-full self-start max-sm:min-h-11 sm:mt-[22px]";
const REMOVE_BUTTON = "ui-icon-button max-sm:min-h-11 max-sm:min-w-11";

type Saving = "idle" | "saving" | "saved";

/** Holds the space while it loads, and says so in words; the wheel only shows past 300 ms. */
function Loading({ className }: { className?: string }) {
  const [wheel, setWheel] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setWheel(true), 300); return () => clearTimeout(timer); }, []);
  return (
    <div role="status" className={className}>
      <span className="flex items-center gap-2 text-[13px] text-ink-secondary">
        <span aria-hidden="true" className="size-3.5">{wheel && <Loader2 size={14} className="animate-spin motion-reduce:animate-none" />}</span>
        {t("agentNetwork.loading")}
      </span>
    </div>
  );
}

/** A sentence that something could not be read, with Try again beside it. */
function Failed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <p className="min-w-0 flex-1 text-[13px] text-ink-secondary">{text}</p>
      <button type="button" className={SMALL_BUTTON} onClick={onRetry}>{t("common.tryAgain")}</button>
    </div>
  );
}

function ReachedDestinations() {
  const [state, dispatch] = useReducer(reachedReducer, { status: "loading" });
  const bots = useStoreSelector((store) => store.bots);
  const people = useTeamPeople()?.people;
  const read = useCallback(async (cursor?: string) => {
    const result = await identityGet<ReachedPage>(reachedPath(cursor));
    if (cursor === undefined) dispatch(result.ok ? { type: "loaded", page: result.data } : { type: "failed" });
    else dispatch(result.ok ? { type: "moreLoaded", page: result.data } : { type: "moreFailed" });
  }, []);
  useEffect(() => { void read(); }, [read]);
  const retry = () => { dispatch({ type: "reload" }); void read(); };
  const more = (cursor: string) => { dispatch({ type: "more" }); void read(cursor); };

  const rows: DataListRow[] = state.status === "ready" ? state.rows.map((row) => {
    const who = personLabel(row.person, people);
    return {
      id: `${row.host}:${row.port}:${row.bot}:${row.person ?? ""}`,
      title: destinationText(row),
      meta: [botLabel(row.bot, bots), who && t("agentNetwork.reached.askedBy", { person: who })].filter(Boolean).join(" · "),
      columns: [
        <span key="count" className="tabular-nums">{t(row.count === 1 ? "agentNetwork.reached.times.one" : "agentNetwork.reached.times.other", { count: row.count.toLocaleString(intlLocale()) })}</span>,
        <time key="last" dateTime={row.lastAt} className="tabular-nums">
          {t("agentNetwork.reached.last", { date: new Date(row.lastAt).toLocaleString(intlLocale(), { dateStyle: "short", timeStyle: "short" }) })}
        </time>,
      ],
    };
  }) : [];

  return (
    <SettingsGroup label={t("agentNetwork.reached.title")}>
      <SettingsRows>
        <div data-agent-network-reached="" aria-busy={state.status === "loading" || (state.status === "ready" && state.more === "loading") || undefined}>
          {state.status === "failed" ? <Failed text={t("agentNetwork.reached.failed")} onRetry={retry} /> : (
            <DataList label={t("agentNetwork.reached.title")} rows={rows} loading={state.status === "loading"} empty={t("agentNetwork.reached.empty")} flush />
          )}
          {state.status === "ready" && state.next !== undefined && (state.more === "failed"
            ? <Failed text={t("agentNetwork.reached.moreFailed")} onRetry={() => more(state.next!)} />
            : (
              <div className="border-t border-hairline/40 px-4 py-2">
                <button type="button" className={`${SMALL_BUTTON} ui-button-ghost`} disabled={state.more === "loading"} onClick={() => more(state.next!)}>
                  {t("agentNetwork.reached.more")}
                </button>
              </div>
            ))}
        </div>
      </SettingsRows>
    </SettingsGroup>
  );
}

export function AgentNetworkSection() {
  const [policy, setPolicy] = useState<AgentNetworkPolicy | null>(null);
  const [load, setLoad] = useState<"loading" | "failed" | "ready">("loading");
  const [saving, setSaving] = useState<Saving>("idle");
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  /** After a removal, the keyboard goes to the destination now in that place, else to the field. */
  const focusAt = useRef<number | null>(null);

  const read = useCallback(async () => {
    setLoad("loading");
    const result = await identityGet<AgentNetworkPolicy>(POLICY_PATH);
    if (!result.ok) { setLoad("failed"); return; }
    setPolicy(result.data);
    setLoad("ready");
  }, []);
  useEffect(() => { void read(); }, [read]);

  useEffect(() => {
    if (focusAt.current === null || saving === "saving") return;
    const index = focusAt.current;
    focusAt.current = null;
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>("[data-agent-network-remove]") ?? [])];
    (buttons[Math.min(index, buttons.length - 1)] ?? fieldRef.current)?.focus();
  }, [policy, saving]);

  async function save(next: AgentNetworkPolicy, fromField = false): Promise<boolean> {
    setSaving("saving"); setError(null); setFieldError(null);
    const result = await identityPut<AgentNetworkPolicy>(POLICY_PATH, next);
    if (!result.ok) {
      setSaving("idle");
      if (fromField) setFieldError(result.refusal.message); else setError(result.refusal.message);
      return false;
    }
    setPolicy(result.data);
    setSaving("saved");
    return true;
  }

  const choose = (mode: AgentNetworkMode) => { if (policy && mode !== policy.mode) void save({ ...policy, mode }); };
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!policy || saving === "saving") return;
    const next = withDestination(policy.destinations, draft);
    if ("error" in next) {
      setFieldError(next.error === "duplicate" ? t("agentNetwork.duplicate", { destination: draft.trim() }) : null);
      fieldRef.current?.focus();
      return;
    }
    if (await save({ ...policy, destinations: next.list }, true)) setDraft("");
    fieldRef.current?.focus();
  };
  const remove = (destination: string, index: number) => {
    if (!policy) return;
    focusAt.current = index;
    void save({ ...policy, destinations: withoutDestination(policy.destinations, destination) });
  };

  const busy = saving === "saving";
  return (
    <div data-settings-block="agent-network" className="flex scroll-mt-4 flex-col gap-6">
      <SettingsGroup label={t("agentNetwork.title")} description={t("agentNetwork.fixed")}>
        {load === "loading" && <SettingsRows><Loading className="flex min-h-11 items-center px-4 py-3" /></SettingsRows>}
        {load === "failed" && <SettingsRows><Failed text={t("agentNetwork.loadFailed")} onRetry={() => void read()} /></SettingsRows>}
        {load === "ready" && policy && (
          <>
            <SettingsRows>
              <SettingRow title={t("agentNetwork.mode")} subtitle={t(policy.mode === "free" ? "agentNetwork.mode.freeHelp" : "agentNetwork.mode.allowlistHelp")}>
                <Segmented<AgentNetworkMode> label={t("agentNetwork.mode")} value={policy.mode} disabled={busy} onChange={choose}
                  options={[{ value: "free", label: t("agentNetwork.mode.free") }, { value: "allowlist", label: t("agentNetwork.mode.allowlist") }]} />
              </SettingRow>
            </SettingsRows>
            {policy.mode === "allowlist" && (
              <SettingsRows>
                <div ref={listRef} data-agent-network-destinations="">
                  <DataList label={t("agentNetwork.list")} empty={t("agentNetwork.listEmpty")} flush
                    rows={policy.destinations.map((destination, index) => ({
                      id: destination,
                      title: destination,
                      actions: (
                        <button type="button" data-agent-network-remove="" className={REMOVE_BUTTON} disabled={busy}
                          aria-label={t("agentNetwork.remove", { destination })} title={t("agentNetwork.remove", { destination })}
                          onClick={() => remove(destination, index)}>
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      ),
                    }))} />
                </div>
                <form data-agent-network-add="" onSubmit={(event) => void add(event)} noValidate
                  className="flex flex-col gap-2 border-t border-hairline/40 px-4 py-3 sm:flex-row sm:items-start">
                  <TextField ref={fieldRef} label={t("agentNetwork.field")} value={draft} onChange={(value) => { setDraft(value); setFieldError(null); }}
                    help={t("agentNetwork.fieldHelp")} error={fieldError} autoComplete="off" className="min-w-0 flex-1" />
                  <button type="submit" disabled={busy} className={ADD_BESIDE_FIELD}>{t("common.add")}</button>
                </form>
              </SettingsRows>
            )}
            <p role="status" data-agent-network-status="" className="min-h-4 px-4 text-[12px] leading-4 text-ink-secondary">
              {saving === "saving" ? t("common.saving") : saving === "saved" ? t("common.saved") : ""}
            </p>
            {error && <p role="alert" data-agent-network-error="" className="px-4 text-[12px] leading-4 text-danger">{error}</p>}
          </>
        )}
      </SettingsGroup>
      {load === "ready" && policy?.mode === "free" && <ReachedDestinations />}
    </div>
  );
}
