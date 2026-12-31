// The warning under a burger just saved or changed: each step its bot cannot run. The server leaves the reason out for
// someone who may not configure the bot.
import type { NotRun, StepNeed } from "../../../shared/skill-burger/saved";
import { activeLocale, t } from "@/lib/i18n";

const connection = (name: string) => t("skillBurger.blocked.connection", { name });
const NEEDS: Record<StepNeed, () => string> = {
  teamwork: () => connection(t("server.studio.connection.item.teamwork")),
  browser: () => t("server.studio.connection.item.browser"),
  computer: () => t("server.studio.connection.item.computer"),
  approval: () => t("skillBurger.blocked.approval", { name: t("approvalMode.full.label") }),
};

export function NotRunNote({ notRun }: { notRun?: NotRun }) {
  if (!notRun) return null;
  const list = new Intl.ListFormat(activeLocale(), { type: "conjunction" });
  return (
    <div role="status" data-burger-not-run className="flex flex-col gap-1 rounded-[8px] bg-raised px-3 py-2 text-[12px] text-warning shadow-sm">
      {notRun.steps.map(({ step, needs }, index) => (
        <p key={index}>
          {needs
            ? t("skillBurger.blocked.missing", { step, bot: notRun.bot, what: list.format(needs.map((need) => NEEDS[need]())) })
            : t("skillBurger.blocked.ask", { step, bot: notRun.bot })}
        </p>
      ))}
    </div>
  );
}
