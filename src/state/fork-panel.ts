import { api } from "./api";
import { threadPagesNewestFirst, type ThreadPagesLoaded } from "./message-history";
import { optimisticMessageId, optimisticUserMessage } from "./optimistic-send";
import type { Action, AppState, BotAnnouncement, Group, Message } from "./store";

export interface ForkPanelState {
  kind: "bot" | "group";
  ownerId: string;
  threadId: string;
  messages: Message[];
  activeLeafId: string | null;
  loading: boolean;
  loadId: string;
  loadFailed: boolean;
  /** Shown, while older pages of its history are still on their way. */
  olderPending?: boolean;
  /** Live patches to rows not shown yet, by row id: each goes in with the page that brings its row. */
  heldPatches?: Record<string, Message>;
  focusComposer?: boolean;
  /** What was shown when frames were lost, while the thread is read again: a row or leaf still the same is stale. */
  resync?: { messages: Message[]; activeLeafId: string | null };
}

export type ForkPanelAction =
  | { type: "forkMessage"; kind: "bot" | "group"; ownerId: string; threadId: string; messageId?: string; branchLeafId?: string; onSuccess?: () => void; onError?: (message: string) => void }
  | { type: "openForkPanel"; kind: "bot" | "group"; ownerId: string; threadId: string; loadId?: string; focusComposer?: boolean }
  | { type: "forkPanelLoaded"; threadId: string; loadId: string; messages: Message[]; activeLeafId: string | null; olderPending?: boolean }
  | { type: "forkPanelLoadFailed"; threadId: string; loadId: string }
  | { type: "forkPanelMessage"; threadId: string; message: Message; patch?: true }
  | { type: "forkPanelActive"; threadId: string; activeLeafId: string }
  | { type: "forkPanelResync" }
  | { type: "closeForkPanel" };

/** The server's history over what was shown before frames were lost; rows that changed or arrived since then win. */
function resyncedPanel(panel: ForkPanelState, incoming: Message[], serverLeafId: string | null): ForkPanelState {
  const { messages: before, activeLeafId: leafBefore } = panel.resync!;
  const stale = new Set(before);
  const live = new Map(panel.messages.filter((message) => !stale.has(message)).map((message) => [message.id, message]));
  const loaded = new Set(incoming.map((message) => message.id));
  const sent = new Set(incoming.map((message) => message.sendId && optimisticMessageId(message.sendId)));
  // A load that failed part way holds only the newest rows: the shown rows before them stay.
  const start = incoming[0] ? panel.messages.findIndex((message) => message.id === incoming[0]!.id) : -1;
  const earlier = start > 0 ? panel.messages.slice(0, start).filter((message) => !loaded.has(message.id)) : [];
  const kept = new Set(earlier.map((message) => message.id));
  const later = panel.messages.filter((message) => !loaded.has(message.id) && !kept.has(message.id) && !sent.has(message.id)
    && (live.has(message.id) || (message.sendId !== undefined && message.id === optimisticMessageId(message.sendId))));
  const messages = [...earlier, ...incoming.map((message) => live.get(message.id) ?? panel.heldPatches?.[message.id] ?? message), ...later];
  let activeLeafId = panel.activeLeafId;
  if (activeLeafId === leafBefore && !later.some((message) => message.id === activeLeafId)) {
    activeLeafId = serverLeafId;
    for (const message of later) if (message.parentId === activeLeafId) activeLeafId = message.id;
  }
  return { ...panel, messages, activeLeafId, loading: false, loadFailed: false, olderPending: false,
    heldPatches: undefined, resync: undefined };
}

export function reduceForkPanel(state: AppState, action: ForkPanelAction): AppState {
  switch (action.type) {
    case "forkMessage": return state;
    case "openForkPanel":
      return { ...state, settingsOpen: false, computerOpen: false, inspectorOpen: false, activityOpen: false,
        forkPanel: { kind: action.kind, ownerId: action.ownerId, threadId: action.threadId, messages: [], activeLeafId: null,
          loading: true, loadId: action.loadId ?? "", loadFailed: false, focusComposer: action.focusComposer } };
    case "forkPanelLoaded": {
      const panel = state.forkPanel;
      if (panel?.threadId !== action.threadId || panel.loadId !== action.loadId) return state;
      // A thread read again replaces what is shown in one step, so the reader's place holds.
      if (panel.resync) {
        return action.olderPending ? state : { ...state, forkPanel: resyncedPanel(panel, action.messages, action.activeLeafId) };
      }
      const live = new Map(panel.messages.map((message) => [message.id, message]));
      const loaded = new Set(action.messages.map((message) => message.id));
      const held = panel.heldPatches ?? {};
      const messages = [...action.messages.map((message) => live.get(message.id) ?? held[message.id] ?? message),
        ...panel.messages.filter((message) => !loaded.has(message.id))];
      // Once no older page is coming, a patch whose row never came in is let go.
      const heldPatches = action.olderPending
        ? Object.fromEntries(Object.entries(held).filter(([id]) => !loaded.has(id))) : undefined;
      return { ...state, forkPanel: { ...panel, messages, activeLeafId: panel.activeLeafId ?? action.activeLeafId,
        loading: false, loadFailed: false, olderPending: action.olderPending, heldPatches } };
    }
    case "forkPanelLoadFailed":
    {
      const panel = state.forkPanel;
      if (panel?.threadId !== action.threadId || panel.loadId !== action.loadId) return state;
      // A failed second read keeps what is already shown.
      return { ...state, forkPanel: { ...panel, loading: false, loadFailed: !panel.resync || panel.loading,
        heldPatches: undefined, resync: undefined } };
    }
    case "forkPanelMessage": {
      const panel = state.forkPanel;
      if (panel?.threadId !== action.threadId) return state;
      const optimisticId = action.message.sendId ? optimisticMessageId(action.message.sendId) : null;
      const replacedOptimistic = optimisticId && panel.messages.some((message) => message.id === optimisticId);
      const existing = panel.messages.some((message) => message.id === action.message.id);
      if (action.patch && !existing && !replacedOptimistic) {
        // A patch to a row not shown yet waits outside the shown rows, for the page that brings the row in.
        if (!panel.loading && !panel.olderPending && !panel.resync) return state;
        return { ...state, forkPanel: { ...panel, heldPatches: { ...panel.heldPatches, [action.message.id]: action.message } } };
      }
      const messages = existing || replacedOptimistic
        ? panel.messages.map((message) => message.id === action.message.id || message.id === optimisticId ? action.message : message)
        : [...panel.messages, action.message];
      const activeLeafId = replacedOptimistic && panel.activeLeafId === optimisticId ? action.message.id
        : !action.patch && !panel.loading && !existing && (action.message.parentId ?? null) === panel.activeLeafId
          ? action.message.id : panel.activeLeafId;
      return { ...state, forkPanel: { ...panel, messages, activeLeafId } };
    }
    case "forkPanelActive":
      return state.forkPanel?.threadId === action.threadId
        ? { ...state, forkPanel: { ...state.forkPanel, activeLeafId: action.activeLeafId } } : state;
    case "forkPanelResync": {
      const panel = state.forkPanel;
      return panel ? { ...state, forkPanel: { ...panel, resync: { messages: panel.messages, activeLeafId: panel.activeLeafId } } } : state;
    }
    case "closeForkPanel":
      return state.forkPanel ? { ...state, forkPanel: null } : state;
  }
}

type ForkSend = Extract<Action, { type: "send" | "sendGroup" }>;
export function addForkOptimistic(state: AppState, action: ForkSend): AppState {
  const panel = state.forkPanel;
  const kind = action.type === "send" ? "bot" : "group";
  const ownerId = action.type === "send" ? action.botId : action.groupId;
  const selectedThreadId = action.type === "send"
    ? state.bots.find((bot) => bot.id === ownerId)?.threadId
    : state.groups.find((group) => group.id === ownerId)?.threadId;
  if (!panel || panel.kind !== kind || panel.ownerId !== ownerId || !action.sendId ||
    (action.threadId ?? selectedThreadId) !== panel.threadId || panel.messages.some((message) => message.sendId === action.sendId)) return state;
  const message = optimisticUserMessage(action.text, action.sendId, action.replyToId, panel.activeLeafId,
    action.type === "sendGroup" ? action.mode ?? "chat" : undefined);
  return { ...state, forkPanel: { ...panel, messages: [...panel.messages, message], activeLeafId: message.id } };
}

export function removeForkOptimistic(state: AppState, action: Extract<Action, { type: "optimisticMessageRemoved" }>): AppState {
  const panel = state.forkPanel;
  const optimisticId = optimisticMessageId(action.sendId);
  if (panel?.threadId !== action.threadId || !panel.messages.some((message) => message.id === optimisticId)) return state;
  const optimistic = panel.messages.find((message) => message.id === optimisticId)!;
  return { ...state, forkPanel: { ...panel,
    messages: panel.messages.filter((message) => message.id !== optimisticId),
    activeLeafId: panel.activeLeafId === optimisticId
      ? action.restoreLeafId ?? optimistic.parentId ?? null : panel.activeLeafId } };
}

type ForkEffect = Extract<Action, { type: "forkMessage" | "openForkPanel" }>;
export function runForkEffect(action: ForkEffect, dispatch: (action: Action) => void,
  rawDispatch: (action: Action) => void, showError: (error: unknown) => void): void {
  if (action.type === "forkMessage") {
    const owner = action.kind === "bot" ? "bots" : "groups";
    const latest = action.messageId === undefined;
    // The visible branch may still be waiting for its separate active-branch request.
    const body = latest ? { latest: true, branchLeafId: action.branchLeafId } : { messageId: action.messageId };
    void api<{ bot?: BotAnnouncement; group?: Partial<Group> & { id: string }; task: { threadId: string } }>(
      `/api/${owner}/${action.ownerId}/tasks/${action.threadId}/forks`,
      { method: "POST", body: JSON.stringify(body) },
    ).then((result) => {
      if (result.bot) dispatch({ type: "botPatched", bot: result.bot });
      if (result.group) dispatch({ type: "groupPatched", group: result.group });
      dispatch({ type: "openForkPanel", kind: action.kind, ownerId: action.ownerId, threadId: result.task.threadId, focusComposer: latest });
      action.onSuccess?.();
    }).catch((error) => {
      if (action.onError) action.onError(error instanceof Error ? error.message : String(error));
      else showError(error);
    });
    return;
  }
  const owner = action.kind === "bot" ? "bots" : "groups";
  void api(`/api/${owner}/${action.ownerId}/read`, { method: "POST", body: JSON.stringify({ threadId: action.threadId }) }).catch(() => {});
  void loadForkPanel(action.threadId, action.loadId ?? "", rawDispatch, showError);
}

/** Reads an open panel's thread again after live frames were lost. */
export function resyncForkPanel(panel: ForkPanelState | null, rawDispatch: (action: Action) => void,
  showError: (error: unknown) => void): void {
  if (!panel) return;
  rawDispatch({ type: "forkPanelResync" });
  void loadForkPanel(panel.threadId, panel.loadId, rawDispatch, showError);
}

export const FORK_PANEL_PAGES_PER_UPDATE = 25;
let panelLoads = 0;

export async function loadForkPanel(threadId: string, loadId: string, rawDispatch: (action: Action) => void,
  showError: (error: unknown) => void): Promise<void> {
  const load = ++panelLoads;
  let pages = 0;
  let latest: ThreadPagesLoaded | null = null;
  const show = ({ messages, activeLeafId }: ThreadPagesLoaded, olderPending: boolean) =>
    rawDispatch({ type: "forkPanelLoaded", threadId, loadId, messages, activeLeafId, olderPending });
  try {
    for await (const loaded of threadPagesNewestFirst(threadId)) {
      if (load !== panelLoads) return;
      pages += 1;
      latest = loaded;
      if (pages === 1 || !loaded.hasMore || pages % FORK_PANEL_PAGES_PER_UPDATE === 0) show(loaded, loaded.hasMore);
    }
  } catch (error) {
    if (load !== panelLoads) return;
    // What did load is shown, and no older page is coming any more.
    if (latest) show(latest, false);
    else rawDispatch({ type: "forkPanelLoadFailed", threadId, loadId });
    showError(error);
  }
}
