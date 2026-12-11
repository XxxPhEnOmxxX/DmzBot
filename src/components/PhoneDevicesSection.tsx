import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import {
  type CompanionBridge,
  type CompanionRoute,
  type CompanionState,
  type PhoneSetupController,
} from "./PhoneSetupFlow";
import { RemoteAccessCheckRow } from "./RemoteAccessCheck";
import { SettingRow, SettingsGroup, SettingsLinkRow, SettingsRows, Switch } from "./SettingsPrimitives";
import { DialogTitle } from "./settings/SettingsDialog";
export { DialogTitle };
import { productName } from "../lib/brand";

export interface CompanionPanelStatus {
  label: string;
  good: boolean;
}

export interface TailscalePairingStatus {
  kind: "off" | "not-installed" | "signed-out" | "magicdns" | "waiting" | "ready" | "error";
  title: string;
  detail: string;
}

/** Any way in the person turned on; an older build's single switch reads as "on" while its sidecar runs. */
export const companionRoutesOn = (state: Pick<CompanionState, "enabled" | "routes">): boolean =>
  state.routes ? Object.values(state.routes).some((route) => route.on) : state.enabled;

export function deriveTailscalePairingStatus(
  state: Pick<CompanionState, "enabled" | "routes" | "tailscaleProblem" | "error">,
): TailscalePairingStatus {
  if (state.tailscaleProblem === "not-installed") return { kind: "not-installed", title: t("remote.tailscale.notInstalled"), detail: "" };
  if (state.tailscaleProblem === "no-cli") return { kind: "signed-out", title: t("remote.tailscale.noCli"), detail: "" };
  if (state.tailscaleProblem === "not-running") return { kind: "signed-out", title: t("remote.tailscale.notRunning"), detail: "" };
  if (state.tailscaleProblem === "needs-permission") return { kind: "signed-out", title: t("remote.tailscale.needsPermission", { app: productName() }), detail: "" };
  if (state.tailscaleProblem === "needs-approval") return { kind: "signed-out", title: t("remote.tailscale.needsApproval"), detail: "" };
  if (state.tailscaleProblem === "signed-out") return { kind: "signed-out", title: t("remote.tailscale.signIn"), detail: "" };
  if (state.tailscaleProblem === "custom-name") return { kind: "magicdns", title: t("remote.tailscale.customName"), detail: t("remote.tailscale.customNameDetail") };
  if (state.tailscaleProblem === "magicdns") return { kind: "magicdns", title: t("remote.tailscale.magicDns"), detail: t("remote.tailscale.magicDnsDetail") };
  if (state.error) return { kind: "error", title: t("remote.status.attention"), detail: state.error };
  const route = state.routes?.tailscale;
  if (!route?.on) return { kind: "off", title: t("remote.status.off"), detail: "" };
  if (!route.name) return { kind: "magicdns", title: t("remote.tailscale.magicDns"), detail: t("remote.tailscale.magicDnsDetail") };
  const title = t("remote.tailscale.ready", { name: route.name });
  return state.enabled
    ? { kind: "ready", title, detail: t("remote.tailscale.readyDetail") }
    : { kind: "waiting", title, detail: t("remote.tailscale.linkOff") };
}

/** Older app builds have no switch: on falls back to the check that turns it on, and off cannot be asked of them. */
export function setCompanionTailscale(companion: CompanionBridge, on: boolean): Promise<CompanionState> {
  if (companion.setTailscale) return companion.setTailscale(on);
  return on ? companion.refreshTailscale() : companion.state();
}

const NOTICE_KEY = {
  wifi: "remote.notice.wifi",
  tailscale: "remote.notice.tailscale",
} as const;

/** The update's one-time notes: each route it kept on, with Turn off beside OK. */
export function RouteNotices({ c, notices }: { c: PhoneSetupController; notices: CompanionRoute[] }) {
  if (notices.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-route-notices="">
      {notices.map((route) => (
        <div key={route} role="status" data-route-notice={route} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-inset px-3 py-2.5 text-[13px] text-ink">
          <span className="min-w-0">{t(NOTICE_KEY[route])}</span>
          <span className="flex shrink-0 gap-2">
            <button type="button" disabled={c.busy} className="rounded-lg border border-hairline/40 px-2.5 py-1 text-[12px] hover:bg-control disabled:opacity-40"
              onClick={() => void c.act((companion) => (route === "tailscale" ? setCompanionTailscale(companion, false) : companion.setRoute?.(route, false) ?? companion.state()))}>
              {t("remote.notice.turnOff")}
            </button>
            <button type="button" disabled={c.busy} className="rounded-lg px-2.5 py-1 text-[12px] text-ink-secondary hover:bg-control disabled:opacity-40"
              onClick={() => void c.act((companion) => companion.dismissNotice?.(route) ?? companion.state())}>
              {t("common.ok")}
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}

export function deriveCompanionPanelStatus(
  state: Pick<CompanionState, "enabled" | "routes" | "devices" | "error">,
): CompanionPanelStatus | null {
  if (state.error) return { label: t("remote.status.attention"), good: false };
  if (!companionRoutesOn(state)) return { label: t("remote.status.off"), good: false };
  const pairedCount = state.devices.length;
  if (!pairedCount) return null;
  return {
    label: pairedCount === 1 ? t("remote.status.pairedOne") : t("remote.status.pairedMany", { count: pairedCount }),
    good: true,
  };
}

export const relative = (at: number) => {
  const seconds = Math.round((Date.now() - at) / 1000);
  if (seconds < 90) return t("remote.time.justNow");
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t("remote.time.minutes", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t("remote.time.hours", { count: hours });
  return t("remote.time.days", { count: Math.round(hours / 24) });
};

/** "On · since Nov 7", "On · waiting for a paired device", or "Off". */
export function routeStateText(route: { on: boolean; since: number | null } | undefined, paired: number): string {
  if (!route?.on) return t("devices.route.off");
  if (paired === 0) return t("devices.route.waiting");
  return route.since ? t("devices.route.onSince", { date: new Date(route.since).toLocaleDateString(undefined, { month: "short", day: "numeric" }) }) : t("devices.route.on");
}

export function setRoute(companion: CompanionBridge, route: CompanionRoute, on: boolean): Promise<CompanionState> {
  if (route === "tailscale") return setCompanionTailscale(companion, on);
  return companion.setRoute?.(route, on) ?? (on ? companion.start([route]) : companion.state());
}

function RouteRow({ c, state, blocked }: { c: PhoneSetupController; state: CompanionState; blocked: string | null }) {
  const current = state.routes?.wifi;
  const inert = Boolean(blocked) && !current?.on;
  return (
    <SettingRow title={t("devices.route.wifi")} subtitle={t("phone.reach.wifiLine")}
      message={current?.on && state.devices.length === 0 ? routeStateText(current, 0) : inert ? blocked : undefined}>
      <span data-route-row="wifi" className="contents">
        <Switch checked={current?.on === true} aria-label={t("devices.route.wifi")} disabled={c.busy || inert} title={blocked ?? undefined}
          onClick={() => void c.act((companion) => setRoute(companion, "wifi", !current?.on))} />
      </span>
    </SettingRow>
  );
}

export type PairStep = "consent" | "pairing";

/** A short line keeps compound words such as "End-to-end" whole: its hyphens never break a line. */
const keepWhole = (text: string) => text.replace(/(\p{L})-(?=\p{L})/gu, "$1\u2011");

/** The way in to turn on, as a checkbox row: the name, a line, and a note for it. */
function RouteCard({ chosen, onChoose, hint }: {
  chosen: boolean; onChoose: (on: boolean) => void;
  /** under the line (the local network permission) */
  hint?: ReactNode;
}) {
  return (
    <div data-route-card="wifi" data-chosen={chosen ? "" : undefined} className="flex flex-col gap-1 py-3">
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" name="pair-route" value="wifi" checked={chosen} onChange={(event) => onChoose(event.target.checked)}
          className="mt-0.5 size-4 shrink-0 accent-[var(--color-ink)]" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[14px] leading-5 text-ink">{t("devices.route.wifi")}</span>
          {/* One measure for the card's text: the line wraps like the hint under it (no early "pretty" wrap). */}
          <span className="text-[13px] leading-[18px] text-ink-secondary [text-wrap-style:auto]">{keepWhole(t("phone.reach.wifiLine"))}</span>
          {hint && <span className="mt-1 text-[12px] leading-4 text-ink-secondary">{hint}</span>}
        </span>
      </label>
    </div>
  );
}

/** Where Add a phone starts: at the code when a way in is already on, else at the choice. */
export const firstPairStep = (state: CompanionState): PairStep =>
  state.routes?.wifi?.on === true || state.routes?.tailscale?.on === true ? "pairing" : "consent";

/**
 * Add a phone's steps on This computer: the way the phone reaches it comes first, then the code (`codeView`, in the
 * page's own look). The page's Back is the way out; a code still open is cancelled when the steps go away.
 */
export function PairPhoneSteps({ c, state, codeView }: { c: PhoneSetupController; state: CompanionState; codeView: ReactNode }) {
  const [wifi, setWifi] = useState(true);
  const [step, setStep] = useState<PairStep>(() => firstPairStep(state));
  const opened = useRef(false);
  opened.current = step !== "consent";
  const cancel = useRef(c.cancel);
  cancel.current = c.cancel;
  // Checked a tick later: a development remount is not a close.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; window.setTimeout(() => { if (!mounted.current && opened.current) cancel.current(); }, 0); };
  }, []);
  const begin = async () => {
    if (!await c.act((bridge) => setRoute(bridge, "wifi", true))) return;
    setStep("pairing");
    c.useLocal();
  };
  const localHint = wifi && !state.routes?.wifi?.on && typeof window !== "undefined" && window.ogb?.platform === "darwin";
  if (step === "pairing") return <>{codeView}</>;
  return <>
    <p className="text-[13px] leading-[18px] text-ink-secondary">{t("phone.pair.howReach")}</p>
    <div role="group" aria-label={t("phone.pair.howReach")} className="-my-3 flex flex-col">
      <RouteCard chosen={wifi} onChoose={setWifi}
        hint={localHint ? <span data-local-network-hint="">{t("phone.pair.localNetworkHint", { app: productName() })}</span> : undefined} />
    </div>
    <p className="text-[12px] leading-4 text-ink-secondary">{t("phone.pair.footHere")}</p>
    {c.error && <p role="alert" className="text-[12px] leading-4 text-danger">{c.error}</p>}
    <div className="flex gap-2">
      <button type="button" disabled={c.busy || !wifi} onClick={() => void begin()} className="ui-button ui-button-primary" data-pair-turn-on="">{t("phone.pair.turnOnShow")}</button>
    </div>
  </>;
}

/** A pairing code still open: anyone holding it can pair until it runs out, so it can be revoked here. */
export function OpenCodeRow({ c, state }: { c: PhoneSetupController; state: CompanionState }) {
  const pairing = state.pairing;
  if (!pairing) return null;
  const until = new Date(pairing.expiresAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return (
    <div className="flex min-h-11 items-center justify-between gap-6 px-4 py-3" data-open-code="">
      <div className="min-w-0 text-[14px] leading-5 text-ink">
        {t("devices.openCode", { until })}
      </div>
      <button type="button" className="settings-quiet cursor-pointer" data-danger="" disabled={c.busy}
        onClick={() => void c.act((companion) => companion.pairing(false, pairing.token))}>{t("devices.revoke")}</button>
    </div>
  );
}

/** "Reaches this computer on the same Wi-Fi and private network." */
export function reachLine(state: Pick<CompanionState, "routes">): string {
  const on = (route: CompanionRoute) => state.routes?.[route]?.on === true;
  const ways = [
    on("wifi") && t("devices.reach.sameWifi"),
    on("tailscale") && t("devices.reach.privateNetwork"),
  ].filter((way): way is string => Boolean(way));
  if (ways.length === 0) return t("devices.reach.none");
  return t("devices.reach.line", { ways: new Intl.ListFormat(undefined, { type: "conjunction" }).format(ways) });
}

/** How a phone reaches this computer: nothing paired and no way on reads as one closed row. The private network is the
 * row in "You're here". */
export function ReachSection({ c, state, managedBy }: { c: PhoneSetupController; state: CompanionState; managedBy: string | null }) {
  const [showRoutes, setShowRoutes] = useState(false);
  const anyRoute = companionRoutesOn(state);
  if (!(showRoutes || state.devices.length > 0 || anyRoute)) {
    return (
      <SettingsGroup label={t("phone.reach.title")} block="reach">
        <SettingsRows>
          <SettingsLinkRow title={t("phone.reach.offAdding")} onClick={() => setShowRoutes(true)} data={{ "data-reach-fold": "" }} />
        </SettingsRows>
      </SettingsGroup>
    );
  }
  return (
    <SettingsGroup label={t("phone.reach.title")} block="reach">
      <SettingsRows>
        <RouteRow c={c} state={state} blocked={managedBy} />
        <SettingRow title={t("remote.keepAwake")} subtitle={t("phone.reach.awakeLine")} inert={!anyRoute ? t("remote.keepAwakeNeedsRoute") : undefined}>
          <Switch checked={state.keepAwake} aria-label={t("remote.keepAwakeAria")} disabled={c.busy || !anyRoute}
            onClick={() => void c.act((companion) => companion.keepAwake(!state.keepAwake))} />
        </SettingRow>
        <RemoteAccessCheckRow state={state} />
      </SettingsRows>
    </SettingsGroup>
  );
}

/** Your phone: one row in an untitled plain card. Where to get the phone app is said in plain words, with no link: the
 * desktop app never opens a store or a download. The code itself, and "scan this code", appear only in the dialog. */
export function PairRow({ reason, children }: { reason?: string | null; children: React.ReactNode }) {
  return (
    <SettingRow title={t("phone.pair.rowTitle")} subtitle={t("phone.pair.rowLine", { app: productName() })} message={reason ?? undefined}>
      {children}
    </SettingRow>
  );
}
