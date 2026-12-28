import type { ClosedInCopy } from "../../shared/wire";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

const CLOSED: Record<ClosedInCopy, LocaleKey> = {
  approvalMode: "botCopy.approvalMode",
  alwaysAllow: "botCopy.alwaysAllow",
  computer: "botCopy.computer",
  cwd: "botCopy.cwd",
  liveOverride: "botCopy.liveOverride",
  folderGone: "botCopy.folderGone",
};

/** What the screen says of a copy the server made with less than its source; null when it has the same. */
export function copyNotice(name: string, closed: readonly ClosedInCopy[] | undefined): string | null {
  if (!closed?.length) return null;
  const what = t("botCopy.closed", { name, items: closed.map((one) => t(CLOSED[one])).join("; ") });
  return closed.some((one) => one !== "folderGone") ? `${what} ${t("botCopy.notYours")}` : what;
}
