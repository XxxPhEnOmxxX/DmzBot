import { useEffect } from "react";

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
import { CapabilityProfile, useCapabilityProfiles, type ProfilePatch } from "./CapabilityProfile";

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

/** How many of the switches `bot` has off, with what its profile turns off and it does not keep. Claude's own tools have a
 * switch on Claude alone, so on another AI they count for nothing. */
export function capabilitiesOffCount(bot: Pick<Bot, "toolsOff" | "toolsOn" | "memoryEnabled" | "xResearch">, profileOff: readonly CapabilityId[] = [], driverKind?: string): number {
  const off = new Set<string>([...(bot.toolsOff ?? []).filter(isToolGroup), ...profileOff.filter((id) => !bot.toolsOn?.includes(id))]
    .filter((id) => driverKind === "claudeAgent" || !CAPABILITIES[id].natives));
  if (bot.memoryEnabled === false) off.add("memory");
  if (bot.xResearch === false) off.add("research");
  return off.size;
}

/** One switch for each thing the bot can do on this server, with how much it was used and what turning it off costs. */
export function CapabilitiesCard({ bot, patch, bare = false }: { bot: Bot; /** In a pop-up that already has the title. */ bare?: boolean; patch: (patch: { toolsOff?: ToolGroup[]; memoryEnabled?: boolean; xResearch?: boolean } & ProfilePatch) => void }) {
  const advanced = useAdvancedMode();
  const known = useStoreSelector((s) => s.config?.toolGroups);
  const dispatch = useStoreDispatch();
  const ownKey = useStoreSelector((s) => s.config?.treg?.configured === true), planKey = useStoreSelector((s) => s.config?.xResearch?.included === true);
  const manages = useCan("bots.manage");
  const { answer, load } = useBotCapabilities(bot.id);
  const read = typeof answer === "object" ? answer : null;
  const profiles = useCapabilityProfiles(manages === true), tied = bot.capabilityProfile;
  // What the profile turns off: null until someone who knows its list has said it, since an admin may have adjusted it.
  const profileOff = !tied ? [] : profiles.list?.find((one) => one.id === tied)?.off ?? (read?.profile?.id === tied ? read.profile.off : null);
  // Another person gave the bot a profile while this card is open.
  const outdated = read !== null && profileOff === null;
  useEffect(() => { if (outdated) load(); }, [outdated, load]);

  const allowed = bot.xResearch !== false, researchHere = ownKey || planKey;
  const inProfile = (id: CapabilityId) => profileOff?.includes(id) === true, kept = (id: CapabilityId) => bot.toolsOn?.includes(id) === true;
  const isOn = (id: CapabilityId) => id === "memory" ? bot.memoryEnabled !== false
    : (!inProfile(id) || kept(id)) && !bot.toolsOff?.some((one) => one === id) && (id !== "research" || (allowed && researchHere));
  const lines = new Map(read?.capabilities.map((line) => [line.id, line]));
  // Without the numbers, the switches this page can vouch for: Memory, what the server says it has, and what is off.
  // Research always has its line: it says where to add the key that brings it.
  // With a profile nobody could read, only Memory: no profile touches it.
  const shown = (id: Switchable) => profileOff === null ? id === "memory" && answer !== "loading" : id === "research" ? answer !== "loading" : read ? lines.has(id) : answer === "failed" && (id === "memory" || known?.includes(id) || !isOn(id));
  const lost = (id: Switchable) => {
    const others = CAPABILITIES[id].weakens;
    return (isOn(id) && !SAID_FIRST.has(id)) || (others && !others.some((other) => shown(other as Switchable) && isOn(other))) ? undefined : LOST[id];
  };
  const toggle = (id: Switchable) => {
    if (id === "memory") return patch({ memoryEnabled: !isOn("memory") });
    // Whoever manages bots gives and takes research itself, which stops at once; its owner only trims it from new conversations.
    const byPermission = id === "research" && manages === true, saved = bot.toolsOff?.includes(id), exceptions = bot.toolsOn ?? [];
    if (isOn(id)) return patch(byPermission ? { xResearch: false } : inProfile(id) ? { toolsOn: exceptions.filter((one) => one !== id) } : { toolsOff: toolsOffAfter(bot.toolsOff, id) });
    return patch({
      ...(byPermission && !allowed ? { xResearch: true } : {}), ...(saved ? { toolsOff: toolsOffAfter(bot.toolsOff, id) } : {}),
      ...(inProfile(id) && !kept(id) ? { toolsOn: [...exceptions, id] } : {}),
    });
  };
  const locked = (id: Switchable) => id === "memory" ? !!bot.busy : id === "research" && (!researchHere || manages === null || (!manages && !allowed));
  /** What only this line has to say: why its switch is held, or what it spends and when it stops. */
  const note = (id: Switchable) => {
    if (id === "memory") return bot.busy ? t("memory.busyHelp") : undefined;
    if (id !== "research") return undefined;
    if (!researchHere) return t("research.addKey");
    if (!allowed && manages === false) return t("research.withdrawn");
    return [t(ownKey ? "research.ownOn" : "research.planOn"), ...(manages && !bot.toolsOff?.includes(id) && (!inProfile(id) || kept(id)) ? [t("research.atOnce")] : [])].join(" ");
  };

  /** The profile's part in how the switch stands; the bot's own switch comes first. */
  const byProfile = (id: Switchable) => !inProfile(id) || bot.toolsOff?.some((one) => one === id) ? undefined
    : t(kept(id) ? "botAccess.profile.kept" : "botAccess.profile.turnedOff");

  return (
    <div className="rounded-xl bg-card p-4" data-testid="access-capabilities" aria-busy={answer === "loading"}>
      {!bare && <div className="text-[15px] font-medium text-ink">{t("botAccess.capabilities.title")}</div>}
      <p className="mt-0.5 text-[13px] text-ink-secondary">{t("botAccess.capabilities.description")}</p>
      <p className="mt-0.5 text-[13px] text-ink-secondary">{t("botAccess.capabilities.applies")}</p>
      <CapabilityProfile bot={bot} profiles={profiles} patch={patch} />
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
                const line = lines.get(id), warning = lost(id), aside = note(id), fromProfile = byProfile(id), name = t(`botAccess.capabilities.${id}`);
                return (
                  <div key={id} data-capability={id} className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-ink">{name}</div>
                      <div className="text-[13px] text-ink-secondary">{t(`botAccess.capabilities.${id}.hint`)}</div>
                      {fromProfile && <div data-capability-profile-note="" className="text-[13px] text-ink-secondary">{fromProfile}</div>}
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
