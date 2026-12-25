import type { Bot } from "@/state/store";

export function filterableDepartments(bots: readonly Pick<Bot, "hidden" | "section">[], order: readonly string[]): { names: string[]; hasGeneral: boolean } {
  const visible = bots.filter((bot) => !bot.hidden);
  const used = new Set(visible.map((bot) => bot.section).filter((name): name is string => Boolean(name)));
  return { names: order.filter((name) => used.has(name)), hasGeneral: visible.some((bot) => !bot.section) };
}
