// One read of a page's public link for every place that draws it (ADR 0026). It is kept only while something shows it.
//
// Security: the answer carries the link's address, which the server gives only to the page's person. It stays in memory:
// never logged, stored or sent anywhere else.
import { useEffect, useState } from "react";
import type { PublicLinkValidity, PublicLinkView } from "../../../shared/published-page";
import { api } from "@/state/api";

export interface PublicLinkStatus {
  enabled: boolean;
  validity: PublicLinkValidity;
  link: PublicLinkView | null;
}

interface Watched {
  status: PublicLinkStatus | null;
  listeners: Set<() => void>;
  reading: number;
}

const watched = new Map<string, Watched>();

/** Null for anyone but the page's person, and until the server has answered. */
export async function readPublicLink(pageId: string): Promise<void> {
  const entry = watched.get(pageId);
  if (!entry) return;
  const reading = ++entry.reading;
  const status = await api<PublicLinkStatus>(`/api/public-links/${pageId}`, { background: true }).catch(() => null);
  // A later read, begun after a change, wins over one that was already on its way.
  if (reading !== entry.reading) return;
  entry.status = status;
  for (const listener of entry.listeners) listener();
}

/** `request` is the one a card was posted for: a bot asked, so the link is read again. */
export function usePublicLink(pageId: string | null, request?: string): PublicLinkStatus | null {
  const [, draw] = useState(0);
  useEffect(() => {
    if (!pageId) return;
    const existing = watched.get(pageId);
    const entry: Watched = existing ?? { status: null, listeners: new Set(), reading: 0 };
    watched.set(pageId, entry);
    const listener = () => draw((n) => n + 1);
    entry.listeners.add(listener);
    if (!existing || request) void readPublicLink(pageId);
    // The switch, the validity rules and a bot's request change elsewhere: coming back to the window reads again.
    const focused = () => void readPublicLink(pageId);
    window.addEventListener("focus", focused);
    return () => {
      window.removeEventListener("focus", focused);
      entry.listeners.delete(listener);
      if (!entry.listeners.size) watched.delete(pageId);
    };
  }, [pageId, request]);
  return (pageId && watched.get(pageId)?.status) || null;
}
