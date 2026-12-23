import { activeLocale, t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import type { LocaleKey } from "@/locales";
import { useCan } from "@/lib/use-permission";
import type { Bot } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { CAPABILITIES, type CapabilityId } from "../../../shared/capabilities";
import { isToolGroup, type ToolGroup } from "../../../shared/tool-groups";
import { openKeySettings } from "../keys/key-focus";
import { Switch } from "../SettingsPrimitives";
import { usageLine, useBotCapabilities } from "./bot-capabilities";

type Switchable = ToolGroup | "memory";
const BLOCKS: ReadonlyArray<{ id: "work" | "create" | "manage" | "claude"; items: readonly Switchable[] }> = [
  { id: "work", items: ["memory", "data", "email", "research", "conversations", "teamwork", "automations"] },
  { id: "create", items: ["pages", "cards", "images", "voice"] },
  { id: "manage", items: ["skill-authoring", "setup", "credentials"] },
  // Listed by the server for a bot on Claude only.
  { id: "claude", items: ["files", "web", "subagents"] },
];

/** What the bot stops doing while one is off. The ones that only weaken another say it while that other is on. */
const LOST: Partial<Record<Switchable, LocaleKey>> = {
  memory: "botAccess.capabilities.memory.lost", data: "botAccess.capabilities.data.lost", pages: "botAccess.capabilities.pages.lost",
  teamwork: "botAccess.capabilities.teamwork.lost", automations: "botAccess.capabilities.automations.lost",
  "skill-authoring": "botAccess.capabilities.skill-authoring.lost", credentials: "botAccess.capabilities.credentials.lost",
  files: "botAccess.capabilities.files.lost", web: "botAccess.capabilities.web.lost", subagents: "botAccess.capabilities.subagents.lost",
};
/** What is lost here is most of what a bot does on its own, so it is said before the switch is touched. */
const SAID_FIRST: ReadonlySet<Switchable> = new Set(["files"]);

/** What to save when `group` is switched. A saved name that is no longer a group is left out: the server refuses it. */
export function toolsOffAfter(saved: readonly ToolGroup[] | undefined, group: ToolGroup): ToolGroup[] {
  const off = (saved ?? []).filter(isToolGroup);
  return off.includes(group) ? off.filter((one) => one !== group) : [...off, group];
}

/** How many of the switches `bot` has off. */
export function capabilitiesOffCount(bot: Pick<Bot, "toolsOff" | "memoryEnabled" | "xResearch">): number {
  const off = new Set<string>((bot.toolsOff ?? []).filter(isToolGroup));
  if (bot.memoryEnabled === false) off.add("memory");
  if (bot.xResearch === false) off.add("research");
  return off.size;
}

/** One switch for each thing the bot can do on this server, with how much it was used and what turning it off costs. */
export function CapabilitiesCard({ bot, patch, bare = false }: { bot: Bot; /** In a pop-up that already has the title. */ bare?: boolean; patch: (patch: { toolsOff?: ToolGroup[]; memoryEnabled?: boolean; xResearch?: boolean }) => void }) {
  const advanced = useAdvancedMode();
  const known = useStoreSelector((s) => s.config?.toolGroups);
  const dispatch = useStoreDispatch();
  const ownKey = useStoreSelector((s) => s.config?.treg?.configured === true), planKey = useStoreSelector((s) => s.config?.xResearch?.included === true);
  const manages = useCan("bots.manage");
  const { answer, load } = useBotCapabilities(bot.id);

  const allowed = bot.xResearch !== false, researchHere = ownKey || planKey;
  const isOn = (id: CapabilityId) => id === "memory" ? bot.memoryEnabled !== false
    : !bot.toolsOff?.some((one) => one === id) && (id !== "research" || (allowed && researchHere));
  const read = typeof answer === "object" ? answer : null;
  const lines = new Map(read?.capabilities.map((line) => [line.id, line]));
  // Without the numbers, the switches this page can vouch for: Memory, what the server says it has, and what is off.
  // Research always has its line: it says where to add the key that brings it.
  const shown = (id: Switchable) => id === "research" ? answer !== "loading" : read ? lines.has(id) : answer === "failed" && (id === "memory" || known?.includes(id) || !isOn(id));
  const lost = (id: Switchable) => {
    const others = CAPABILITIES[id].weakens;
    return (isOn(id) && !SAID_FIRST.has(id)) || (others && !others.some((other) => shown(other as Switchable) && isOn(other))) ? undefined : LOST[id];
  };
  const toggle = (id: Switchable) => {
    if (id === "memory") return patch({ memoryEnabled: !isOn("memory") });
    // Whoever manages bots gives and takes research itself, which stops at once; its owner only trims it from new conversations.
    if (id !== "research" || !manages) return patch({ toolsOff: toolsOffAfter(bot.toolsOff, id) });
    if (isOn(id)) return patch({ xResearch: false });
    return patch({ ...(allowed ? {} : { xResearch: true }), ...(bot.toolsOff?.includes(id) ? { toolsOff: toolsOffAfter(bot.toolsOff, id) } : {}) });
  };
  const locked = (id: Switchable) => id === "memory" ? !!bot.busy : id === "research" && (!researchHere || manages === null || (!manages && !allowed));
  /** What only this line has to say: why its switch is held, or what it spends and when it stops. */
  const note = (id: Switchable) => {
    if (id === "memory") return bot.busy ? t("memory.busyHelp") : undefined;
    if (id !== "research") return undefined;
    if (!researchHere) return t("research.addKey");
    if (!allowed && manages === false) return t("research.withdrawn");
    return [t(ownKey ? "research.ownOn" : "research.planOn"), ...(manages && !bot.toolsOff?.includes(id) ? [t("research.atOnce")] : [])].join(" ");
  };

  return (
    <div className="rounded-xl bg-card p-4" data-testid="access-capabilities" aria-busy={answer === "loading"}>
      {!bare && <div className="text-[15px] font-medium text-ink">{t("botAccess.capabilities.title")}</div>}
      <p className="mt-0.5 text-[13px] text-ink-secondary">{t("botAccess.capabilities.description")}</p>
      <p className="mt-0.5 text-[13px] text-ink-secondary">{t("botAccess.capabilities.applies")}</p>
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
                const line = lines.get(id), warning = lost(id), aside = note(id), name = t(`botAccess.capabilities.${id}`);
                return (
                  <div key={id} data-capability={id} className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-ink">{name}</div>
                      <div className="text-[13px] text-ink-secondary">{t(`botAccess.capabilities.${id}.hint`)}</div>
                      {warning && <div data-capability-warning="" className="text-[13px] text-ink-secondary">{t(warning)}</div>}
                      {aside && <div data-capability-note="" className="text-[13px] text-ink-secondary">{aside}</div>}
                      {id === "research" && !researchHere && (
                        <button type="button" className="ui-button ui-button-sm my-1" onClick={() => dispatch(openKeySettings("treg"))}>{t("research.openKeys")}</button>
                      )}
                      {line?.restricted && <div className="text-[13px] text-ink-secondary">{t(`botAccess.capabilities.restricted.${line.restricted}`)}</div>}
                      {line && (
                        <div className="text-[12px] tabular-nums text-ink-tertiary">
                          {usageLine(line.calls, read?.since)}
                          {line.refused > 0 && <> · {line.refused === 1 ? t("botAccess.capabilities.refused.one") : t("botAccess.capabilities.refused", { count: line.refused.toLocaleString(activeLocale()) })}</>}
                          {advanced && <> · {t("botAccess.capabilities.size", { tokens: Number(line.tokens.toPrecision(2)).toLocaleString(activeLocale()) })}</>}
                        </div>
                      )}
                    </div>
                    <Switch checked={isOn(id)} aria-label={name} disabled={locked(id)} onClick={() => toggle(id)} className="disabled:cursor-not-allowed" />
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
