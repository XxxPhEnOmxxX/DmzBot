import { announcementHistory, announcementsUnread, firstListedVersion, markAnnouncementsRead, useAnnouncementRecord, type HistoryFacts, type HistoryItem, type PersonRecord,
  type RecordWriter } from "@/lib/announcement-history";
import { announcementConditions, announcementFeedUpdatedAt, announcementPlan, announcementPlatform, announcementSurface, cardsForPerson, providersRestricted,
  useAnnouncementCards, useReleaseNotes } from "@/lib/announcements";
import { appVersion, desktopAppVersion } from "@/lib/app-links";
import { brandStatus } from "@/lib/brand";
import { activeLocale } from "@/lib/i18n";
import { usedBefore } from "@/lib/notices";
import type { WelcomeViewer } from "@/lib/onboarding";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useWelcomeViewer } from "../onboarding/welcome-viewer";

export interface Announcements {
  items: HistoryItem[];
  /** The red dot: false until everything it depends on has loaded. */
  unread: boolean;
  markRead: () => void;
  person: PersonRecord;
  writer: RecordWriter;
  viewer: WelcomeViewer | null;
  /** A branded build: no release notes, nor a downloaded update's row. */
  branded: boolean;
  /** An organization runs this desktop: null while main answers; false in a browser. */
  organization: boolean | null;
}

/** Every announcement this person could have had here, and whether one is new to them. */
export function useAnnouncements(now: () => number = Date.now): Announcements {
  const { config, existing, no_api_key, one_bot_only, no_routine } = useStoreSelector((s) => ({
    config: s.config,
    existing: usedBefore(s.bots),
    ...announcementConditions(s),
  }), sameFields);
  const dispatch = useStoreDispatch();
  useAnnouncementRecord();
  const viewer = useWelcomeViewer();
  const organization = false;
  const branded = brandStatus().source === "file";
  const canSave = viewer?.canSave !== false;
  const cloudHome = Boolean(config?.cloudHome || viewer?.cloudHome);
  const facts: HistoryFacts = {
    branded, organization, remote: false, canSave,
  };
  const surface = announcementSurface(false, cloudHome);
  const cards = cardsForPerson(useAnnouncementCards(!branded), {
    facts: { nowMs: now(), version: appVersion(), platform: announcementPlatform(globalThis.navigator?.userAgent), surface,
      plan: announcementPlan(surface), people: existing ? "existing" : "new", locale: activeLocale(),
      conditions: { no_api_key, one_bot_only, no_routine } },
    branded, admin: canSave, sponsors: !providersRestricted(config?.managedPolicy),
  });
  const releases = useReleaseNotes(!branded);
  const items = announcementHistory({ facts, cards, feedUpdatedAt: announcementFeedUpdatedAt(), now: now(), releases });
  const record = config?.onboarding;
  const person: PersonRecord = { record, desktopSeen: [], firstVersion: firstListedVersion(desktopAppVersion()) };
  const ready = viewer !== null && config !== null;
  const writer: RecordWriter = { saved: config => dispatch({ type: "configStatus", config }) };
  return {
    items, unread: ready && announcementsUnread(items, person), person, writer, viewer, branded, organization,
    markRead: () => markAnnouncementsRead(now(), record, writer),
  };
}
