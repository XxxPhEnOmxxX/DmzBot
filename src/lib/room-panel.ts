import { useEffect, useSyncExternalStore } from "react";

import type { AppState, Group } from "@/state/store";

/** The Data panel a room shows in its panel's place: the room conversation its data is read in, and the result asked for. */
export interface RoomData {
  threadId: string;
  botId?: string;
  cardId?: string;
  requestId: number;
  /** Opened from the Room panel, which closing goes back to. */
  fromPanel: boolean;
}

const watchers = new Set<() => void>();
let openGroupId: string | null = null;
let opener: HTMLElement | null = null;
let openData: RoomData | null = null;
let requests = 0;
let returned = false;

function publish(next: string | null, data: RoomData | null = null) {
  if (next === openGroupId && data === openData) return;
  openGroupId = next;
  openData = data;
  for (const watch of Array.from(watchers)) watch();
}

export function openRoomPanel(groupId: string, from?: HTMLElement | null): void {
  opener = from ?? null;
  publish(groupId);
}

/** `from`: what focus goes back to on close; opened from the Room panel, that panel keeps its own. */
export function openRoomData(groupId: string, request: { threadId: string; botId?: string; cardId?: string; fromPanel?: boolean }, from?: HTMLElement | null): void {
  if (!request.fromPanel) opener = from ?? null;
  publish(groupId, { ...request, fromPanel: request.fromPanel === true, requestId: ++requests });
}

/** The conversation this room's open Data panel reads in; null with no such panel. */
export function roomDataThread(groupId: string): string | null {
  return openData && openGroupId === groupId ? openData.threadId : null;
}

export function closeRoomData(): void {
  if (!openData?.fromPanel) return closeRoomPanel({ refocus: true });
  returned = true;
  publish(openGroupId);
}

/** Once, for the Room panel that shows again after its Data panel closed. */
export function takeReturnFromData(): boolean {
  const was = returned;
  returned = false;
  return was;
}

/** `refocus` hands focus back to what opened the panel, for a close the person asked for. */
export function closeRoomPanel({ refocus = false }: { refocus?: boolean } = {}): void {
  const returnTo = opener;
  opener = null;
  publish(null);
  if (refocus && returnTo?.isConnected) returnTo.focus();
}

function subscribe(watch: () => void) {
  watchers.add(watch);
  return () => {
    watchers.delete(watch);
  };
}

export function useRoomPanel(): string | null {
  return useSyncExternalStore(subscribe, () => openGroupId, () => null);
}

export function useRoomData(): RoomData | null {
  return useSyncExternalStore(subscribe, () => openData, () => null);
}

/** Whether the shell draws the open room's panel, or its Data panel, which Advanced mode has too. Another room, another view, a bot panel or a mode change closes it. */
export function useRoomPanelShown({ group, state, simple }: {
  group: Pick<Group, "id"> | undefined;
  state: Pick<AppState, "selectedId" | "activeView" | "settingsOpen">;
  simple: boolean;
}): boolean {
  const open = useRoomPanel();
  const data = useRoomData();
  useEffect(() => closeRoomPanel(), [state.selectedId, state.activeView, simple]);
  useEffect(() => {
    if (state.settingsOpen) closeRoomPanel();
  }, [state.settingsOpen]);
  return (simple || data !== null) && state.activeView === "chat" && group !== undefined && open === group.id;
}

export function simpleRoomHeader({ advanced, group }: {
  advanced: boolean;
  group: Pick<Group, "dm">;
}): boolean {
  return !advanced && !group.dm;
}
