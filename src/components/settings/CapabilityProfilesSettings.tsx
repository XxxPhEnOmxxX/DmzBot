import { useId, useRef, useState } from "react";
import { Check } from "lucide-react";

import { cn } from "@/lib/cn";
import { sameDrawnBots } from "@/lib/drawn-bots";
import { t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";
import { api, type Bot } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { CAPABILITY_PROFILES, type CapabilityProfileId } from "../../../shared/capability-profiles";
import { isPlaceId } from "../../../shared/place-ids";
import { BotAvatar } from "../Avatar";
import { Adjust, profileName, profileReach, useCapabilityProfiles, type Profile, type ProfilePatch } from "../bot-settings/CapabilityProfile";
import { SettingRow, SettingsGroup, SettingsRows } from "../SettingsPrimitives";

/** What the last change to several bots did, shown under the profile it was made from. */
interface Outcome {
  profile: CapabilityProfileId;
  kind: "applied" | "removed" | "undone";
  changed: Bot[];
  failed: Bot[];
  /** What puts each changed bot back. */
  back: Map<string, ProfilePatch>;
  /** The browser was turned off with it. */
  browserOff?: boolean;
  /** Bots the browser suggestion is still open for. */
  browser: Bot[];
}
interface Change { bot: Bot; patch: ProfilePatch }

const hasBrowser = (bot: Bot) => bot.browser !== false && bot.computer !== "off";
const former = (bot: Bot): ProfilePatch => bot.capabilityProfile
  ? { capabilityProfile: bot.capabilityProfile, ...(bot.toolsOn?.length && { toolsOn: bot.toolsOn }) } : { capabilityProfile: null };

const NO_BOTS: Bot[] = [];
const used = (bot: Bot) => [bot.capabilityProfile, bot.toolsOn?.join(), hasBrowser(bot)].join("|");
/** Whether two lists say the same here, so a bot's turn draws nothing in this page. */
const sameHere = (a: readonly Bot[], b: readonly Bot[]) => sameDrawnBots(a, b) && a.every((bot, i) => bot === b[i] || used(bot) === used(b[i]!));

/** The ready-made capability profiles, in Settings, for who manages bots: applying one to several bots and adjusting it.
 * Nothing shows while no profile is measured, save one a bot is already tied to, which only offers the way out. */
export function CapabilityProfilesSettings() {
  const profiles = useCapabilityProfiles(useCan("bots.manage") === true);
  const everyBot = useStoreSelector((state) => state.bots ?? NO_BOTS, sameHere), dispatch = useStoreDispatch();
  const [open, setOpen] = useState<{ profile: CapabilityProfileId; panel: "bots" | "adjust" } | null>(null);
  const [progress, setProgress] = useState<{ profile: CapabilityProfileId; done: number; count: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const running = useRef(false);
  const bots = everyBot.filter((bot) => !bot.hidden && !isPlaceId(bot.id));

  if (!profiles.list) {
    const expected = Object.values(CAPABILITY_PROFILES).some((one) => one.measured) || bots.some((bot) => bot.capabilityProfile);
    return profiles.failed === "load" && expected ? (
      <Section>
        <p role="alert" className="flex flex-wrap items-center gap-2 px-4 py-3 text-[13px] text-danger">
          {t("botAccess.profile.loadError")}
          <button type="button" className="ui-button ui-button-sm" onClick={profiles.load}>{t("common.tryAgain")}</button>
        </p>
      </Section>
    ) : null;
  }
  const listed = profiles.list.filter((one) => one.measured || one.bots.length > 0 || outcome?.profile === one.id);
  if (listed.length === 0) return null;

  /** One bot after another, each by its own route, so each is checked and recorded as when changed alone. */
  const run = async (profile: CapabilityProfileId, changes: Change[]): Promise<{ changed: Bot[]; failed: Bot[] } | null> => {
    if (running.current || changes.length === 0) return null;
    running.current = true;
    const changed: Bot[] = [], failed: Bot[] = [];
    for (const [done, { bot, patch }] of changes.entries()) {
      setProgress({ profile, done: done + 1, count: changes.length });
      try {
        const saved = await api<{ bot: Bot }>(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify(patch) });
        dispatch({ type: "botPatched", bot: saved.bot });
        changed.push(bot);
      } catch { failed.push(bot); }
    }
    running.current = false;
    setProgress(null);
    profiles.load();
    return { changed, failed };
  };
  const assign = async (profile: Profile, chosen: Bot[], kind: "applied" | "removed") => {
    const result = await run(profile.id, chosen.map((bot) => ({ bot, patch: { capabilityProfile: kind === "applied" ? profile.id : null } })));
    if (!result) return;
    setOutcome({
      profile: profile.id, kind, ...result, back: new Map(result.changed.map((bot) => [bot.id, former(bot)])),
      browser: kind === "applied" && profile.suggests?.browser === false ? result.changed.filter(hasBrowser) : [],
    });
  };
  const browserOff = async (now: Outcome) => {
    const result = await run(now.profile, now.browser.map((bot) => ({ bot, patch: { browser: false } })));
    if (!result) return;
    const back = new Map(now.back);
    for (const bot of result.changed) back.set(bot.id, { ...back.get(bot.id), browser: true });
    setOutcome({ ...now, back, failed: result.failed, browser: result.failed, browserOff: result.failed.length === 0 });
  };
  const undo = async (now: Outcome) => {
    const result = await run(now.profile, now.changed.map((bot) => ({ bot, patch: now.back.get(bot.id)! })));
    if (!result) return;
    // Those that could not go back stay changed, and can be tried again.
    setOutcome(result.failed.length ? { ...now, changed: result.failed, failed: result.failed, browser: [] } : { ...now, ...result, kind: "undone", browser: [] });
  };

  return (
    <Section>
      {listed.map((profile) => (
        <ProfileRow key={profile.id} profile={profile} bots={bots} profiles={profiles} busy={progress !== null}
          panel={open?.profile === profile.id ? open.panel : null} show={(panel) => setOpen(panel && { profile: profile.id, panel })}
          progress={progress?.profile === profile.id ? progress : null} outcome={outcome?.profile === profile.id ? outcome : null}
          assign={(chosen, kind) => assign(profile, chosen, kind)} browserOff={browserOff} undo={undo} />
      ))}
    </Section>
  );
}

const Section = ({ children }: { children: React.ReactNode }) => (
  <SettingsGroup label={t("settings.capabilityProfiles.title")} description={t("settings.capabilityProfiles.line")} block="capability-profiles">
    <SettingsRows>{children}</SettingsRows>
  </SettingsGroup>
);

function ProfileRow({ profile, bots, profiles, busy, panel, show, progress, outcome, assign, browserOff, undo }: {
  profile: Profile; bots: Bot[]; profiles: ReturnType<typeof useCapabilityProfiles>; busy: boolean;
  panel: "bots" | "adjust" | null; show: (panel: "bots" | "adjust" | null) => void;
  progress: { done: number; count: number } | null; outcome: Outcome | null;
  assign: (chosen: Bot[], kind: "applied" | "removed") => Promise<void>; browserOff: (now: Outcome) => Promise<void>; undo: (now: Outcome) => Promise<void>;
}) {
  const id = useId(), chooser = useRef<HTMLButtonElement>(null), adjuster = useRef<HTMLButtonElement>(null), status = useRef<HTMLDivElement>(null);
  const tied = bots.filter((bot) => profile.bots.some((one) => one.id === bot.id));
  /** For a button that goes away once used: the keyboard keeps its place. */
  const andStay = (act: () => void) => () => { act(); (chooser.current ?? status.current)?.focus(); };
  const toggle = (next: "bots" | "adjust") => show(panel === next ? null : next);
  const mark = !profile.measured ? t("botAccess.profile.unmeasured") : profile.altered ? t("botAccess.profile.altered") : null;
  return (
    <div data-profile={profile.id}>
      <SettingRow title={profileName(profile)} subtitle={[mark, profileReach(profile.bots.length)].filter(Boolean).join(" · ")}>
        {profile.measured ? (
          <div className="flex flex-wrap justify-end gap-2">
            <button ref={chooser} type="button" className="ui-button ui-button-sm" aria-expanded={panel === "bots"} aria-controls={`${id}-bots`} onClick={() => toggle("bots")}>{t("settings.capabilityProfiles.choose")}</button>
            <button ref={adjuster} type="button" className="ui-button ui-button-sm" aria-expanded={panel === "adjust"} aria-controls={`${id}-adjust`} onClick={() => toggle("adjust")}>{t("botAccess.profile.adjust")}</button>
          </div>
        ) : tied.length > 0 && (
          <button type="button" className="ui-button ui-button-sm" aria-disabled={busy} onClick={andStay(() => { void assign(tied, "removed"); })}>{t("botAccess.profile.remove")}</button>
        )}
      </SettingRow>
      <div ref={status} tabIndex={-1} className="px-4 outline-none">
        <div role="status">
          {progress ? <p className="pb-3 text-[13px] text-ink-secondary">{t("settings.capabilityProfiles.progress", progress)}</p>
            : outcome && outcome.changed.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-3 text-[13px] text-ink-secondary">
                <span className="min-w-0 flex-1">{done(outcome)}{outcome.kind === "applied" && outcome.browserOff && ` ${t("settings.capabilityProfiles.browserDone")}`}</span>
                {outcome.kind !== "undone" && <button type="button" onClick={andStay(() => { void undo(outcome); })} className="font-medium text-accent-text hover:underline">{t("common.undo")}</button>}
              </div>
            )}
        </div>
        {!progress && outcome && outcome.failed.length > 0 && (
          <p role="alert" dir="auto" className="pb-3 text-[13px] text-danger">{t("settings.capabilityProfiles.failed", { names: outcome.failed.map((bot) => bot.name).join(", ") })}</p>
        )}
        {!progress && outcome && outcome.browser.length > 0 && (
          <p className="flex flex-wrap items-center gap-2 pb-3 text-[13px] text-ink-secondary">
            <span className="min-w-44 flex-1">{outcome.browser.length === 1 ? t("settings.capabilityProfiles.browser.one") : t("settings.capabilityProfiles.browser", { count: outcome.browser.length })}</span>
            <button type="button" className="ui-button ui-button-sm" onClick={andStay(() => { void browserOff(outcome); })}>{t("botAccess.profile.browserOff")}</button>
          </p>
        )}
      </div>
      <div id={`${id}-bots`} hidden={panel !== "bots"}>
        {panel === "bots" && <ChooseBots profile={profile} bots={bots} busy={busy} apply={(chosen) => { show(null); andStay(() => { void assign(chosen, "applied"); })(); }} />}
      </div>
      <div id={`${id}-adjust`} hidden={panel !== "adjust"} className="px-4">
        {panel === "adjust" && <Adjust profile={profile} profiles={profiles} andStay={(act) => () => { act(); adjuster.current?.focus(); }} />}
      </div>
    </div>
  );
}

function done({ kind, changed }: Outcome): string {
  const one = changed.length === 1;
  if (kind === "undone") return t("settings.capabilityProfiles.undone");
  if (kind === "removed") return one ? t("settings.capabilityProfiles.removed.one") : t("settings.capabilityProfiles.removed", { count: changed.length });
  return one ? t("settings.capabilityProfiles.applied.one") : t("settings.capabilityProfiles.applied", { count: changed.length });
}

/** The bots, each with the profile it has now. Those already on this one are shown, not chosen. */
function ChooseBots({ profile, bots, busy, apply }: { profile: Profile; bots: Bot[]; busy: boolean; apply: (chosen: Bot[]) => void }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const chosen = bots.filter((bot) => picked.has(bot.id) && bot.capabilityProfile !== profile.id);
  const toggle = (id: string) => setPicked((now) => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next; });
  return (
    <div className="px-4 pb-4">
      <ul className="-mx-1 flex max-h-64 flex-col gap-0.5 overflow-y-auto p-1" aria-label={t("settings.capabilityProfiles.choose")}>
        {bots.map((bot) => {
          const here = bot.capabilityProfile === profile.id, on = here || picked.has(bot.id);
          return (
            <li key={bot.id}>
              <button type="button" role="checkbox" aria-checked={on} disabled={here} onClick={() => toggle(bot.id)}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-start hover:bg-raised/50 disabled:hover:bg-transparent">
                <BotAvatar bot={bot} state="happy" size={28} animated={false} />
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block truncate text-[14px] text-ink">{bot.name}</span>
                  {bot.capabilityProfile && <span className="block truncate text-[12px] text-ink-secondary">{here ? t("settings.capabilityProfiles.here") : t("settings.capabilityProfiles.now", { profile: t(`botAccess.profile.${bot.capabilityProfile}`) })}</span>}
                </span>
                <span aria-hidden="true" className={cn("flex size-[18px] shrink-0 items-center justify-center rounded-md border", !on ? "border-ink-tertiary/60" : here ? "border-ink-tertiary/60 text-ink-secondary" : "border-accent bg-accent text-accent-ink")}>
                  {on && <Check size={12} strokeWidth={3} />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="ui-button ui-button-sm mt-3" disabled={busy || chosen.length === 0} onClick={() => apply(chosen)}>
        {chosen.length === 1 ? t("settings.capabilityProfiles.apply.one") : t("settings.capabilityProfiles.apply", { count: chosen.length })}
      </button>
    </div>
  );
}
