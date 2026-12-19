import { useEffect, useState } from "react";
import { openChatLink } from "@/components/ThreadRefs";
import { useShowThreads } from "@/lib/thread-preferences";
import { takeThreadLinkFromLocation } from "@/lib/thread-refs";
import type { Action, AppState } from "@/state/store";

type ExternalLinkSource = AppState | { hydrated?: boolean; read: () => AppState };
const readState = (source: ExternalLinkSource): AppState => ("read" in source ? source.read() : source);

export function useExternalChatLinks(source: ExternalLinkSource, dispatch: (action: Action) => void): void {
  const [link, setLink] = useState<string | null>(null);
  const showThreads = useShowThreads();
  const hydrated = source.hydrated === true;
  useEffect(() => {
    const fromAddress = takeThreadLinkFromLocation();
    if (fromAddress) setLink(fromAddress);
  }, []);
  useEffect(() => {
    if (!link || !hydrated) return;
    const state = readState(source);
    setLink(null);
    if (state.appSettingsOpen) dispatch({ type: "toggleAppSettings", open: false });
    if (state.shortcutsOpen) dispatch({ type: "toggleShortcuts", open: false });
    openChatLink(dispatch, link, state, showThreads);
  }, [link, hydrated, source, showThreads, dispatch]);
}
