import { t } from "@/lib/i18n";

/** In place of a setting the server does not send to who may not edit the bot: without it the screen would say the bot has none. */
export function OnlyEditors() {
  return <p data-only-editors className="rounded-xl bg-card px-4 py-3 text-[13px] text-ink-secondary">{t("botSettings.onlyEditors")}</p>;
}
