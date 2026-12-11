import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EMPTY_ONBOARDING, type OnboardingStatus } from "@/lib/onboarding";
import { withTourReset } from "@/lib/guided-tour";
import { DESKTOP_NOTICES } from "../../electron/desktop-prefs.mjs";
import { TEAM_PERSONAL_HINTS } from "../../shared/cloud-hints";
import { ANNOUNCEMENT_NOTICE, CLOUD_OFFER_NOTICE, dismissNotice, EARLIER_WHATS_NEW_NOTICE, FOLLOWERS, GROK_MOVE_NOTICE, launchNotice, markLaunchNotice, MODELGO_CARD_CAMPAIGN,
  MODELGO_CARD_NOTICE, MODELGO_OFFER_NOTICE, MUST_ACT, nextNotice, noticeSeen, NOTICES, OLDER_WHATS_NEW_NOTICE, PREVIOUS_WHATS_NEW_NOTICE, PRODUCT_HUNT_NOTICE, SIMPLE_MODE_NOTICE,
  STAR_NOTICE, TEAM_NEWS_NOTICE, TEAMS_NOTICE, TOGETHER_NOTICE, TWO_PLACES_NOTICE, usedBefore, WHATS_NEW_NOTICE, type NoticeFacts, type NoticeId } from "./notices";

let storage: Map<string, string>, session: Map<string, string>;
beforeEach(() => {
  storage = new Map(); session = new Map();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
  vi.stubGlobal("sessionStorage", { getItem: (key: string) => session.get(key) ?? null, setItem: (key: string, value: string) => session.set(key, value) });
});
afterEach(() => vi.unstubAllGlobals());

const record = (hintsSeen: string[] = []): OnboardingStatus => ({ ...EMPTY_ONBOARDING, completedAt: "2026-09-01", version: 1, hintsSeen });
const facts = (over: Partial<NoticeFacts> = {}): NoticeFacts => ({ [GROK_MOVE_NOTICE]: false, [WHATS_NEW_NOTICE]: false, [TEAM_NEWS_NOTICE]: false, [SIMPLE_MODE_NOTICE]: false,
  [TWO_PLACES_NOTICE]: false, [PRODUCT_HUNT_NOTICE]: false, [TOGETHER_NOTICE]: false, [MODELGO_CARD_NOTICE]: false, [ANNOUNCEMENT_NOTICE]: false, [STAR_NOTICE]: false, ...over });
const none = () => false;

it("is one queue, in this order, and a notice whose answer is unknown holds everything lower", () => {
  expect(NOTICES).toEqual([GROK_MOVE_NOTICE, WHATS_NEW_NOTICE, TEAM_NEWS_NOTICE, SIMPLE_MODE_NOTICE, TWO_PLACES_NOTICE, PRODUCT_HUNT_NOTICE, TOGETHER_NOTICE, MODELGO_CARD_NOTICE, ANNOUNCEMENT_NOTICE, STAR_NOTICE]);
  const all = Object.fromEntries(NOTICES.map((id) => [id, true])) as NoticeFacts;
  for (const [index, id] of NOTICES.entries()) {
    const before = new Set<NoticeId>(NOTICES.slice(0, index));
    expect(nextNotice(all, (seen) => before.has(seen)), id).toBe(id);
    expect(nextNotice({ ...all, [id]: null }, (seen) => before.has(seen)), `${id} undecided`).toBeNull();
  }
  expect(nextNotice(all, () => true)).toBeNull();
  expect(nextNotice(facts(), none)).toBeNull();
  expect(GROK_MOVE_NOTICE).toBe("grok-move-2026-11");
  expect(WHATS_NEW_NOTICE).toBe("whats-new-2026-12");
  expect(TEAM_NEWS_NOTICE).toBe("team-news-2026-12");
});

it("the Grok Bot move is one the desktop keeps for its every page, as What's new is; a retired card's id stays for Clouds on an older version", () => {
  expect(DESKTOP_NOTICES).toEqual([EARLIER_WHATS_NEW_NOTICE, "boat-credit-2026-11", GROK_MOVE_NOTICE, MODELGO_OFFER_NOTICE, TEAMS_NOTICE, OLDER_WHATS_NEW_NOTICE, PREVIOUS_WHATS_NEW_NOTICE, MODELGO_CARD_NOTICE,
    CLOUD_OFFER_NOTICE, WHATS_NEW_NOTICE]);
});

it("one notice a launch: only an announcement card follows it", () => {
  const both = facts({ [WHATS_NEW_NOTICE]: true, [PRODUCT_HUNT_NOTICE]: true });
  expect(nextNotice(both, none)).toBe(WHATS_NEW_NOTICE);
  expect(nextNotice(both, (id) => id === WHATS_NEW_NOTICE, WHATS_NEW_NOTICE), "What's new closed: nothing else this launch").toBeNull();
  expect(nextNotice(both, none, WHATS_NEW_NOTICE), "a reload while it is up shows it again").toBe(WHATS_NEW_NOTICE);
  expect(nextNotice(both, (id) => id === WHATS_NEW_NOTICE), "the next launch").toBe(PRODUCT_HUNT_NOTICE);
  expect([...FOLLOWERS]).toEqual([ANNOUNCEMENT_NOTICE]);
  expect([...MUST_ACT]).toEqual([GROK_MOVE_NOTICE]);
  const card = facts({ [WHATS_NEW_NOTICE]: true, [ANNOUNCEMENT_NOTICE]: true, [STAR_NOTICE]: true });
  expect(nextNotice(card, (id) => id === WHATS_NEW_NOTICE, WHATS_NEW_NOTICE, true), "follows a closed What's new").toBe(ANNOUNCEMENT_NOTICE);
  expect(nextNotice({ ...card, [GROK_MOVE_NOTICE]: true }, (id) => id === WHATS_NEW_NOTICE, WHATS_NEW_NOTICE, true), "held for the launch of a notice to act on").toBeNull();
});

it("a launch keeps the notice it showed first for the window's session; storage that throws keeps it for the page", () => {
  expect(launchNotice()).toBeNull();
  markLaunchNotice(WHATS_NEW_NOTICE); markLaunchNotice(PRODUCT_HUNT_NOTICE);
  expect(launchNotice()).toBe(WHATS_NEW_NOTICE);
  expect(session.get("omb.launch.notice")).toBe(WHATS_NEW_NOTICE);
  session.set("omb.launch.notice", "something-else");
  expect(launchNotice(), "only a notice of the list").toBeNull();
  vi.stubGlobal("sessionStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
  markLaunchNotice(STAR_NOTICE);
  expect(launchNotice()).toBe(STAR_NOTICE);
});

it("a dismissal holds on this device at once and in the workspace record for good", () => {
  const seen = record(["tour.done"]);
  expect(dismissNotice(seen, STAR_NOTICE)).toEqual({ onboarding: { hintsSeen: ["tour.done", STAR_NOTICE] } });
  expect(storage.get(STAR_NOTICE)).toBe("1");
  expect(noticeSeen(record(), STAR_NOTICE)).toBe(true);
  storage.clear();
  expect(noticeSeen(record(), STAR_NOTICE)).toBe(false);
  expect(noticeSeen(record([STAR_NOTICE]), STAR_NOTICE)).toBe(true);
  expect(dismissNotice(record([STAR_NOTICE]), STAR_NOTICE)).toBeNull();
  expect(withTourReset(record([STAR_NOTICE, "tour.done"]))).toEqual([STAR_NOTICE]);
});

it("browser storage that throws still leaves the workspace record in charge", () => {
  vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
  expect(noticeSeen(record(), STAR_NOTICE)).toBe(false);
  expect(noticeSeen(record([STAR_NOTICE]), STAR_NOTICE)).toBe(true);
  expect(dismissNotice(record(), STAR_NOTICE)).toEqual({ onboarding: { hintsSeen: [STAR_NOTICE] } });
});

it("someone has used the app before when a conversation from before this launch has had a reply", () => {
  const launch = 1_000_000;
  const task = (createdAt: number, turns?: number) => ({ createdAt, ...(turns === undefined ? {} : { usage: { turns } }) });
  expect(usedBefore([], launch)).toBe(false);
  expect(usedBefore([{ tasks: [task(launch - 1, 1)] }], launch)).toBe(true);
  expect(usedBefore([{ tasks: [task(launch, 3)] }], launch)).toBe(false);
  expect(usedBefore([{ tasks: [task(launch - 1, 0), task(launch - 1)] }, {}], launch)).toBe(false);
  expect(usedBefore([{}, { tasks: [task(launch + 5, 2), task(launch - 9, 2)] }], launch)).toBe(true);
});

it("the sponsor's card once more has an id of its own and never follows another notice's launch", () => {
  expect(MODELGO_CARD_NOTICE).toBe("modelgo-offer-2026-12");
  expect(MODELGO_CARD_NOTICE, "everyone sees it once more, whoever closed the first one").not.toBe(MODELGO_OFFER_NOTICE);
  expect(MODELGO_CARD_CAMPAIGN).toBe("2026-12");
  expect(FOLLOWERS.includes(MODELGO_CARD_NOTICE)).toBe(false);
  expect(MUST_ACT.includes(MODELGO_CARD_NOTICE)).toBe(false);
  expect(NOTICES as readonly string[]).not.toContain(MODELGO_OFFER_NOTICE);
});

it("its record is each person's on a Team Cloud, and the desktop keeps it for its every page", () => {
  expect(TEAM_PERSONAL_HINTS.has(MODELGO_CARD_NOTICE)).toBe(true);
  expect(TEAM_PERSONAL_HINTS.has(MODELGO_OFFER_NOTICE), "the first card was never a Team Cloud's own").toBe(false);
  expect(DESKTOP_NOTICES).toContain(MODELGO_CARD_NOTICE);
});
