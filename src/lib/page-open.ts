import { useCallback, useRef, type MouseEvent } from "react";
import { isNetlifySiteUrl } from "../../shared/published-apps";
import { closeInbox } from "@/state/inbox";
import { useOptionalStoreRef } from "@/state/store-ref";
import { openExternalLink } from "./app-links";
import { openAppPreview, type AppPreview } from "./app-preview";
import { knownPublishedApp, showable } from "./published-apps";

/** A link to something a bot put online: an app in the loaded Published apps list, or a Netlify site's own address. */
export function publishedLink(href: string | null | undefined): AppPreview | null {
  if (typeof href !== "string") return null;
  const app = knownPublishedApp(href);
  if (app) return { url: href, title: app.title, ...(app.access === "netlify-team" ? { loginOnly: true } : {}) };
  return isNetlifySiteUrl(href) ? { url: href, title: new URL(href).host } : null;
}

const SIDE_PANELS = ["toggleComputer", "toggleSettings", "toggleInspector", "toggleActivity", "toggleNotifications"] as const;

type SidePanelDispatch = (action: { type: (typeof SIDE_PANELS)[number]; open: false }) => void;

/** Closes every panel on the chat's right side (Computer, bot settings, inspector, activity, notifications, inbox), so a
 * preview can take that side: the one rule every preview shares. */
export function closeSidePanels(dispatch: SidePanelDispatch): void {
  for (const type of SIDE_PANELS) dispatch({ type, open: false });
  closeInbox();
}

/** Shows a published app beside the open conversation, in place of any other panel on that side. */
export function showAppBesideChat(dispatch: SidePanelDispatch, preview: AppPreview): void {
  closeSidePanels(dispatch);
  openAppPreview(preview);
}

/** Opens a link the way a published page's Open does, outside the chat. It never sends a message, starts a turn or opens a
 * chat. With `beside`, a link in a message to something a bot put online opens in the preview beside the chat instead. */
export function usePageOpener(options: { beside?: boolean } = {}): (url: string) => void {
  // Outside the app's store (a message drawn on its own) there is no preview: the page opens outside the chat.
  const store = useOptionalStoreRef();
  const latest = useRef(store);
  latest.current = store;
  const beside = options.beside === true;
  return useCallback((url: string) => {
    const app = latest.current;
    const preview = app && beside && showable(url, window.location.origin) ? publishedLink(url) : null;
    if (app && preview) return showAppBesideChat(app.dispatch, preview);
    void openExternalLink(url).catch(() => {});
  }, [beside]);
}

/** A page link's click opens it like the card's Open; a click its hover card already took stays taken. */
export function withPageOpen<T extends { onClick?: (event: MouseEvent<HTMLElement>) => void }>(href: string | undefined, open: (url: string) => void, anchor: T): T {
  if (!publishedLink(href)) return anchor;
  const link = href as string;
  return { ...anchor, onClick: (event: MouseEvent<HTMLElement>) => {
    anchor.onClick?.(event);
    if (event.defaultPrevented) return;
    event.preventDefault();
    open(link);
  } };
}
