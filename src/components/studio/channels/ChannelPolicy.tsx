import { useEffect, useState } from "react";
import { Select } from "../../Select";
import { STUDIO_ROOT, type StudioView } from "../../../../shared/studio";
import type { MessengerKindView, PersonalPolicy } from "../../../../shared/messengers";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { LoadFailed, Loading } from "../../LoadFailed";
import { useChannelChanges } from "./use-channel-changes";
import { useChannels } from "./use-channels";

const AT = "channel-policy";

/** Whether people may have channels of their own, for the company's node; and, after a backup was put back, the release
 * of what bots start. */
export function ChannelPolicy({ view, hold, reload }: { view: StudioView; hold: () => () => void; reload: () => void }) {
  const may = view.nodes.find(({ id }) => id === STUDIO_ROOT)?.can.some(({ op, allowed }) => op === "set_channel_policy" && allowed) ?? false;
  const { list, failed, again } = useChannels(may);
  const { change, under } = useChannelChanges({ hold, changed: () => { again(); reload(); } });
  const [kinds, setKinds] = useState<string[]>([]), [only, setOnly] = useState<string[] | null>(null);
  useEffect(() => {
    if (may) api<{ kinds: MessengerKindView[] }>("/api/messengers/kinds").then((read) => setKinds(read.kinds.map(({ kind }) => kind)), () => {});
  }, [may]);
  if (!may) return null;
  if (!list) return failed ? <LoadFailed onRetry={again} className="p-3" /> : <Loading className="p-3" />;
  const was = list.policy, chosen = only ? "only" : typeof was === "string" ? was : "only", kept = only ?? (typeof was === "string" ? [] : was.only);
  const put = (policy: PersonalPolicy) => { setOnly(null); change(AT, { op: "set_channel_policy", policy, was }); };
  return <section className="p-3">
    <h3 className="text-[12px] font-semibold leading-4 text-ink-secondary">{t("studio.channels.policy")}</h3>
    <Select size="sm" className="mt-1 max-w-full" aria-label={t("studio.channels.policy")} value={chosen} onChange={(event) => {
      const next = event.target.value;
      if (next === "only") setOnly(typeof was === "string" ? [] : was.only);
      else put(next as "allow" | "forbid");
    }}>
      <option value="allow">{t("studio.channels.policyAllow")}</option><option value="forbid">{t("studio.channels.policyForbid")}</option><option value="only">{t("studio.channels.policyOnly")}</option>
    </Select>
    {chosen === "only" && <div className="mt-2">
      {kinds.map((kind) => <label key={kind} className="flex items-center gap-2 py-0.5 text-[13px] leading-[18px]">
        <input type="checkbox" aria-label={kind} checked={kept.includes(kind)} onChange={(event) => setOnly(event.target.checked ? [...kept, kind] : kept.filter((one) => one !== kind))} />{kind}
      </label>)}
      <button type="button" className="ui-button ui-button-sm mt-1" disabled={!only?.length} onClick={() => put({ only: only! })}>{t("common.save")}</button>
    </div>}
    {under(AT, t("studio.channels.policy"))}
    {list.startsHeld && <div className="mt-3 border-t border-hairline pt-3">
      <p className="text-[13px] leading-[18px] text-warning">{t("studio.channels.releaseWhy")}</p>
      <button type="button" className="ui-button ui-button-sm mt-1" onClick={() => change(`${AT}/release`, { op: "release_starts" })}>{t("studio.channels.release")}</button>
      {under(`${AT}/release`, t("studio.channels.release"))}
    </div>}
  </section>;
}
