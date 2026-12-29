// The triggers of the conversation channels as automations (2026-12-27-99, P19): read from the channels this person is
// shown, so the page has of each what its channel's own screen has and nothing else.
import { useEffect, useSyncExternalStore } from "react";

import type { Automation, AutomationKind } from "@/lib/automations";
import { t } from "@/lib/i18n";
import { applyChange, previewChange, type TriggerOperation } from "@/lib/studio/change-api";
import type { RoutineRun } from "@/lib/routines";
import { api } from "@/state/api";
import type { AutomationPause } from "../../shared/routines";
import type { MessengerTriggerView, MessengerView } from "../../shared/messengers";

export interface ChannelTrigger { view: MessengerTriggerView; channelId: string; channelName: string }

const newestFirst = (left: RoutineRun, right: RoutineRun) => (right.startedAt ?? right.createdAt) - (left.startedAt ?? left.createdAt);

export function channelAutomations(channels: readonly MessengerView[], runs: readonly RoutineRun[]): Automation[] {
  return channels.flatMap((channel) => channel.links.flatMap((link) => ("bot" in link.to ? link.triggers.map((view): Automation => ({
    kind: "channel" satisfies AutomationKind, id: view.id, name: view.name, botId: (link.to as { bot: string }).bot, instructions: view.instructions ?? "",
    // One paused for want of authority is off until it is taken over.
    enabled: view.state === "on" || view.state === "waiting", ...(view.state === "paused" ? { pausedReason: view.why as AutomationPause } : {}),
    ...(view.responsible === null ? {} : { authorName: view.responsible }), nextRunAt: null,
    runs: runs.filter((run) => run.routineId === view.id).sort(newestFirst), channelTrigger: { view, channelId: channel.id, channelName: channel.name },
  })) : [])));
}

/** "When someone writes “leak” in Site": the words and the names of the groups only when the server sent them. */
export function triggerWhen({ view, channelName }: ChannelTrigger): string {
  if (view.kind === "down") return t("automations.channel.down", { channel: channelName });
  const names = view.groups.flatMap(({ name }) => (name === null ? [] : [name]));
  const where = names.length === view.groups.length && names.length ? names.join(", ") : t("automations.channel.unseenGroup");
  if (view.kind === "newcomer") return t("automations.channel.newcomer", { where });
  const words = view.words?.map((word) => `“${word}”`).join(` ${t("automations.channel.or")} `);
  return words ? t("automations.channel.word", { words, where }) : t("automations.channel.someWord", { where });
}

/** Why one that is on waits, as a whole sentence. */
export const triggerWaits = (why: string | undefined): string => {
  switch (why) {
    case "group": return t("automations.channel.waits.group");
    case "mode": return t("automations.channel.waits.mode");
    case "permission": return t("automations.channel.waits.permission");
    case "expiry": return t("automations.channel.waits.expiry");
    case "engine": return t("automations.channel.waits.engine");
    default: return t("automations.channel.waits.channel");
  }
};

/** A switch this person may flip: turning one off takes managing the channel, turning it on also editing its bot. */
export const mayFlip = ({ enabled, channelTrigger }: Pick<Automation, "enabled" | "channelTrigger">) => !channelTrigger || (enabled ? channelTrigger.view.can.stop : channelTrigger.view.can.change);

/** By the Studio's own preview and yes. False when the person said no; throws what the server refused. */
export async function changeTrigger(automation: Pick<Automation, "channelTrigger">, what: { op: "turn_trigger"; on: boolean } | { op: "take_trigger" } | { op: "remove_trigger" }): Promise<boolean> {
  const { id, revision } = automation.channelTrigger!.view, operation: TriggerOperation = { trigger: id, revision, ...what };
  const preview = await previewChange(operation);
  if (!preview.ok) throw new Error(preview.message);
  if (preview.data.confirm && !window.confirm([...preview.data.lines, ...preview.data.shown].join("\n"))) return false;
  const applied = await applyChange(operation, preview.data.mark);
  await loadChannelTriggers();
  if (!applied.ok) throw new Error(applied.message);
  return true;
}

export interface ChannelTriggerState { channels: MessengerView[]; failed: boolean }
let state: ChannelTriggerState = { channels: [], failed: false };
const listeners = new Set<() => void>();
const publish = (next: ChannelTriggerState) => { state = next; for (const listener of listeners) listener(); };

export async function loadChannelTriggers(): Promise<void> {
  try {
    const { channels } = await api<{ channels?: MessengerView[] }>("/api/messengers");
    publish({ channels: (channels ?? []).filter(({ links }) => Array.isArray(links)), failed: false });
  } catch (error) {
    // Only an answer that is an error: a server with no channels has no such route, and with no server at all the page
    // already says so of its routines.
    const status = (error as { status?: number }).status;
    publish({ channels: state.channels, failed: status !== undefined && status !== 404 });
  }
}

export function useChannelTriggers(): ChannelTriggerState {
  useEffect(() => {
    const load = () => void loadChannelTriggers();
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, []);
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => state, () => state);
}
