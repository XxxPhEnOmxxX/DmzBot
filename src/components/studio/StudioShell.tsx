import { Component, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { CHAT_WIDTH, fitsBoth, panesFor } from "@/lib/studio/panes";
import { LoadFailed } from "../LoadFailed";
import { StudioPage } from "../lazy-screens";
import { ChatPaneContext, type ChatPane } from "./chat-pane";

const EXPANDED = "dmz-studio-chat-expanded";
function readExpanded(): boolean {
  try { return localStorage.getItem(EXPANDED) === "1"; } catch { return false; }
}
function saveExpanded(expanded: boolean): void {
  try { if (expanded) localStorage.setItem(EXPANDED, "1"); else localStorage.removeItem(EXPANDED); } catch {}
}

/** The map failing to draw takes nothing else with it. */
class MapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="flex size-full items-center justify-center p-6"><LoadFailed text={t("studio.failed")} onRetry={() => this.setState({ failed: false })} className="max-w-sm" /></div>;
  }
}

/** The map and the open conversation, side by side or one in the other's place. Neither is taken apart when the other
 * needs the room: the conversation keeps its draft and its place, the map its camera. */
export function StudioShell({ chat, sidePanel, onCloseChat }: {
  /** The open conversation, or null with none. */
  chat: ReactNode;
  /** A panel of the conversation is open to its side. */
  sidePanel: boolean;
  onCloseChat: () => void;
}) {
  const room = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0), [expanded, setExpanded] = useState(readExpanded);
  useLayoutEffect(() => {
    const element = room.current!, measure = () => setWidth(element.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const open = chat !== null, panes = panesFor(width, { chat: open, expanded, sidePanel });
  // Not read or drawn before there is a place for it, and from then on kept.
  const [mapped, setMapped] = useState(false);
  if (panes.map && !mapped) setMapped(true);

  const choosable = !sidePanel && fitsBoth(width);
  const pane = useMemo((): ChatPane => {
    const choose = (next: boolean) => () => { saveExpanded(next); setExpanded(next); };
    return { beside: panes.map, onClose: onCloseChat, ...(choosable && (expanded ? { onShrink: choose(false) } : { onExpand: choose(true) })) };
  }, [panes.map, choosable, expanded, onCloseChat]);

  return <div ref={room} data-studio-shell className="flex h-full min-w-0 flex-1">
    {mapped && <div data-studio-map hidden={!panes.map} className={cn("h-full min-w-0 flex-1", !panes.map && "hidden")}>
      <MapBoundary><StudioPage shown={panes.map} chatOpen={open} /></MapBoundary>
    </div>}
    {open && <div data-studio-chat={panes.chat === "full" ? "full" : "beside"} style={panes.chat === "full" ? undefined : { width: CHAT_WIDTH }}
      className={cn("flex h-full min-w-0", panes.chat === "full" ? "flex-1" : "shrink-0 border-s border-hairline")}>
      <ChatPaneContext value={pane}>{chat}</ChatPaneContext>
    </div>}
  </div>;
}
