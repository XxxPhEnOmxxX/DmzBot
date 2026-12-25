// A publish with nobody watching (2026-12-21-03, F6b): whether the automation's mandate names the page, asked before
// anything changes, and then the public link it covers. The bot never gets the link's address.
import type { PageAnswer, TurnRef } from "../../shared/mandate.ts";
import type { MandateHost } from "../host/mandate.ts";
import { canonicalRoots, PageBundleError, pageSource } from "./bundle.ts";
import type { PublicLinkRefusal, PublicLinks } from "./public-links.ts";

export type PageMandate = Pick<MandateHost, "askPage" | "pageRefused" | "pagePublished" | "pageWaits" | "waitForPage" | "onPageSettled">;

export interface Watchless {
  /** Set when a public link was asked for and may not be had: nothing is to be published. */
  refused?: string;
  /** After the page is saved: publishes, renews or asks for its link; a line for the bot, empty when there is none. */
  after(pageId: string): string;
}

const NOTHING: Watchless = { after: () => "" };
const refusal = (why: string) => `No public link: ${why} Nothing was published. To publish for the person only, call again without visibility.`;
const OTHER_PAGE = "That page_id is another page's: this automation's mandate covers the page of this file or folder. Nothing was published. Call again without page_id.";
const NOT_NAMED = "nobody is in this turn to confirm one, and this automation's mandate does not cover this page.";
const HELD: Record<Exclude<PublicLinkRefusal, "nothing-pending" | "not-found" | "limit">, string> = {
  off: "public links are switched off on this server.",
  "not-allowed": "the person doesn't have the permission to publish pages.",
  days: "the number of days the mandate gives is not allowed on this server.",
};

/** What the automation may do about this publish's public link. */
export async function watchlessPublish(deps: { mandate: PageMandate; links: PublicLinks; page(pageId: string): { botId: string; source: string } | null }, ask: {
  turn: TurnRef; person: string; path: string; roots: readonly string[]; title: string; asksPublic: boolean; days?: number; pageId?: string;
}): Promise<Watchless | null> {
  const { mandate, links } = deps, { turn, person, asksPublic } = ask;
  let source: string;
  try {
    source = await pageSource(ask.path, ask.roots);
  } catch (error) {
    // The publisher says what is wrong with the path.
    if (error instanceof PageBundleError) return NOTHING;
    throw error;
  }
  const answer: PageAnswer = mandate.askPage(turn, { person, source, roots: await canonicalRoots(ask.roots) });
  // The mandate does not speak for this turn: whoever called treats it as nobody being able to say yes.
  if (answer.kind === "not-unattended") return null;
  if (answer.kind === "allow") {
    // Security: the mandate covers the page of this bot and source. Publishing it over another page would take that
    // page's link with it.
    const target = ask.pageId === undefined ? null : deps.page(ask.pageId);
    if (target && (target.botId !== turn.botId || target.source !== source)) {
      mandate.pageRefused(turn, "outside-mandate");
      return { refused: OTHER_PAGE, after: () => "" };
    }
    const days = answer.days === null ? ask.days ?? null : Math.min(ask.days ?? answer.days, answer.days);
    const held = links.mandateRefusal(person, days);
    if (held) {
      if (!asksPublic) return NOTHING;
      mandate.pageRefused(turn, "outside-mandate");
      return { refused: refusal(HELD[held as keyof typeof HELD]), after: () => "" };
    }
    return {
      after: (pageId) => {
        const before = links.status(pageId);
        const made = links.byMandate(pageId, { person, days, create: asksPublic, source });
        if (made.ok) {
          mandate.pagePublished(turn);
          return before?.path ? "Its public link now shows this version." : "Its public link is up, as the automation's mandate allows. Only the person can copy its address.";
        }
        return asksPublic ? "The public link was not made or renewed: it was taken down, ran out, or lasts longer than the mandate allows. Only the person can bring it back." : "";
      },
    };
  }
  if (!asksPublic) return NOTHING;
  if (!answer.wait || !links.enabled()) {
    mandate.pageRefused(turn, answer.reason);
    return { refused: refusal(NOT_NAMED), after: () => "" };
  }
  return {
    after: (pageId) => {
      // Already waiting: the person decides on the copy they were first asked about.
      // A request the person has not answered yet stays theirs.
      if (!mandate.pageWaits(pageId) && links.status(pageId)?.pending) return "A public link for this page is already waiting for the person, so nothing new was asked.";
      if (!mandate.pageWaits(pageId)) {
        const asked = links.request(pageId, person, ask.days === undefined ? {} : { days: ask.days });
        if (!asked.ok) return "No public link was asked for.";
        mandate.waitForPage(turn, { pageId, requestId: asked.requestId }, ask.title, answer.reason);
      }
      return "A public link is waiting for the person in Automations, on the files as they were first asked. Nothing is public until they say yes.";
    },
  };
}

/** The person's yes or no to a waiting page publishes the frozen copy, or drops it. */
export function settlePages(mandate: PageMandate, links: PublicLinks): void {
  mandate.onPageSettled(({ pageId, requestId }, person, allowed) => {
    if (allowed) links.approve(pageId, person, requestId);
    else links.discard(pageId, requestId);
  });
}
