import { useState } from "react";

import type { ChannelTrailLine } from "../../../shared/event-channel-view";
import { capital, lastWhen } from "@/lib/automations";
import { effectText, whyText } from "@/lib/event-channels";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";

/** What the channel did, newest first, with no value of any event. */
export function ChannelTrail({ channelId }: { channelId: string }) {
  const [lines, setLines] = useState<ChannelTrailLine[] | null>(null);
  const [more, setMore] = useState(false), [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    setLoading(true); setError(null);
    const last = lines?.at(-1);
    try {
      const page = await api<{ lines: ChannelTrailLine[]; more: boolean }>(`/api/event-channels/${channelId}/trail${last ? `?before=${last.id}` : ""}`);
      setLines([...lines ?? [], ...page.lines]);
      setMore(page.more);
    } catch (cause) { setError((cause as Error).message); }
    finally { setLoading(false); }
  };
  return (
    <section className="space-y-2">
      <h3 className="text-[13px] font-medium text-ink">{t("eventChannels.log")}</h3>
      {lines?.length === 0 && <p className="text-[13px] text-ink-secondary">{t("eventChannels.log.empty")}</p>}
      {!!lines?.length && (
        <ul className="space-y-1 text-[13px]">
          {lines.map((line) => (
            <li key={line.id} className="flex items-baseline gap-2">
              <span className="shrink-0 tabular-nums text-ink-secondary">{capital(lastWhen(line.at))}</span>
              <span className="min-w-0 text-ink">{[effectText(line.effect), whyText(line.why, line.effect)].filter(Boolean).join(": ")}{line.count > 1 && ` × ${line.count}`}</span>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      {(!lines || more) && <button type="button" disabled={loading} onClick={() => void load()} className="ui-button ui-button-sm">{t(lines ? "eventChannels.log.more" : "eventChannels.log.show")}</button>}
    </section>
  );
}
