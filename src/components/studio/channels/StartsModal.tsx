import { useCallback, useEffect, useRef, useState } from "react";
import { intlLocale, t } from "@/lib/i18n";
import { api } from "@/state/api";
import { LoadFailed, Loading } from "../../LoadFailed";
import { NodeModal } from "../open/NodeModal";
import type { MessengerStartView } from "../../../../shared/messengers";

interface Page { starts: MessengerStartView[]; next: string | null }

const NOTE = "text-[13px] text-ink-secondary";
/** Why one did not leave, by the codes of server/messengers/outbox.ts (`Undelivered`). */
const WHY = [
  "channel-off", "no-link", "no-permission", "blocked", "asked", "not-owner", "not-linked", "other-account",
  "reminder", "insisting", "hours", "day-limit", "same-text", "restored",
  "blocked-by-them", "window", "window-late", "window-no-reminder", "window-closed", "gone", "too-large", "unsupported", "template", "held-back", "payment",
  "too-many", "paced", "in-doubt", "no-file", "unreadable", "closed",
] as const;
const whyText = (why: string | null): string => t(`studio.channels.starts.why.${WHY.find((code) => code === why) ?? "other"}`);
const when = (at: number) => new Date(at).toLocaleString(intlLocale(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

function became(one: MessengerStartView): string {
  if (one.state === "sent") return t(one.left === null ? "studio.channels.starts.sent" : `studio.channels.starts.sentAs.${one.left}`);
  if (one.state === "failed") return t("studio.channels.starts.failed", { why: whyText(one.why) });
  if (one.state === "waiting") return one.until === null ? t("studio.channels.starts.waiting") : t("studio.channels.starts.waitingUntil", { time: when(one.until) });
  return t("studio.channels.starts.forgotten");
}

/** What bots started on a channel, for who manages it: never whom it was to, nor what was said. */
export function StartsModal({ channel, onClose }: { channel: string; onClose: () => void }) {
  const base = `/api/messengers/${channel}/starts`;
  const [list, setList] = useState<Page | null>(null), [failed, setFailed] = useState(false), turn = useRef(0);

  /** `after`: the page that follows what is there; without it, from the start. */
  const load = useCallback(async (after?: string) => {
    const mine = (turn.current += 1);
    try {
      const read = await api<Page>(after ? `${base}?after=${after}` : base);
      if (mine !== turn.current) return;
      setFailed(false);
      setList((held) => (after && held ? { starts: [...held.starts, ...read.starts], next: read.next } : read));
    } catch {
      if (mine === turn.current) setFailed(true);
    }
  }, [base]);
  useEffect(() => { void load(); }, [load]);

  const row = (one: MessengerStartView) => {
    const way = one.way !== "order" ? t(`studio.channels.starts.way.${one.way}`)
      : one.by === null ? t("studio.channels.starts.way.orderUnnamed") : t("studio.channels.starts.way.order", { name: one.by });
    const said = [way, one.to && t(`studio.channels.starts.to.${one.to}`), one.fresh && t("studio.channels.starts.fresh")].filter(Boolean).join(" · ");
    return <li key={one.id} data-start={one.id} className="px-5 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="min-w-0 truncate text-[13px] leading-[18px]"><bdi>{one.bot?.name ?? t("studio.channels.starts.aBot")}</bdi></span>
        <span className="text-[12px] leading-4 text-ink-tertiary">{when(one.at)}</span>
      </div>
      <p className="break-words text-[12px] leading-4 text-ink-secondary">{said}</p>
      <p className={`mt-0.5 text-[13px] leading-[18px] ${one.state === "failed" ? "text-danger" : "text-ink"}`}>{became(one)}</p>
    </li>;
  };

  return <NodeModal onClose={onClose} steps={[{
    title: t("studio.channels.starts.title"),
    body: <>
      {failed && <LoadFailed onRetry={() => void load()} className="pb-2" />}
      {!list ? !failed && <Loading /> : list.starts.length === 0 ? <p className={NOTE}>{t("studio.channels.starts.none")}</p> : <ul className="-mx-5 divide-y divide-hairline">{list.starts.map(row)}</ul>}
      {list?.next && <button type="button" className="ui-button ui-button-sm mt-3 touch:min-h-11" onClick={() => void load(list.next!)}>{t("studio.channels.starts.more")}</button>}
    </>,
  }]} />;
}
