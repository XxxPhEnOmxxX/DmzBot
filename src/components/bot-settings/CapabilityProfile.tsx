import { useCallback, useEffect, useId, useRef, useState } from "react";

import { t } from "@/lib/i18n";
import { api, type Bot } from "@/state/store";
import type { CapabilityId } from "../../../shared/capabilities";
import type { CapabilityProfileId } from "../../../shared/capability-profiles";
import { TOOL_GROUPS, type ToolGroup } from "../../../shared/tool-groups";
import { Select } from "../Select";
import { Switch } from "../SettingsPrimitives";

export interface ProfilePatch { toolsOn?: CapabilityId[]; capabilityProfile?: CapabilityProfileId | null; browser?: boolean }

/** One of `GET /api/capability-profiles`. */
interface Profile {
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
  const mounted = useRef(true), saving = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const load = useCallback(() => {
    if (!manages) return;
    api<{ profiles: Profile[] }>(PROFILES)
      .then(({ profiles }) => { if (mounted.current) { setList(profiles); setFailed(null); } })
      .catch(() => { if (mounted.current) setFailed("load"); });
  }, [manages]);
  useEffect(load, [load]);

  const replace = (id: CapabilityProfileId, next: Partial<Profile>) => setList((now) => now?.map((one) => one.id === id ? { ...one, ...next } : one) ?? now);
  const save = async (id: CapabilityProfileId, before: ToolGroup[], off: ToolGroup[] | null, undoable: boolean) => {
    // One at a time: each change sends the whole list.
    if (saving.current) return;
    saving.current = true;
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
    list: manages ? list : null, failed, load,
    undo: undoing && (() => { void save(undoing.id, list?.find((one) => one.id === undoing.id)?.off ?? [], undoing.off, false); }),
    adjust: (profile, off) => { void save(profile.id, profile.off, off, true); },
  };
}

/** The bot's profile, at the top of its Capabilities card: choosing it and, for all its bots, adjusting it. Only a
 * measured profile is offered. A bot tied to one that is not (it takes the API, as the measuring does) says so here, with
 * the way out. */
export function CapabilityProfile({ bot, profiles, patch }: { bot: Bot; profiles: CapabilityProfiles; patch: (patch: ProfilePatch) => void }) {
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

  const name = (one: Profile) => t(`botAccess.profile.${one.id}`);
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
          <div className="text-[13px] text-ink-secondary">{unmeasured ? `${name(current)} · ${t("botAccess.profile.unmeasured")}` : t("botAccess.profile.hint")}</div>
        </div>
        {unmeasured
          ? <button type="button" className="ui-button ui-button-sm" onClick={() => apply(null)}>{t("botAccess.profile.remove")}</button>
          : (
            <Select className="w-52 max-w-full" size="sm" aria-labelledby={`${id}-title`} value={current?.id ?? ""} onChange={(event) => apply((event.target.value || null) as CapabilityProfileId | null)}>
              <option value="">{t("botAccess.profile.none")}</option>
              {offered.map((one) => <option key={one.id} value={one.id}>{one.altered && one !== current ? t("botAccess.profile.optionAltered", { name: name(one) }) : name(one)}</option>)}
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
          <div id={`${id}-adjust`} hidden={!adjusting}>{adjusting && <Adjust bot={bot} profile={current} profiles={profiles} andStay={andStay} />}</div>
        </div>
      )}
    </section>
  );
}

function Adjust({ bot, profile, profiles, andStay }: { bot: Bot; profile: Profile; profiles: CapabilityProfiles; andStay: (act: () => void) => () => void }) {
  const others = profile.bots.filter((one) => one.id !== bot.id), count = others.length + 1;
  const keeping = others.flatMap((one) => {
    const keeps = one.keeps.filter((id) => profile.off.includes(id));
    return keeps.length ? [{ ...one, keeps }] : [];
  });
  const label = (id: ToolGroup) => t(`botAccess.capabilities.${id}`);
  const toggle = (id: ToolGroup) => profiles.adjust(profile, profile.off.includes(id) ? profile.off.filter((one) => one !== id) : [...profile.off, id]);
  return (
    <div className="mt-3 border-b border-hairline pb-4">
      <p className="text-[13px] text-ink-secondary">{count === 1 ? t("botAccess.profile.reach.one") : t("botAccess.profile.reach", { count })}</p>
      {keeping.map((one) => (
        <p key={one.id} dir="auto" className="text-[13px] text-ink-secondary">{t("botAccess.profile.keeps", { name: one.name, list: one.keeps.map(label).join(", ") })}</p>
      ))}
      <div role="status" className="empty:hidden mt-2">
        {profiles.undo && profiles.failed !== "save" && (
          <p className="flex items-center gap-3 rounded-lg bg-inset px-3 py-2 text-[13px] text-ink-secondary">
            {t("botAccess.profile.changed")}
            <button type="button" onClick={andStay(profiles.undo)} className="ms-auto font-medium text-accent-text hover:underline">{t("common.undo")}</button>
          </p>
        )}
      </div>
      {profiles.failed === "save" && <p role="alert" className="mt-2 text-[13px] text-danger">{t("botAccess.profile.saveError")}</p>}
      <div className="mt-3 flex flex-col gap-3">
        {TOOL_GROUPS.map((id) => (
          <div key={id} data-profile-capability={id} className="flex items-center justify-between gap-4 text-[13px] text-ink">
            {label(id)}
            <Switch checked={!profile.off.includes(id)} aria-label={`${t("botAccess.profile.title")}: ${label(id)}`} onClick={() => toggle(id)} />
          </div>
        ))}
      </div>
      {profile.altered && <button type="button" className="ui-button ui-button-sm mt-3" onClick={andStay(() => profiles.adjust(profile, null))}>{t("botAccess.profile.restore")}</button>}
    </div>
  );
}
