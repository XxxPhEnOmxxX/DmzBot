import { useCallback, useEffect, useId, useRef, useState } from "react";

import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { snapshotArrays } from "@/state/api";
import { api, type Bot } from "@/state/store";
import { CAPABILITIES, type CapabilityId } from "../../../shared/capabilities";
import type { CapabilityProfileId } from "../../../shared/capability-profiles";
import { TOOL_GROUPS, type ToolGroup } from "../../../shared/tool-groups";
import { Select } from "../Select";
import { Switch } from "../SettingsPrimitives";
import { InlinePreview } from "../studio/open/InlinePreview";
import { CAPABILITIES_WAIT_MS } from "./bot-capabilities";

export interface ProfilePatch { toolsOn?: CapabilityId[]; capabilityProfile?: CapabilityProfileId | null; browser?: boolean }

type Losable = ToolGroup | "memory";
const LOST: Partial<Record<Losable, LocaleKey>> = {
  memory: "botAccess.capabilities.memory.lost", data: "botAccess.capabilities.data.lost", pages: "botAccess.capabilities.pages.lost",
  teamwork: "botAccess.capabilities.teamwork.lost", automations: "botAccess.capabilities.automations.lost",
  "skill-authoring": "botAccess.capabilities.skill-authoring.lost", credentials: "botAccess.capabilities.credentials.lost",
  files: "botAccess.capabilities.files.lost", web: "botAccess.capabilities.web.lost", subagents: "botAccess.capabilities.subagents.lost",
};
/** What is lost here is most of what a bot does on its own, so it is said before the switch is touched. */
const SAID_FIRST: ReadonlySet<Losable> = new Set(["files"]);

/** What a bot stops doing while `id` is off. One that only weakens another says it while that other is on. */
export function lostWithout(id: Losable, isOn: (id: CapabilityId) => boolean, shown: (id: CapabilityId) => boolean = () => true): LocaleKey | undefined {
  const others = CAPABILITIES[id].weakens;
  return (isOn(id) && !SAID_FIRST.has(id)) || (others && !others.some((other) => shown(other) && isOn(other))) ? undefined : LOST[id];
}

/** One of `GET /api/capability-profiles`. */
export interface Profile {
  id: CapabilityProfileId;
  off: ToolGroup[];
  suggests?: { browser: false };
  measured: boolean;
  altered: boolean;
  bots: { id: string; name: string; keeps: ToolGroup[] }[];
}

const PROFILES = "/api/capability-profiles";

export interface CapabilityProfiles {
  list: Profile[] | null;
  /** What could not be done: read the list, or save the last change to a profile. */
  failed: "load" | "save" | null;
  /** The profile that `failed` to save, or that `undo` puts back. */
  touched: CapabilityProfileId | null;
  /** Puts back the last change to a profile, while there is one. */
  undo: (() => void) | null;
  load(): void;
  /** Changes a profile for all its bots; null is its original list. */
  adjust(profile: Profile, off: ToolGroup[] | null): void;
}

/** The ready-made profiles, for who manages bots: the server refuses anyone else, so for them nothing is asked. */
export function useCapabilityProfiles(manages: boolean): CapabilityProfiles {
  const [list, setList] = useState<Profile[] | null>(null), [failed, setFailed] = useState<CapabilityProfiles["failed"]>(null);
  const [undoing, setUndoing] = useState<{ id: CapabilityProfileId; off: ToolGroup[] } | null>(null);
  const [touched, setTouched] = useState<CapabilityProfileId | null>(null);
  const mounted = useRef(true), saving = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const load = useCallback(() => {
    if (!manages) return;
    api<{ profiles: Profile[] }>(PROFILES, { timeoutMs: CAPABILITIES_WAIT_MS })
      .then((answer) => snapshotArrays(answer, "profiles"))
      .then(({ profiles }) => { if (mounted.current) { setList(profiles); setFailed(null); } })
      .catch(() => { if (mounted.current) setFailed("load"); });
  }, [manages]);
  useEffect(load, [load]);

  const replace = (id: CapabilityProfileId, next: Partial<Profile>) => setList((now) => now?.map((one) => one.id === id ? { ...one, ...next } : one) ?? now);
  const save = async (id: CapabilityProfileId, before: ToolGroup[], off: ToolGroup[] | null, undoable: boolean) => {
    // One at a time: each change sends the whole list.
    if (saving.current) return;
    saving.current = true;
    setTouched(id);
    if (off) replace(id, { off });
    try {
      const { profile } = await api<{ profile: Omit<Profile, "bots"> }>(`${PROFILES}/${id}`, { method: "PATCH", body: JSON.stringify({ off }) });
      if (!mounted.current) return;
      replace(id, profile);
      setFailed(null);
      setUndoing(undoable ? { id, off: before } : null);
    } catch {
      if (!mounted.current) return;
      replace(id, { off: before });
      setFailed("save");
    } finally { saving.current = false; }
  };
  return {
    list: manages ? list : null, failed, touched, load,
    undo: undoing && (() => { void save(undoing.id, list?.find((one) => one.id === undoing.id)?.off ?? [], undoing.off, false); }),
    adjust: (profile, off) => { void save(profile.id, profile.off, off, true); },
  };
}

/** The bot's profile, at the top of its Capabilities card: choosing it and, for all its bots, adjusting it. Only a
 * measured profile is offered. A bot tied to one that is not (it takes the API, as the measuring does) says so here, with
 * the way out. */
export function CapabilityProfile({ bot, profiles, patch, previews = false }: { bot: Bot; profiles: CapabilityProfiles; patch: (patch: ProfilePatch) => void; previews?: boolean }) {
  const [applied, setApplied] = useState<CapabilityProfileId | null>(null), [adjusting, setAdjusting] = useState(false);
  const id = useId(), opener = useRef<HTMLButtonElement>(null);
  /** For a button that goes away once used: the keyboard keeps its place. */
  const andStay = (act: () => void) => () => { act(); opener.current?.focus(); };
  const { list, failed } = profiles;
  const current = list?.find((one) => one.id === bot.capabilityProfile), offered = list?.filter((one) => one.measured) ?? [];
  if (!list && failed === "load") {
    return bot.capabilityProfile ? (
      <p role="alert" data-capability-profile="" className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-danger">
        {t("botAccess.profile.loadError")}
        <button type="button" className="ui-button ui-button-sm" onClick={profiles.load}>{t("common.tryAgain")}</button>
      </p>
    ) : null;
  }
  if (!current && offered.length === 0) return null;

  const apply = (next: CapabilityProfileId | null) => {
    setApplied(next);
    // Without a profile there is nothing to be an exception to.
    patch(next ? { capabilityProfile: next } : { capabilityProfile: null, toolsOn: [] });
  };
  const suggestsBrowserOff = current && applied === current.id && current.suggests?.browser === false && bot.browser !== false && bot.computer !== "off";
  const unmeasured = current && !current.measured;

  return (
    <section data-capability-profile="" aria-labelledby={`${id}-title`} className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-44 flex-1">
          <h4 id={`${id}-title`} className="text-[13px] font-medium text-ink">{t("botAccess.profile.title")}</h4>
          <div className="text-[13px] text-ink-secondary">{unmeasured ? `${profileName(current)} · ${t("botAccess.profile.unmeasured")}` : t("botAccess.profile.hint")}</div>
        </div>
        {unmeasured
          ? <button type="button" className="ui-button ui-button-sm" onClick={() => apply(null)}>{t("botAccess.profile.remove")}</button>
          : (
            <Select className="w-52 max-w-full" size="sm" aria-labelledby={`${id}-title`} value={current?.id ?? ""} onChange={(event) => apply((event.target.value || null) as CapabilityProfileId | null)}>
              <option value="">{t("botAccess.profile.none")}</option>
              {offered.map((one) => <option key={one.id} value={one.id}>{one.altered && one !== current ? t("botAccess.profile.optionAltered", { name: profileName(one) }) : profileName(one)}</option>)}
            </Select>
          )}
      </div>
      {suggestsBrowserOff && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-ink-secondary">
          {t("botAccess.profile.browser")}
          <button type="button" className="ui-button ui-button-sm" onClick={andStay(() => patch({ browser: false }))}>{t("botAccess.profile.browserOff")}</button>
        </p>
      )}
      {current && !unmeasured && (
        <div className="mt-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button ref={opener} type="button" className="ui-button ui-button-sm" aria-expanded={adjusting} aria-controls={`${id}-adjust`} onClick={() => setAdjusting(!adjusting)}>{t("botAccess.profile.adjust")}</button>
            {current.altered && <span className="text-[13px] text-ink-secondary">{t("botAccess.profile.altered")}</span>}
          </div>
          <div id={`${id}-adjust`} hidden={!adjusting}>{adjusting && <Adjust bot={bot} profile={current} profiles={profiles} andStay={andStay} previews={previews} />}</div>
        </div>
      )}
    </section>
  );
}

export const profileName = (one: Profile) => t(`botAccess.profile.${one.id}`);

/** How far a change to a profile goes. */
export const profileReach = (count: number) => count === 0 ? t("botAccess.profile.reach.none") : count === 1 ? t("botAccess.profile.reach.one") : t("botAccess.profile.reach", { count });

/** The switches of a profile, for all its bots. `bot` is the one whose card this is in; Settings has none. With `previews`,
 * what gives its bots more waits for a yes. */
export function Adjust({ bot, profile, profiles, andStay, previews = false }: { bot?: Bot; previews?: boolean; profile: Profile; profiles: CapabilityProfiles; andStay: (act: () => void) => () => void }) {
  const others = profile.bots.filter((one) => one.id !== bot?.id), touched = profiles.touched === profile.id;
  const keeping = others.flatMap((one) => {
    const keeps = one.keeps.filter((id) => profile.off.includes(id));
    return keeps.length ? [{ ...one, keeps }] : [];
  });
  const label = (id: ToolGroup) => t(`botAccess.capabilities.${id}`);
  const lost = (id: ToolGroup) => lostWithout(id, (one) => !profile.off.some((off) => off === one));
  /** What waits for a yes: one capability, or the original list. */
  const [asking, setAsking] = useState<ToolGroup | "original" | null>(null);
  const change = (id: ToolGroup) => profiles.adjust(profile, profile.off.includes(id) ? profile.off.filter((one) => one !== id) : [...profile.off, id]);
  const toggle = (id: ToolGroup) => { if (previews && profile.off.includes(id)) return setAsking(id); setAsking(null); change(id); };
  const preview = (id: ToolGroup | "original") => asking === id && <InlinePreview
    title={id === "original" ? t("botAccess.profile.restore") : t("botAccess.profile.turnOn", { capability: label(id) })} sending={false}
    preview={{ mark: "", confirm: true, lines: [profileReach(others.length + (bot ? 1 : 0))], shown: [], gains: id === "original" ? [] : [{ family: "capability", meaning: "granted", text: label(id) }], losses: [], hidden: false, undoable: true }}
    onApply={() => { setAsking(null); if (id === "original") profiles.adjust(profile, null); else change(id); }} onCancel={() => setAsking(null)} />;
  return (
    <div className="mt-3 border-b border-hairline pb-4">
      {bot && <p className="text-[13px] text-ink-secondary">{profileReach(others.length + 1)}</p>}
      {keeping.map((one) => (
        <p key={one.id} dir="auto" className="text-[13px] text-ink-secondary">{t("botAccess.profile.keeps", { name: one.name, list: one.keeps.map(label).join(", ") })}</p>
      ))}
      <div role="status" className="empty:hidden mt-2">
        {touched && profiles.undo && profiles.failed !== "save" && (
          <p className="flex items-center gap-3 rounded-lg bg-inset px-3 py-2 text-[13px] text-ink-secondary">
            {t("botAccess.profile.changed")}
            <button type="button" onClick={andStay(profiles.undo)} className="ms-auto font-medium text-accent-text hover:underline">{t("common.undo")}</button>
          </p>
        )}
      </div>
      {touched && profiles.failed === "save" && <p role="alert" className="mt-2 text-[13px] text-danger">{t("botAccess.profile.saveError")}</p>}
      <div className="mt-3 flex flex-col gap-3">
        {TOOL_GROUPS.map((id) => (
          <div key={id} data-profile-capability={id} className="text-[13px] text-ink"><div className="flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              {label(id)}
              {lost(id) && <div className="text-pretty text-ink-secondary">{t(lost(id)!)}</div>}
            </div>
            <Switch checked={!profile.off.includes(id)} aria-label={`${t("botAccess.profile.title")}: ${label(id)}`} onClick={() => toggle(id)} />
          </div>{preview(id)}</div>
        ))}
      </div>
      {profile.altered && <button type="button" className="ui-button ui-button-sm mt-3" onClick={previews ? () => setAsking("original") : andStay(() => profiles.adjust(profile, null))}>{t("botAccess.profile.restore")}</button>}
      {preview("original")}
    </div>
  );
}
