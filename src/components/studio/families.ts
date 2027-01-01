import { AppWindow, Brain, CalendarClock, Folder, GraduationCap, Link2, MessagesSquare, Monitor, Network, RadioTower, Shapes, SlidersHorizontal, UsersRound, Webhook, Wrench, Zap, type LucideIcon } from "lucide-react";
import { t } from "@/lib/i18n";
import { CAPABILITY, GROUP_MODE, PERSON_CHANNEL } from "@/lib/studio/in-words";
import { FAMILY, WITHHELD, type StudioTree, type TreeNode } from "@/lib/studio/tree";
import type { LocaleKey } from "@/locales";

const FAMILIES: Readonly<Record<string, readonly [LucideIcon, LocaleKey]>> = {
  mcp: [Wrench, "studio.family.mcp"], app: [AppWindow, "studio.family.app"], skill: [GraduationCap, "studio.family.skill"], memory: [Brain, "studio.family.memory"],
  folder: [Folder, "studio.family.folder"], computer: [Monitor, "studio.family.computer"], coordination: [Network, "studio.family.coordination"], routine: [CalendarClock, "studio.family.routine"],
  link: [Link2, "studio.look.links"], webhook: [Webhook, "studio.family.webhook"], "app-event": [Zap, "studio.family.appEvent"], "event-channel": [RadioTower, "studio.family.eventChannel"],
  [PERSON_CHANNEL]: [MessagesSquare, "studio.family.personChannel"], channel: [MessagesSquare, "studio.family.personChannel"], [CAPABILITY]: [SlidersHorizontal, "botAccess.capabilities.title"],
  [GROUP_MODE]: [UsersRound, "studio.family.groupMode"], audience: [UsersRound, "botSettings.personAccess.title"],
};

/** A family by its code; one this version does not know keeps the code for a name. */
export function familyLook(code: string): { Icon: LucideIcon; name: string } {
  const known = Object.hasOwn(FAMILIES, code) ? FAMILIES[code] : undefined;
  return known ? { Icon: known[0], name: t(known[1]) } : { Icon: Shapes, name: code };
}

/** What a place is called on the screen. */
export function nodeName(tree: StudioTree, { key, kind, name }: TreeNode): string {
  if (kind === FAMILY) return familyLook(name).name;
  if (kind === WITHHELD) return t("studio.withheld");
  return name || (key === tree.root ? t("studio.organization") : name);
}
