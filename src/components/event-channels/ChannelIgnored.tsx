import { useRef, useState } from "react";

import type { ChannelIgnoredGroup, ChannelIgnoredPage } from "../../../shared/event-channel-view";
import { lastWhen } from "@/lib/automations";
import { ignoredText } from "@/lib/event-channels";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import { SeenFields, SeenLeftOut } from "./SeenFields";

/** As many as the server keeps of one group. */
export const FULL_GROUP = 50;

/** What the events the channel ignored look like, for finding what its flow is missing. Names and kinds, never a value. */
export function ChannelIgnored({ channelId, log }: { channelId: string; log: boolean }) {
  const [groups, setGroups] = useState<ChannelIgnoredGroup[] | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const section = useRef<HTMLElement>(null);
  const ask = async (method: "GET" | "DELETE") => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const page = await api<ChannelIgnoredPage>(`/api/event-channels/${channelId}/ignored`, method === "GET" ? {} : { method });
      setGroups(method === "GET" ? page.groups : []);
      // The button pressed goes away with what it did.
      section.current?.focus({ preventScroll: true });
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <section ref={section} tabIndex={-1} aria-label={t("eventChannels.ignored.title")} data-channel-ignored="" className="space-y-2 text-[13px] outline-none">
      <div>
        <h3 className="font-medium text-ink">{t("eventChannels.ignored.title")}</h3>
        <p className="mt-0.5 text-ink-secondary">{t(log ? "eventChannels.ignored.about" : "eventChannels.ignored.logOff")}</p>
      </div>
      {log && groups?.length === 0 && <p role="status" className="text-ink">{t("eventChannels.ignored.empty")}</p>}
      {log && !!groups?.length && <ul className="divide-y divide-hairline/40">{groups.map((group) => {
        const { why, type, hidden, since, events, fields, hiddenNames, leftOut } = group;
        return <li key={JSON.stringify([why, type, hidden])} data-ignored={why} className="space-y-1 py-2.5 first:pt-0">
          <p className="text-ink first-letter:uppercase">{ignoredText(why)}</p>
          {(hidden || type !== null) && <p className="break-words text-ink">{hidden ? t("eventChannels.ignored.typeHidden") : t("eventChannels.ignored.type", { type: type! })}</p>}
          <p className="text-ink-secondary">{t(events === 1 ? "eventChannels.ignored.events.one" : "eventChannels.ignored.events.other", { count: events, when: lastWhen(since) })}</p>
          {events >= FULL_GROUP && <p className="text-ink-secondary">{t("eventChannels.ignored.full", { count: FULL_GROUP })}</p>}
          <SeenFields fields={fields} />
          <SeenLeftOut hiddenNames={hiddenNames} leftOut={leftOut} />
        </li>;
      })}</ul>}
      {error && <p role="alert" className="text-danger">{error}</p>}
      {log && !groups && <button type="button" aria-disabled={busy} onClick={() => void ask("GET")} className="ui-button ui-button-sm">{t("eventChannels.ignored.show")}</button>}
      {log && !!groups?.length && <button type="button" aria-disabled={busy} onClick={() => void ask("DELETE")} className="ui-button ui-button-sm ui-button-ghost -ms-2.5">{t("eventChannels.ignored.delete")}</button>}
    </section>
  );
}
