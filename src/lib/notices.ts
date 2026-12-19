import { hintSeen, hintSeenPatch, type OnboardingStatus } from "@/lib/onboarding";

export const UPDATES_CONSENT_NOTICE = "updates-consent";
/** The Simple mode popup, once per browser (simple-mode-prompt.ts keeps whether it was closed). */
export const SIMPLE_MODE_NOTICE = "simple-mode-prompt";
export const CLOUD_INTRO = "cloud-trial-intro-v1";
export const CLOUD_TRIAL_NOTICE = "cloud-trial-notice";
export const CLOUD_NOTICE = "cloud-notice";
export const STAR_NOTICE = "github-star-dismissed";
/** The DmzBot Cloud popup (src/lib/cloud-offer-popup.ts): once per desktop, to someone on this computer's page with no Cloud
 * plan, the first time the window is quiet after this update, ahead of every other offer. Get DmzBot Cloud,
 * Not now, the X and Escape count it seen; a new id shows it once more. */
export const CLOUD_OFFER_NOTICE = "cloud-offer-2026-12";
/** A card from the project's announcements file (src/lib/announcements.ts keeps which ones each person saw, and allows one a
 * launch): after every notice someone must act on and every built-in offer, and it may follow the launch's notice once that
 * is closed, after the product-updates question. */
export const ANNOUNCEMENT_NOTICE = "announcement";

/**
 * Every notice, in the order a launch asks them: one launch shows one notice first, the first one due, and only FOLLOWERS may
 * come after it there. The rest wait for later launches, in this order.
 */
export const NOTICES = [
  SIMPLE_MODE_NOTICE,
  ANNOUNCEMENT_NOTICE,
  STAR_NOTICE,
] as const;

export type NoticeId = (typeof NOTICES)[number];

export type NoticeFacts = Record<NoticeId, boolean | null>;

/** What may still come in a launch another notice took: a card from the announcements file, which everyone is to see on
 * the first launch it may show in. */
export const FOLLOWERS: readonly NoticeId[] = [ANNOUNCEMENT_NOTICE];
/** The followers that are cards of their own: they never go ahead of a notice to act on, nor replace a card still up. */
const FOLLOWING_CARDS: readonly NoticeId[] = [ANNOUNCEMENT_NOTICE];
/** Notices the person has to act on. An announcement card never goes ahead of one, even one left for a later launch: it
 * waits for that launch and follows it there. */
export const MUST_ACT: readonly NoticeId[] = [];

/** `launch`: the notice this launch already showed (launchNotice), the only one besides FOLLOWERS that may show again in it.
 * `closed`: that notice was closed in this page, so it doesn't come back however its facts read. The following cards follow
 * only once the launch's notice is gone, so two cards never share the corner. */
export function nextNotice(facts: NoticeFacts, seen: (id: NoticeId) => boolean, launch: NoticeId | null = null, closed = false): NoticeId | null {
  const launchUp = launch !== null && !closed && !seen(launch) && facts[launch] !== false;
  let held = false;
  for (const id of NOTICES) {
    if (seen(id)) continue;
    if ((closed || (launch !== null && id !== launch)) && !FOLLOWERS.includes(id)) {
      if (id !== launch && MUST_ACT.includes(id) && facts[id] !== false) held = true;
      continue;
    }
    if (FOLLOWING_CARDS.includes(id) && id !== launch && (held || launchUp)) continue;
    if (facts[id] === null) return null;
    if (facts[id]) return id;
  }
  return null;
}

const LAUNCH_KEY = "dmz.launch.notice";
// Where browser storage is blocked, this page's memory stands in for it, so a claim still holds for the page.
let launchMemory: NoticeId | null = null;
const isNotice = (id: unknown): id is NoticeId => (NOTICES as readonly unknown[]).includes(id);

/** The first notice this launch showed, kept for the window's session, so a reload is the same launch. */
export function launchNotice(): NoticeId | null {
  try {
    const id = sessionStorage.getItem(LAUNCH_KEY);
    if (isNotice(id)) return id;
  } catch {}
  return launchMemory;
}

/** The first claim of a launch holds; a later one changes nothing. */
export function markLaunchNotice(id: NoticeId): void {
  if (launchNotice()) return;
  try {
    sessionStorage.setItem(LAUNCH_KEY, id);
  } catch {
    launchMemory = id;
  }
}

const stored = (id: string): string | null => { try { return localStorage.getItem(id); } catch { return null; } };
const store = (id: string, value: string) => { try { localStorage.setItem(id, value); } catch {} };

export function noticeSeen(record: OnboardingStatus | undefined, id: string): boolean {
  return hintSeen(record, id) || stored(id) === "1";
}

export function dismissNotice(record: OnboardingStatus | undefined, id: string): { onboarding: { hintsSeen: string[] } } | null {
  store(id, "1");
  return hintSeenPatch(record, id);
}

export function localDay(now: number): string {
  const date = new Date(now), two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** The line atop a workspace of this computer's own: closed for good with its ✕, else shown on HOME_LINE_DAYS days at most
 * and for HOME_LINE_SPAN_DAYS from the first. Kept in the workspace's own config, so each workspace has its own. */
export const HOME_LINE_NOTICE = "home-line-profile";
const HOME_LINE_DAYS = 3, HOME_LINE_SPAN_DAYS = 7;
const homeLineDayHint = (day: string) => `${HOME_LINE_NOTICE}:day-${day}`;
const homeLineDays = (record: OnboardingStatus | undefined) => (record?.hintsSeen ?? [])
  .filter(id => id.startsWith(`${HOME_LINE_NOTICE}:day-`)).map(id => id.slice(`${HOME_LINE_NOTICE}:day-`.length))
  .filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day)).sort();
const dayNumber = (day: string) => { const [year, month, date] = day.split("-").map(Number); return Math.round(new Date(year!, month! - 1, date!).getTime() / 86_400_000); };

export function homeLineStage(record: OnboardingStatus | undefined, now: number): "due" | "done" {
  if (hintSeen(record, HOME_LINE_NOTICE)) return "done";
  const days = homeLineDays(record), today = localDay(now);
  if (days.includes(today)) return "due";
  if (days.length >= HOME_LINE_DAYS) return "done";
  return days.length && dayNumber(today) - dayNumber(days[0]!) >= HOME_LINE_SPAN_DAYS ? "done" : "due";
}

/** Today counted among the line's days: the patch to save, or null when today is counted already or the line is done. */
export function homeLineShown(record: OnboardingStatus | undefined, now: number): { onboarding: { hintsSeen: string[] } } | null {
  return homeLineStage(record, now) === "due" ? hintSeenPatch(record, homeLineDayHint(localDay(now))) : null;
}

export const LAUNCHED_AT = Date.now();

export function usedBefore(
  bots: ReadonlyArray<{ tasks?: ReadonlyArray<{ createdAt?: number; usage?: { turns: number } }> }>,
  launchedAt = LAUNCHED_AT,
): boolean {
  return bots.some(bot => bot.tasks?.some(task => (task.createdAt ?? Infinity) < launchedAt && (task.usage?.turns ?? 0) > 0) ?? false);
}
