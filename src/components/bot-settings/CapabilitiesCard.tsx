import { useCallback, useEffect, useState } from "react";

import { activeLocale, t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import type { LocaleKey } from "@/locales";
import { api, type Bot } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";
import type { BotCapabilities, BotCapability } from "../../../shared/bot-capabilities";
import { CAPABILITIES, type CapabilityId } from "../../../shared/capabilities";
import { isToolGroup, type ToolGroup } from "../../../shared/tool-groups";
import { Switch } from "../SettingsPrimitives";

type Switchable = ToolGroup | "memory";
const BLOCKS: ReadonlyArray<{ id: "work" | "create" | "manage"; items: readonly Switchable[] }> = [
  { id: "work", items: ["memory", "data", "email", "research", "conversations", "teamwork", "automations"] },
  { id: "create", items: ["pages", "cards", "images", "voice"] },
  { id: "manage", items: ["skill-authoring", "setup", "credentials"] },
];

/** What the bot stops doing while one is off. The ones that only weaken another say it while that other is on. */
const LOST: Partial<Record<Switchable, LocaleKey>> = {
  memory: "botAccess.capabilities.memory.lost", data: "botAccess.capabilities.data.lost", pages: "botAccess.capabilities.pages.lost",
  teamwork: "botAccess.capabilities.teamwork.lost", automations: "botAccess.capabilities.automations.lost",
  "skill-authoring": "botAccess.capabilities.skill-authoring.lost", credentials: "botAccess.capabilities.credentials.lost",
};

/** What to save when `group` is switched. A saved name that is no longer a group is left out: the server refuses it. */
export function toolsOffAfter(saved: readonly ToolGroup[] | undefined, group: ToolGroup): ToolGroup[] {
  const off = (saved ?? []).filter(isToolGroup);
  return off.includes(group) ? off.filter((one) => one !== group) : [...off, group];
}

function usageLine(line: Pick<BotCapability, "calls">, since: string | undefined): string {
  const { calls: count } = line;
  if (!since) return count === 0 ? t("botAccess.capabilities.unused") : count === 1 ? t("botAccess.capabilities.used.one") : t("botAccess.capabilities.used", { count: count.toLocaleString(activeLocale()) });
  const day = new Intl.DateTimeFormat(activeLocale(), { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(since));
  return count === 0 ? t("botAccess.capabilities.unusedSince", { day }) : count === 1 ? t("botAccess.capabilities.usedSince.one", { day }) : t("botAccess.capabilities.usedSince", { count: count.toLocaleString(activeLocale()), day });
}

/** One switch for each thing the bot can do on this server, with how much it was used and what turning it off costs. */
export function CapabilitiesCard({ bot, patch }: { bot: Bot; patch: (patch: { toolsOff?: ToolGroup[]; memoryEnabled?: boolean }) => void }) {
  const advanced = useAdvancedMode();
  const known = useStoreSelector((s) => s.config?.toolGroups);
  const [answer, setAnswer] = useState<BotCapabilities | "loading" | "failed">("loading");
  const load = useCallback(() => {
    let current = true;
    api<BotCapabilities>(`/api/bots/${encodeURIComponent(bot.id)}/capabilities`)
      .then((result) => { if (current) setAnswer(result); })
      .catch(() => { if (current) setAnswer("failed"); });
    return () => { current = false; };
  }, [bot.id]);
  useEffect(load, [load]);

  const isOn = (id: CapabilityId) => id === "memory" ? bot.memoryEnabled !== false : !bot.toolsOff?.some((one) => one === id);
  const read = typeof answer === "object" ? answer : null;
  const lines = new Map(read?.capabilities.map((line) => [line.id, line]));
  // Without the numbers, the switches this page can vouch for: Memory, what the server says it has, and what is off.
  const shown = (id: Switchable) => read ? lines.has(id) : answer === "failed" && (id === "memory" || known?.includes(id) || !isOn(id));
  const lost = (id: Switchable) => {
    const others = CAPABILITIES[id].weakens;
    return isOn(id) || (others && !others.some((other) => shown(other as Switchable) && isOn(other))) ? undefined : LOST[id];
  };
  const toggle = (id: Switchable) => patch(id === "memory" ? { memoryEnabled: !isOn("memory") } : { toolsOff: toolsOffAfter(bot.toolsOff, id) });

  return (
    <div className="rounded-xl bg-card p-4" data-testid="access-capabilities" aria-busy={answer === "loading"}>
      <div className="text-[15px] font-medium text-ink">{t("botAccess.capabilities.title")}</div>
      <p className="mt-0.5 text-[13px] text-ink-secondary">{t("botAccess.capabilities.description")}</p>
      {answer === "failed" && (
        <p role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-danger">
          {t("botAccess.capabilities.loadError")}
          <button type="button" className="ui-button ui-button-sm" onClick={load}>{t("common.tryAgain")}</button>
        </p>
      )}
      {BLOCKS.map((block) => {
        const items = block.items.filter(shown);
        return items.length > 0 && (
          <section key={block.id} data-capability-block={block.id} aria-labelledby={`capabilities-${block.id}`} className="mt-5">
            <h4 id={`capabilities-${block.id}`} className="text-[13px] font-semibold text-ink-secondary">{t(`botAccess.capabilities.block.${block.id}`)}</h4>
            <div className="mt-2 flex flex-col gap-3">
              {items.map((id) => {
                const line = lines.get(id), warning = lost(id), name = t(`botAccess.capabilities.${id}`);
                return (
                  <div key={id} data-capability={id} className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-ink">{name}</div>
                      <div className="text-[13px] text-ink-secondary">{t(`botAccess.capabilities.${id}.hint`)}</div>
                      {warning && <div data-capability-warning="" className="text-[13px] text-ink-secondary">{t(warning)}</div>}
                      {line?.restricted && <div className="text-[13px] text-ink-secondary">{t(`botAccess.capabilities.restricted.${line.restricted}`)}</div>}
                      {line && (
                        <div className="text-[12px] tabular-nums text-ink-tertiary">
                          {usageLine(line, read?.since)}
                          {advanced && <> · {t("botAccess.capabilities.size", { tokens: Number(line.tokens.toPrecision(2)).toLocaleString(activeLocale()) })}</>}
                        </div>
                      )}
                    </div>
                    <Switch checked={isOn(id)} aria-label={name} onClick={() => toggle(id)} />
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
