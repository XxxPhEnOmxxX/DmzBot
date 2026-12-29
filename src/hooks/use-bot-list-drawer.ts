import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";

export interface DrawerPlace {
  selectedId: string;
  botThread: string | undefined;
  groupThread: string | undefined;
  view: string;
  pluginsOpen: boolean;
  settingsOpen: boolean;
  /** The bots have come from the server. The app picks its first chat and page as they do. */
  ready: boolean;
}

interface DrawerState {
  open: boolean;
  /** What is on screen was reached from the list, so going back shows the list again. */
  fromList: boolean;
  /** The list came back with the back button: over a chat, nothing is left to close under it, and
   * back goes on to the Studio or leaves the app. */
  first: boolean;
}

const CLOSED: DrawerState = { open: false, fromList: false, first: false };

/** Close the on-screen keyboard without taking focus off the menu button a keyboard user just activated. */
function blurEditableField() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return;
  if (active.isContentEditable || active.matches("input, textarea, select")) active.blur();
}

/**
 * The bot list that covers a narrow window. It closes when the person goes somewhere: another chat or page, or a
 * conversation they picked while it was open. A conversation that changes under it by itself (the one the app settles on
 * as it starts, a switch made on another device) leaves it open.
 */
export function useBotListDrawer(place: DrawerPlace) {
  const [state, setState] = useState<DrawerState>(CLOSED);
  const acted = useRef(false);
  const show = useCallback(() => {
    acted.current = false;
    blurEditableField();
    setState((s) => ({ ...s, open: true, first: false }));
  }, []);
  const hide = useCallback(() => setState((s) => ({ ...s, open: false, first: false })), []);
  const noteAction = useCallback((_event: SyntheticEvent) => {
    acted.current = true;
  }, []);
  // A bot's row closes the list as it changes the chat, in one go: open until then still counts as coming from it.
  const wasOpen = useRef(false);
  const leave = useCallback(() => {
    const was = wasOpen.current;
    setState((s) => (s.open || was ? { open: false, fromList: true, first: false } : s));
  }, []);
  // The chat and the page that come with the bots are the app's choice: the list opened while it loaded stays.
  const wasReady = useRef(place.ready);
  useEffect(() => {
    if (place.ready && !wasReady.current) return;
    leave();
  }, [place.selectedId, place.view, place.ready, leave]);
  // Back leaves the app from the Studio, whatever brought the person to it.
  useEffect(() => {
    if (place.ready && !wasReady.current) return;
    if (place.view === "studio") setState(CLOSED);
  }, [place.view, place.ready]);
  // Opening the apps page or a bot's settings goes somewhere; closing one (as back does from it) does not.
  useEffect(() => {
    if (place.pluginsOpen) leave();
  }, [place.pluginsOpen, leave]);
  useEffect(() => {
    if (place.settingsOpen) leave();
  }, [place.settingsOpen, leave]);
  useEffect(() => {
    if (place.ready && !wasReady.current) return;
    if (acted.current) leave();
  }, [place.botThread, place.groupThread, place.ready, leave]);
  useEffect(() => { wasOpen.current = state.open; wasReady.current = place.ready; });
  /** One step back: the open list closes, and a screen reached from the list brings the list back. */
  const back = useCallback(() => {
    acted.current = false;
    setState((s) => {
      if (s.open) return { ...s, open: false, first: false };
      if (!s.fromList) return s;
      blurEditableField();
      return { open: true, fromList: false, first: true };
    });
  }, []);
  const backSteps = (state.open && (!state.first || place.view === "studio") ? 1 : 0) + (state.fromList ? 1 : 0);
  return { open: state.open, show, hide, noteAction, back, backSteps };
}
