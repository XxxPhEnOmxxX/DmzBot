import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { api } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { APP_REPOSITORY, appVersion } from "@/lib/app-links";
import { announcementConditions, announcementPlan, announcementPlatform, announcementSurface, markLaunchAnnouncement, pickAnnouncement, providersRestricted, rememberCardSeen, rememberSponsorDay,
  reportAnnouncement, useAnnouncementCards, type SeenRecord } from "@/lib/announcements";
import { brandStatus } from "@/lib/brand";
import { cornerPopupWaits, firstChatQuiet, firstReplyPending } from "@/lib/corner-popup";
import { ANNOUNCEMENT_NOTICE, dismissNotice, launchNotice, markLaunchNotice, nextNotice, noticeSeen, SIMPLE_MODE_NOTICE, STAR_NOTICE, usedBefore } from "@/lib/notices";
import { SIMPLE_ONLY } from "@/lib/simple-only";
import { useAdvancedBackDue, useNewLookDue } from "@/lib/new-look";
import { useAdvancedMode } from "@/lib/interface-mode";
import { promotionsEnabled } from "@/lib/feature-flags";
import { useSimpleModePromptSeen } from "@/lib/simple-mode-prompt";
import { welcomeFinishedThisLaunch, type WelcomeViewer } from "@/lib/onboarding";
import { launchDialogShown, markLaunchDialog } from "@/lib/launch-dialogs";
import { useUpdaterState } from "@/lib/updater";
import { activeLocale, t } from "@/lib/i18n";
import { AnnouncementCard, announcementPlaceAction } from "./AnnouncementCard";
import { LinkButton, NoticeCard, NoticeToast, NotNowButton } from "./NoticeCard";
import { useDesktopNotices, useOtherDialogOpen } from "./notice-dialogs";
import { localDesktopPage } from "./onboarding/welcome-viewer";
import { useDmzBotWelcomeDue } from "./DmzBotWelcome";
import { NewLookNotice, reportNewLook } from "./NewLookNotice";
import { reportSimpleModePrompt, SimpleModePrompt } from "./SimpleModePrompt";

function StarCard({ onDismiss }: { onDismiss: () => void }) {
  return <NoticeCard titleId="github-star-title" notice="github-star" icon={Star} title={t("star.title")} onDismiss={onDismiss}>
    <p className="mb-3 mt-1 text-[13px] text-ink-secondary">{t("star.body")}</p>
    <div className="flex flex-wrap items-center gap-3">
      <LinkButton url={APP_REPOSITORY} label={t("star.button")} onOpened={onDismiss} />
      <NotNowButton onClick={onDismiss} />
    </div>
  </NoticeCard>;
}

export function AppNotices({ quiet = false, viewer = null, now = Date.now }: { quiet?: boolean; viewer?: WelcomeViewer | null; now?: () => number }) {
  const {
    config, liveCall,
    existing, firstChat, firstChatQuietNow,
    no_api_key, one_bot_only, no_routine,
  } = useStoreSelector((s) => ({
    config: s.config,
    liveCall: Boolean(s.liveCall && s.liveCall.status !== "ended"),
    existing: usedBefore(s.bots),
    firstChat: firstReplyPending(s),
    firstChatQuietNow: firstChatQuiet(s),
    ...announcementConditions(s),
  }), sameFields);
  const dispatch = useStoreDispatch();
  const promotions = promotionsEnabled(config);
  const remote = window.ogb?.remoteClient?.active === true;
  const local = localDesktopPage();
  const localDesktop = !remote && local && Boolean(window.ogb);
  const desktop = remote ? undefined : window.ogb?.desktopNotices;
  const desktopState = useDesktopNotices(desktop);
  const [organization, setOrganization] = useState<boolean | null>(window.ogb?.organization ? null : false);
  const [closed, setClosed] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [simpleShown, setSimpleShown] = useState(false);
  const [announcementShown, setAnnouncementShown] = useState<string | null>(null);
  const updater = useUpdaterState();
  const dmzBot = useDmzBotWelcomeDue(viewer);
  useEffect(() => {
    const org = window.ogb?.organization;
    if (!org) return;
    let active = true;
    const read = (next: { status: string; organization?: unknown }) => { if (active) setOrganization(next.status !== "signed-out" && Boolean(next.organization)); };
    const unsubscribe = org.onState(read);
    void org.state().then(read, () => { if (active) setOrganization(false); });
    return () => { active = false; unsubscribe(); };
  }, []);
  const record = config?.onboarding;
  const branded = brandStatus().source === "file";
  // Every page with the app's chrome, desktop or Cloud, new install or not: once per browser, as the mode is. With Simple
  // the only mode, its place goes to the word about the new look, only where Advanced was on; a browser put back on
  // Advanced gets the word that it is back there instead.
  const promptSeen = useSimpleModePromptSeen(), newLookDue = useNewLookDue(), backDue = useAdvancedBackDue(), advanced = useAdvancedMode();
  const advancedBack = backDue && advanced;
  const simpleDue = SIMPLE_ONLY ? newLookDue : advancedBack || !promptSeen;
  const simpleBlocked = useOtherDialogOpen(simpleDue) || liveCall;

  const waits = useStoreSelector((s) => cornerPopupWaits(s, updater, { quiet, idle: true, viewer, duringFirstChat: true }));
  // Promotions never land on a new install's first chat: they wait for its first reply, and the Simple mode popup
  // also for a launch after the one whose welcome just finished. Account and billing notices keep their own rules.
  // Unknown (null) until the bots have loaded, so nothing lower in the queue flashes up before them.
  // DmzBot's first-launch card goes first: the popup waits while it is due, and skips a launch the card used.
  const afterWelcome = welcomeFinishedThisLaunch() || launchDialogShown() === "dmzbot" || firstChat;
  const dmzBotFirst = dmzBot.due;
  // A card from the project's announcements file: never in the launch a welcome or DmzBot's card took, and src/lib/announcements.ts's rules for which card and for whom (once per person, one
  // sponsor card a week, none on a branded build).
  const remoteCards = useAnnouncementCards(!branded);
  const surface = announcementSurface(local, Boolean(config?.cloudHome || viewer?.cloudHome));
  const seenRecord: SeenRecord = { record, desktop: desktopState?.seen ?? [] };
  const picked = remoteCards.length === 0 ? null : pickAnnouncement(remoteCards, {
    facts: { nowMs: now(), version: appVersion(), platform: announcementPlatform(globalThis.navigator?.userAgent), surface, plan: announcementPlan(surface),
      people: existing ? "existing" : "new", locale: activeLocale(), conditions: { no_api_key, one_bot_only, no_routine } },
    seen: seenRecord, branded, admin: viewer?.canSave !== false,
    sponsors: promotions && !providersRestricted(config?.managedPolicy),
  });
  const announcement = picked && picked !== "wait" ? picked : null;
  const announcementNow = !picked || welcomeFinishedThisLaunch() || launchDialogShown() === "dmzbot" ? false
    : picked === "wait" || !viewer || organization === null || firstChat === null || dmzBotFirst || liveCall || (desktop && !desktopState) ? null : true;
  const remembering = { desktop, liveIds: new Set(remoteCards.map(card => card.id)), save: (hintsSeen: string[]) => void api("/api/config", { method: "PUT", body: JSON.stringify({ onboarding: { hintsSeen } }) })
    .then(config => dispatch({ type: "configStatus", config })).catch(() => {}) };
  const launch = launchNotice();
  // After a closed popup only an announcement card may follow in this launch (nextNotice's FOLLOWERS); nothing else does.
  // A first chat's quiet is interrupted by nothing.
  const notice = waits || firstChatQuietNow ? null
    : localDesktop || simpleDue || announcementNow !== false ? nextNotice({
    // Never in the launch whose welcome just finished, nor over DmzBot's first-launch card.
    [SIMPLE_MODE_NOTICE]: !simpleDue || afterWelcome === true ? false : afterWelcome === null || dmzBotFirst || simpleBlocked ? null : true,
    [ANNOUNCEMENT_NOTICE]: announcementNow,
    [STAR_NOTICE]: !promotions || !localDesktop || brandStatus().source === "file" || !existing ? false : true,
  }, id => id === STAR_NOTICE ? noticeSeen(record, id) : false, launch, closed) : null;

  const shownKey = notice === ANNOUNCEMENT_NOTICE ? `${notice}:${announcement?.id}` : notice;
  useEffect(() => {
    if (!shownKey || !notice) return;
    markLaunchNotice(notice);
    // The popups own this launch: DmzBot's first-launch card waits for a later one.
    if (shownKey === SIMPLE_MODE_NOTICE) markLaunchDialog("notices");
    if (shownKey === SIMPLE_MODE_NOTICE && !simpleShown) {
      setSimpleShown(true);
      if (SIMPLE_ONLY || advancedBack) reportNewLook("shown", advancedBack);
      else reportSimpleModePrompt("shown");
    } else if (notice === ANNOUNCEMENT_NOTICE && announcement && announcementShown !== announcement.id) {
      setAnnouncementShown(announcement.id);
      markLaunchAnnouncement(announcement.id);
      reportAnnouncement(announcement, "shown");
      if (announcement.kind === "sponsor") rememberSponsorDay(seenRecord, now(), remembering);
    }
  }, [shownKey]);

  const save = (id: string) => {
    const patch = dismissNotice(record, id);
    if (patch) void api("/api/config", { method: "PUT", body: JSON.stringify(patch) })
      .then(config => dispatch({ type: "configStatus", config })).catch(() => {});
  };
  const close = () => { setClosed(true); };
  if (toast) return <NoticeToast text={toast} onDone={() => setToast(null)} />;
  if (!notice) return null;

  if (notice === SIMPLE_MODE_NOTICE) {
    return SIMPLE_ONLY || advancedBack ? <NewLookNotice onClose={close} back={advancedBack} /> : <SimpleModePrompt onClose={close} />;
  }

  if (notice === ANNOUNCEMENT_NOTICE && announcement) {
    const done = (action: "primary" | "secondary" | "close") => {
      reportAnnouncement(announcement, action); close(); rememberCardSeen(seenRecord, announcement.id, remembering);
    };
    return <AnnouncementCard key={announcement.id} card={announcement} onDone={done} open={place => dispatch(announcementPlaceAction(place))} />;
  }
  if (notice === STAR_NOTICE) return <StarCard onDismiss={() => { close(); save(STAR_NOTICE); }} />;
  return null;
}
