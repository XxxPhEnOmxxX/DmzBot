import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EMPTY_ONBOARDING, type OnboardingStatus } from "@/lib/onboarding";
import { withTourReset } from "@/lib/guided-tour";
import { TEAM_PERSONAL_HINTS } from "../../shared/cloud-hints";
import { ANNOUNCEMENT_NOTICE, dismissNotice, FOLLOWERS, launchNotice, markLaunchNotice, MUST_ACT, nextNotice, noticeSeen,
  NOTICES, SIMPLE_MODE_NOTICE, STAR_NOTICE, usedBefore, type NoticeFacts, type NoticeId } from "./notices";

let storage: Map<string, string>, session: Map<string, string>;
beforeEach(() => {
  storage = new Map(); session = new Map();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
  vi.stubGlobal("sessionStorage", { getItem: (key: string) => session.get(key) ?? null, setItem: (key: string, value: string) => session.set(key, value) });
});
afterEach(() => vi.unstubAllGlobals());

const record = (hintsSeen: string[] = []): OnboardingStatus => ({ ...EMPTY_ONBOARDING, completedAt: "2026-09-01", version: 1, hintsSeen });
const facts = (over: Partial<NoticeFacts> = {}): NoticeFacts => ({ [SIMPLE_MODE_NOTICE]: false,
  [ANNOUNCEMENT_NOTICE]: false, [STAR_NOTICE]: false, ...over });
const none = () => false;

it("is one queue, in this order, and a notice whose answer is unknown holds everything lower", () => {
  expect(NOTICES).toEqual([SIMPLE_MODE_NOTICE, ANNOUNCEMENT_NOTICE, STAR_NOTICE]);
  const all = Object.fromEntries(NOTICES.map((id) => [id, true])) as NoticeFacts;
  for (const [index, id] of NOTICES.entries()) {
    const before = new Set<NoticeId>(NOTICES.slice(0, index));
    expect(nextNotice(all, (seen) => before.has(seen)), id).toBe(id);
    expect(nextNotice({ ...all, [id]: null }, (seen) => before.has(seen)), `${id} undecided`).toBeNull();
  }
  expect(nextNotice(all, () => true)).toBeNull();
  expect(nextNotice(facts(), none)).toBeNull();
});

it("one notice a launch: only an announcement card follows it", () => {
  const both = facts({ [SIMPLE_MODE_NOTICE]: true, [STAR_NOTICE]: true });
  expect(nextNotice(both, none)).toBe(SIMPLE_MODE_NOTICE);
  expect(nextNotice(both, (id) => id === SIMPLE_MODE_NOTICE, SIMPLE_MODE_NOTICE), "closed: nothing else this launch").toBeNull();
  expect(nextNotice(both, none, SIMPLE_MODE_NOTICE), "a reload while it is up shows it again").toBe(SIMPLE_MODE_NOTICE);
  expect(nextNotice(both, (id) => id === SIMPLE_MODE_NOTICE), "the next launch").toBe(STAR_NOTICE);
  expect([...FOLLOWERS]).toEqual([ANNOUNCEMENT_NOTICE]);
  expect([...MUST_ACT]).toEqual([]);
  const card = facts({ [SIMPLE_MODE_NOTICE]: true, [ANNOUNCEMENT_NOTICE]: true, [STAR_NOTICE]: true });
  expect(nextNotice(card, (id) => id === SIMPLE_MODE_NOTICE, SIMPLE_MODE_NOTICE, true), "follows a closed popup").toBe(ANNOUNCEMENT_NOTICE);
});

it("a launch keeps the notice it showed first for the window's session; storage that throws keeps it for the page", () => {
  expect(launchNotice()).toBeNull();
  markLaunchNotice(SIMPLE_MODE_NOTICE); markLaunchNotice(STAR_NOTICE);
  expect(launchNotice()).toBe(SIMPLE_MODE_NOTICE);
  expect(session.get("dmz.launch.notice")).toBe(SIMPLE_MODE_NOTICE);
  session.set("dmz.launch.notice", "something-else");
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

it("the Grok Bot move, the sponsor's cards, the Product Hunt card and What's new are gone from the queue", () => {
  for (const id of ["grok-move-2026-11", "modelgo-offer-2026-11", "modelgo-offer-2026-12", "product-hunt-launch-2026-10", "whats-new-2026-12"]) {
    expect(NOTICES as readonly string[], id).not.toContain(id);
  }
  expect(MUST_ACT as readonly string[]).not.toContain("grok-move-2026-11");
  expect(TEAM_PERSONAL_HINTS.has("modelgo-offer-2026-12")).toBe(true);
  expect(TEAM_PERSONAL_HINTS.has("modelgo-offer-2026-11"), "the first card was never a Team Cloud's own").toBe(false);
});
