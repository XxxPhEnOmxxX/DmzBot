// The routines, webhooks and app events of the Studio's reading (2026-12-27-85): name and state, with the sight each
// person has of them on their own lists (ADR 0027).
import { nodeId, type StudioItem } from "../../shared/studio.ts";
import { routineVisible, webhookVisible, type RoutineRef } from "../bot-visibility.ts";
import type { StudioViewer } from "./structure.ts";

type Automation = RoutineRef & { id: string; name: string; enabled: boolean };

export interface AutomationsDeps {
  routines(): readonly Automation[];
  webhooks(): readonly Automation[];
  appTriggers(): readonly Automation[];
}

export interface Automations { items: StudioItem[]; unavailable: string[] }

export function readAutomations({ visible }: StudioViewer, deps: AutomationsDeps, present: ReadonlySet<string>): Automations {
  const out: Automations = { items: [], unavailable: [] };
  const family = (name: string, read: () => StudioItem[]) => {
    try {
      out.items.push(...read());
    } catch (error) {
      console.error(`the ${name} of the Studio's reading could not be read:`, error);
      out.unavailable.push(name);
    }
  };
  const ofBots = (name: string, list: () => readonly Automation[], shown: (one: Automation) => boolean) => family(name, () =>
    list().filter(shown).flatMap((one) => {
      const holder = nodeId("bot", String(one.botId));
      return present.has(holder)
        ? [{ id: `${holder}/${name}/${one.id}`, holder, family: name, name: one.name, state: one.enabled ? "on" : "paused", meaning: "assigned" as const, origin: { kind: "own" as const }, can: [] }] : [];
    }));
  ofBots("routine", deps.routines, (one) => routineVisible(one, visible));
  ofBots("webhook", deps.webhooks, (one) => webhookVisible(one, visible));
  ofBots("app-event", deps.appTriggers, (one) => webhookVisible(one, visible));

  return out;
}
