// Server mode (2026-12-14-28): a bot's own list of internet destinations. It only narrows the server's policy: with it,
// the bot reaches what both allow; without it, the server's policy applies. The list is not part of the bot's contract:
// GET /api/bots/:id/network answers it to who may change it and, to the bot's owner who may not, only that it is
// restricted. A change saves at once by PATCH; an emptied list goes as null.
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";

import { DataList } from "@/components/DataList";
import { TextField } from "@/components/TextField";
import { identityGet, identityPatch } from "@/identity/identity-api";
import { useIdentity } from "@/identity/use-identity";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { networkAllowPatch, withDestination, withoutDestination } from "../settings/agent-network/agent-network-state";
import { ADD_BESIDE_FIELD } from "../settings/agent-network/AgentNetworkSection";

type Answer = { networkAllow: string[] } | { restricted: boolean };
export type BotNetwork =
  | { list: string[]; reload: () => Promise<void> }
  | { restricted: true }
  | { failed: true; reload: () => Promise<void> };

/** What the bot's settings show about its destinations; null where there is nothing for this person. `asks`: false for
 * someone the server is known to refuse. */
export function useBotNetwork(botId: string, asks = true): BotNetwork | null {
  const server = useIdentity().status === "server" && asks;
  const [state, setState] = useState<{ botId: string; answer: Answer | "failed" | null }>({ botId, answer: null });
  const reload = useCallback(async () => {
    const result = await identityGet<Answer>(`/api/bots/${botId}/network`);
    const refused = !result.ok && (result.refusal.status === 403 || result.refusal.status === 404);
    setState({ botId, answer: result.ok ? result.data : refused ? null : "failed" });
  }, [botId]);
  useEffect(() => { if (server) void reload(); }, [server, reload]);
  if (!server || state.botId !== botId || state.answer === null) return null;
  if (state.answer === "failed") return { failed: true, reload };
  if ("networkAllow" in state.answer) return { list: state.answer.networkAllow, reload };
  return state.answer.restricted ? { restricted: true } : null;
}

type Saving = "idle" | "saving" | "saved";

/** `titled`: the card names itself; the bot panel's popup names it instead. */
export function BotNetworkAllow({ bot, network, titled = true }: { bot: Pick<Bot, "id" | "name">; network: BotNetwork; titled?: boolean }) {
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState<Saving>("idle");
  const [error, setError] = useState<string | null>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusAt = useRef<number | null>(null);
  const list = "list" in network ? network.list : [];
  useEffect(() => {
    if (focusAt.current === null || saving === "saving") return;
    const index = focusAt.current;
    focusAt.current = null;
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>("[data-bot-network-remove]") ?? [])];
    (buttons[Math.min(index, buttons.length - 1)] ?? fieldRef.current)?.focus();
  }, [list, saving]);

  const card = (children: React.ReactNode) => (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-hairline/40 bg-card p-4" data-bot-network>
      {titled && <div className="text-[15px] font-medium text-ink">{t("botSettings.networkAllow.title")}</div>}
      {children}
    </div>
  );
  if ("restricted" in network) return card(<p className="text-[13px] text-ink-secondary">{t("botSettings.networkAllow.restricted")}</p>);
  if ("failed" in network) {
    return card(
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-[13px] text-ink-secondary">{t("botSettings.networkAllow.loadFailed")}</p>
        <button type="button" className="ui-button ui-button-md rounded-full max-sm:min-h-11" onClick={() => void network.reload()}>{t("common.tryAgain")}</button>
      </div>,
    );
  }
  const { reload } = network;

  async function save(next: string[]): Promise<boolean> {
    setSaving("saving"); setError(null);
    const result = await identityPatch(`/api/bots/${bot.id}`, networkAllowPatch(next));
    if (!result.ok) {
      setSaving("idle");
      setError(result.refusal.message);
      return false;
    }
    // Read back: the server writes each destination its own way.
    await reload();
    setSaving("saved");
    return true;
  }

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (saving === "saving") return;
    const next = withDestination(list, draft);
    if ("error" in next) {
      setError(next.error === "duplicate" ? t("agentNetwork.duplicate", { destination: draft.trim() }) : null);
      fieldRef.current?.focus();
      return;
    }
    if (await save(next.list)) setDraft("");
    fieldRef.current?.focus();
  };
  const remove = (destination: string, index: number) => {
    focusAt.current = index;
    void save(withoutDestination(list, destination));
  };

  const busy = saving === "saving";
  return card(
    <>
      <p className="-mt-2.5 text-[13px] text-ink-secondary">{t("botSettings.networkAllow.note")}</p>
      <div ref={listRef} data-bot-network-destinations="">
        <DataList label={t("botSettings.networkAllow.list", { name: bot.name })} empty={t("botSettings.networkAllow.none")} className="-my-2.5"
          rows={list.map((destination, index) => ({
            id: destination,
            title: destination,
            actions: (
              <button type="button" data-bot-network-remove="" className="ui-icon-button max-sm:min-h-11 max-sm:min-w-11" disabled={busy}
                aria-label={t("agentNetwork.remove", { destination })} title={t("agentNetwork.remove", { destination })}
                onClick={() => remove(destination, index)}>
                <Trash2 size={16} aria-hidden="true" />
              </button>
            ),
          }))} />
      </div>
      <form data-bot-network-add="" onSubmit={(event) => void add(event)} noValidate className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <TextField ref={fieldRef} label={t("agentNetwork.field")} value={draft} onChange={(value) => { setDraft(value); setError(null); }}
          help={t("agentNetwork.fieldHelp")} error={error} autoComplete="off" className="min-w-0 flex-1" />
        <button type="submit" disabled={busy} className={ADD_BESIDE_FIELD}>{t("common.add")}</button>
      </form>
      <p role="status" data-bot-network-status="" className="min-h-4 text-[12px] leading-4 text-ink-secondary">
        {saving === "saving" ? t("common.saving") : saving === "saved" ? t("common.saved") : ""}
      </p>
    </>,
  );
}
