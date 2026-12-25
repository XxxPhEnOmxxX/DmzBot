import type { PublicLinkValidity } from "../../../shared/published-page";
import { intlLocale, t } from "@/lib/i18n";

/** A choice's value in a <select>: the days, or "none" for a link with no date. */
export const choiceValue = (days: number | null) => (days === null ? "none" : String(days));
export const choiceDays = (value: string) => (value === "none" ? null : Number(value));
export const daysLabel = (days: number | null) =>
  days === null ? t("publicLink.noDate") : days === 1 ? t("publicLink.oneDay") : t("publicLink.days", { count: days });
/** What the server would take now: the days offered up to the ceiling, and no date only without one. */
export const choicesOf = ({ days, maxDays }: PublicLinkValidity): Array<number | null> =>
  [...days.filter((each) => maxDays === null || each <= maxDays), ...(maxDays === null ? [null] : [])];
export const linkDate = (at: number) => new Date(at).toLocaleDateString(intlLocale(), { day: "numeric", month: "short", year: "numeric" });
/** The address a visitor opens: the server answers its path alone. */
export const linkAddress = (path: string) => new URL(path, window.location.origin).href;
