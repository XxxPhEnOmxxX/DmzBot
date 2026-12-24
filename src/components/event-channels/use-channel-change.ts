import { useRef, useState } from "react";

import type { ChannelConfirmation, ChannelLack } from "../../../shared/event-channel-view";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";

export interface ChannelChange {
  method: "POST" | "DELETE";
  path: string;
  /** Goes in the body of a POST and in the query of a DELETE. */
  asks?: Record<string, string | number>;
  confirmLabel?: string;
  danger?: boolean;
  onAnswer?: (answer: unknown) => void;
}

/** Asks for one change to a channel at a time. The server decides whether it takes a yes, and what is missing for it. */
export function useChannelChange(channelId: string, onChanged: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lacks, setLacks] = useState<ChannelLack[]>([]);
  const [confirming, setConfirming] = useState<{ change: ChannelChange; confirmation: ChannelConfirmation; leftOut: ChannelLack[] } | null>(null);
  const running = useRef(false);
  /** What had the keyboard when the change was asked for. */
  const pressed = useRef<HTMLElement | null>(null);

  async function send(change: ChannelChange, confirmed: boolean): Promise<void> {
    if (running.current) return;
    running.current = true;
    setBusy(true); setError(null); setLacks([]);
    const { method, asks } = change, sent = asks && { ...asks, ...(confirmed ? { confirmed: true } : {}) };
    const query = method === "DELETE" && sent ? `?${new URLSearchParams(Object.entries(sent).map(([name, value]) => [name, String(value)]))}` : "";
    try {
      const answer: unknown = await api(`/api/event-channels/${channelId}${change.path}${query}`, { method, ...(method === "POST" ? { body: JSON.stringify(sent ?? {}) } : {}) });
      setConfirming(null);
      change.onAnswer?.(answer);
      onChanged();
    } catch (cause) {
      const { status, body, message } = cause as { status?: number; body?: Record<string, unknown>; message?: string };
      const conflict = status === 409 ? body : undefined;
      if (conflict?.confirm && !confirmed) { setConfirming({ change, confirmation: conflict.confirm as ChannelConfirmation, leftOut: (conflict.leftOut as ChannelLack[] | undefined) ?? [] }); return; }
      setConfirming(null);
      if (Array.isArray(conflict?.lacks)) setLacks(conflict.lacks as ChannelLack[]);
      else if (conflict?.confirm || typeof conflict?.revision === "number") { setError(t("eventChannels.changed")); onChanged(); }
      else setError(message || t("eventChannels.changed"));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return {
    busy, error, lacks, confirming, pressed,
    run: (change: ChannelChange) => {
      const { activeElement } = document;
      if (activeElement instanceof HTMLElement && activeElement !== document.body) pressed.current = activeElement;
      void send(change, false);
    },
    confirm: () => { if (confirming) void send(confirming.change, true); },
    cancel: () => setConfirming(null),
  };
}
