// Entry channels as a person reads them, for the list and the panel to say the same.
import { entryLabelKey } from "../../shared/event-channel";
import type { ChannelEffect, ChannelIgnoredWhy, ChannelLack, ChannelText, ChannelTrailLine, ChannelView } from "../../shared/event-channel-view";
import { lastWhen, type AutomationStatus } from "@/lib/automations";
import { rulesText } from "@/lib/flow-words";
import { activeLocale, t } from "@/lib/i18n";
import { localizedRelativeTime } from "@/lib/relative-time";
import { en, type LocaleKey } from "@/locales";

export interface ChannelStatus { state: Extract<AutomationStatus["state"], "working" | "paused" | "needs-you">; word: string; reason: string | null }
export interface ChannelNote { id: "held" | "refused" | "missed" | "sample"; text: string }

const known = (key: string): key is LocaleKey => Object.hasOwn(en, key);
const counted = (name: "held" | "refused" | "missed" | "sample", count: number, values: Record<string, string> = {}) =>
  t(count === 1 ? `eventChannels.${name}.one` : `eventChannels.${name}.other`, { count, ...values });

export function channelStatus({ state, collecting, pausedReason, requests }: ChannelView): ChannelStatus {
  const needsYou = (reason: string): ChannelStatus => ({ state: "needs-you", word: t("automations.status.needsYou"), reason });
  if (requests.length) return needsYou(t("eventChannels.reason.request"));
  if (state === "paused") return pausedReason ? needsYou(t(`eventChannels.reason.${pausedReason}`)) : { state: "paused", word: t("eventChannels.state.paused"), reason: null };
  if (state === "draft" && !collecting) return { state: "paused", word: t("eventChannels.state.draft"), reason: null };
  return { state: "working", word: state === "on" ? t("eventChannels.state.on") : t(state === "draft" ? "eventChannels.state.collecting" : "eventChannels.state.watching"), reason: null };
}

export function channelWho({ slots }: ChannelView, botName: (id: string) => string): string {
  const who = [...new Set(slots.flatMap(({ bots, unit, name }) => (unit ? [name ?? unit] : (bots ?? []).map(botName))))];
  return who.length ? t("eventChannels.wakes", { who: new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format(who) }) : t("eventChannels.wakesNobody");
}

export const effectText = (effect: ChannelEffect): string => t(`eventChannels.effect.${effect}`);
/** `effect` tells apart the codes a failed read shares with an event, such as `no-items`. */
export function whyText(why: string | null, effect?: ChannelEffect): string | null {
  const key = `eventChannels.${effect === "poll-failed" ? "pollWhy" : "why"}.${why}`;
  return known(key) ? t(key) : null;
}

/** A line of the log. One from inside says who made it, unless this page does not know that origin yet. */
export function trailText({ effect, why, signal }: Pick<ChannelTrailLine, "effect" | "why" | "signal">): string {
  const came = [effectText(effect), whyText(why, effect)].filter(Boolean).join(": "), origin = signal ? entryLabelKey("signals", signal) : "";
  return known(origin) ? t("eventChannels.log.from", { origin: t(origin), effect: came }) : came;
}

export const ignoredText = (why: ChannelIgnoredWhy): string => t(why === "unexpected" ? "eventChannels.ignored.unexpected" : `eventChannels.why.${why}`);

/** null when there is nothing to add: the log is not theirs to see, never set up to receive, or its sample already says what arrived. */
export function lastEventLine({ last, log, state, collecting, sample, canRead }: ChannelView, now = Date.now()): string | null {
  if (last) {
    const why = last.effect === "poll-failed" ? whyText(last.why, last.effect) : null;
    return t("eventChannels.last", { when: lastWhen(last.at, now), effect: [effectText(last.effect), why].filter(Boolean).join(": ") });
  }
  if (!canRead || sample || (state === "draft" && !collecting)) return null;
  return t(log ? "eventChannels.noEvents" : "eventChannels.noLog");
}

/** What the panel says besides the status, one line for each thing worth knowing. */
export function channelNotes({ day, refused, missed, sample }: ChannelView, now = Date.now()): ChannelNote[] {
  const notes: ChannelNote[] = [];
  if (day?.held) notes.push({ id: "held", text: counted("held", day.held, { why: whyText(day.heldWhy) ?? effectText("held") }) });
  if (refused?.count) notes.push({ id: "refused", text: counted("refused", refused.count, { when: lastWhen(refused.lastAt, now) }) });
  if (missed?.subjects) notes.push({ id: "missed", text: counted("missed", missed.subjects) });
  if (sample) notes.push({ id: "sample", text: counted("sample", sample.events, { when: localizedRelativeTime(sample.since, activeLocale(), now) }) });
  return notes;
}

/** What is missing. The step is named as the screen names it; the slot's own name is of the file, and only stands in for it. */
export function lackText({ code, slot = "", step, bot, need = "" }: ChannelLack, botName: (id: string) => string): string {
  const key = `eventChannels.lack.${code}`, name = step?.name ?? (step && known(step.label) ? t(step.label) : slot);
  return t(known(key) ? key : "eventChannels.lack.other", { slot: step?.value === undefined || name === slot ? name : `${name}: ${step.value}`, need, bot: bot ? botName(bot) : "" });
}

/** A phrase the server chose by key. One this screen does not know yet is left out rather than shown as a key. */
export function serverText({ key, values, labels, rules }: ChannelText): string | null {
  if (!known(key)) return null;
  const words = Object.entries(labels ?? {}).map(([name, label]) => [name, known(label) ? t(label) : ""]);
  const ways = Object.entries(rules ?? {}).map(([name, all]) => [name, rulesText(all.map((rule) => ({ ...rule, is: known(rule.is) ? t(rule.is) : "" })))]);
  return t(key, { ...values, ...Object.fromEntries([...words, ...ways]) });
}
