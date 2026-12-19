// posthog-js loads on demand: a static import would put ~240 kB into the startup bundle.
import type { CaptureResult, PostHog } from "posthog-js";
import { appVersion } from "@/lib/app-links";
import { ANALYTICS_TARGET, type AnalyticsTarget } from "./analytics-target";
import { onUsageDataChange, setLocalUsageChoice, usageDataOn, usageEventsMayStart } from "./usage-data";

let client: PostHog | undefined;
let loading: Promise<void> | undefined;
let pending: Array<(ph: PostHog) => void> = [];
/** Events wait in memory, up to this many, until the client can send them or the switch drops them. */
const MAX_PENDING = 100;
/** initAnalytics ran: the app wants the client as soon as it may start. */
let wanted = false;

export { analyticsOnboardingPassed, remoteIconsAllowed, serverPrivacyArrived, settleAnalyticsChoice, usageDataForcedBy } from "./usage-data";
export const analyticsEnabled = usageDataOn;
export const onAnalyticsChange = onUsageDataChange;

export type OptAction = "init" | "opt-in" | "opt-out" | "none";
export function optAction(enabled: boolean, running: boolean): OptAction {
  if (!enabled) return running ? "opt-out" : "none";
  return running ? "opt-in" : "init";
}

/** The client follows the switch: stopped, back on, or started once it may. */
function followSwitch() {
  const enabled = usageDataOn();
  if (!enabled) pending = [];
  switch (optAction(enabled, client !== undefined)) {
    case "opt-out":
      if (!client!.has_opted_out_capturing()) client!.opt_out_capturing();
      break;
    case "opt-in":
      if (client!.has_opted_out_capturing()) client!.opt_in_capturing({ captureEventName: false });
      break;
    case "init":
      if (wanted) void initAnalytics();
      break;
    case "none":
      break;
  }
}
onUsageDataChange(followSwitch);

export function setAnalyticsEnabled(enabled: boolean) {
  wanted ||= enabled;
  void setLocalUsageChoice(enabled);
}

export function initAnalytics(): Promise<void> {
  wanted = true;
  if (!analyticsEnabled() || !ANALYTICS_TARGET) pending = [];
  const target = ANALYTICS_TARGET;
  if (client || !target || !analyticsEnabled() || !usageEventsMayStart()) return Promise.resolve();
  loading ??= import("posthog-js")
    .then(({ default: posthog }) => start(posthog, target))
    .catch(() => {
      pending = [];
    })
    .finally(() => {
      loading = undefined;
    });
  return loading;
}

function start(posthog: PostHog, target: NonNullable<AnalyticsTarget>) {
  if (!analyticsEnabled()) {
    pending = [];
    return;
  }
  posthog.init(target.token, {
    api_host: target.host,
    autocapture: false, // never capture clicked-element text (conversation leak)
    capture_pageview: false,
    person_profiles: "identified_only",
    persistence: "localStorage",
    // PostHog's remote config `surveys: false` still fetches surveys.js.
    disable_surveys: true,
    save_referrer: false,
    save_campaign_params: false,
    disable_capture_url_hashes: true,
    before_send: beforeSend,
    // Security: posthog-js 1.415 posts /flags on load and every 5 minutes, even after opt_out_capturing(), with the stored
    // person properties (the first page's URL and referrer), and before_send never sees it. The app reads no flags.
    advanced_disable_flags: true,
  });
  // Security: posthog-js 1.415 stores the first page's URL and referrer under these keys while save_referrer or
  // save_campaign_params is on, and keeps them after both are turned off.
  for (const key of ["$initial_person_info", "$initial_referrer_info", "$initial_campaign_params"]) posthog.unregister(key);
  // opt_out_capturing() persists in PostHog's own storage, so a later opt-in would boot opted out.
  if (posthog.has_opted_out_capturing()) posthog.opt_in_capturing({ captureEventName: false });
  client = posthog;
  const platform = "browser";
  posthog.register({ app_version: appVersion(), surface: analyticsSurface(), platform });
  if (!localStorage.getItem("dmz-installed")) {
    localStorage.setItem("dmz-installed", new Date().toISOString());
    posthog.capture("app_first_open", { platform });
  }
  posthog.capture("app_opened", { platform });
  for (const call of pending.splice(0)) call(posthog);
}

// Security: posthog-js 1.415 adds the page's address to every event and person update: URL, host, path, referrer and
// campaign parameters, again as $initial_* and $session_entry_* copies. On a Cloud page that is the tenant's host, and
// query strings carry ids, so none of it may leave.
const LOCATION = new Set([
  "current_url", "url", "host", "pathname", "prev_pageview_pathname", "referrer", "referring_domain", "search_engine",
  "ph_keyword", "gad_source", "mc_cid", "gclid", "gclsrc", "dclid", "gbraid", "wbraid", "fbclid", "msclkid", "twclid",
  "li_fat_id", "igshid", "ttclid", "rdt_cid", "epik", "qclid", "sccid", "irclid", "_kx",
]);

export function locationProperty(key: string): boolean {
  const base = key.replace(/^\$/, "").replace(/^(?:initial_|session_entry_)/, "");
  return base.startsWith("utm_") || LOCATION.has(base);
}

function dropLocation(record: unknown) {
  if (!record || typeof record !== "object") return;
  for (const key of Object.keys(record)) if (locationProperty(key)) delete (record as Record<string, unknown>)[key];
}

export function withoutLocation(event: CaptureResult | null): CaptureResult | null {
  if (!event) return event;
  for (const part of [event.properties, event.$set, event.$set_once, event.properties?.$set, event.properties?.$set_once]) dropLocation(part);
  return event;
}

/** `$browser_type` is posthog-js's own guess from the user agent, sent only with its filter off: "bot" for the app. */
function beforeSend(event: CaptureResult | null): CaptureResult | null {
  if (event?.properties) delete event.properties.$browser_type;
  return withoutLocation(event);
}

export function analyticsSurface(): "local" | "server" {
  return "server";
}

function whenReady(call: (ph: PostHog) => void) {
  if (!analyticsEnabled() || !ANALYTICS_TARGET) return;
  if (client) call(client);
  else if ((loading || (wanted && !usageEventsMayStart())) && pending.length < MAX_PENDING) pending.push(call);
}

export function track(event: string, props?: Record<string, unknown>) {
  whenReady((ph) => ph.capture(event, props));
}

const GATE_KEY = "dmz-email-gate";
export function emailGateDone(): boolean {
  return Boolean(localStorage.getItem(GATE_KEY));
}
export function setEmailGateDone(status: "submitted" | "skipped") {
  localStorage.setItem(GATE_KEY, status);
}
