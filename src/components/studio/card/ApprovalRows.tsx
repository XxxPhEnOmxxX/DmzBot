import { useState } from "react";
import { approvalModeFor, levelWithin, type ApprovalMode } from "../../../../shared/approval-mode";
import { effectiveOutboundPolicy, type OutboundPolicy } from "../../../../shared/outbound";
import type { StudioPreview } from "../../../../shared/studio";
import { approvalModeOptions, approvalModeOptionsFor, customLockedText, shownApprovalMode } from "@/lib/approval-mode-options";
import { t } from "@/lib/i18n";
import { useServerGrants } from "@/lib/use-permission";
import { useStoreSelector } from "@/state/store-select";
import { Segmented } from "../../bot-panel/rows";
import { Select } from "../../Select";
import { InlinePreview } from "../open/InlinePreview";
import { CardRow } from "./CardRow";
import { useCard } from "./card-hold";

const previewOf = (lines: string[], undoable = true): StudioPreview => ({ mark: "", confirm: true, lines, shown: [], gains: [], losses: [], hidden: false, undoable });

/** How freely the bot acts. A freer level is shown first and waits for a yes; asking more holds at once. */
export function ApprovalRow() {
  const { bot, who, save, saving } = useCard(), trusted = useServerGrants("bots.trust"), [asking, setAsking] = useState<ApprovalMode | null>(null);
  const driver = useStoreSelector((state) => state.instances.find(({ instanceId }) => instanceId === bot.modelSelection.instanceId)?.driverKind) ?? "";
  const saved = approvalModeFor(bot), mode = shownApprovalMode(driver, saved), locked = saved === "custom" && !trusted;
  const offered = approvalModeOptionsFor(driver, trusted).filter((option) => trusted || option.mode !== "full" || option.mode === mode);
  const options = offered.some((option) => option.mode === mode) ? offered : [...approvalModeOptions().filter((option) => option.mode === mode), ...offered];
  const named = (one: ApprovalMode) => options.find((option) => option.mode === one)!;
  const put = (to: ApprovalMode) => {
    const every = to === "ask" || to === "full", opens = to !== "ask", again = to === saved;
    setAsking(null);
    void save({ approvalMode: to }, {
      at: "approval", said: t(to === "ask" ? "studio.card.approval.asks" : "common.saved"), absent: { approvalMode: saved }, final: again || (!trusted && (saved === "full" || saved === "custom")),
      ...(every && { along: { applyToAllThreads: true }, undoAlong: opens && saved !== "custom" ? { applyToAllThreads: true } : {} }),
    });
  };
  const pick = (to: ApprovalMode) => {
    if (to === saved) return setAsking(null);
    if (to !== "ask" && !levelWithin(to, saved)) setAsking(to); else put(to);
  };
  const label = t("permissions.approval.title"), { label: value, description } = named(mode);
  if (!who.manages || locked) return <CardRow id="approval" label={label} value={value} note={who.manages ? customLockedText(true) : undefined} />;
  return <CardRow id="approval" label={label} proposed>
    <Select className="mt-1 w-full" size="sm" aria-label={label} value={mode} disabled={saving("approval")} onChange={(event) => pick(event.target.value as ApprovalMode)}>
      {options.map((option) => <option key={option.mode} value={option.mode}>{option.label}</option>)}
    </Select>
    <p className="mt-1 text-[12px] leading-4 text-ink-secondary">{description}</p>
    {bot.busy && <p className="mt-1 text-[12px] leading-4 text-ink-secondary">{t("approvalMode.whileWorking")}</p>}
    {saved === "full" && trusted && !asking && <button type="button" className="mt-1 text-[12px] leading-4 text-accent-text hover:underline" onClick={() => setAsking("full")}>{t("permissions.approval.applyFull")}</button>}
    {asking && <InlinePreview title={named(asking).label} sending={saving("approval")} onApply={() => put(asking)} onCancel={() => setAsking(null)}
      preview={previewOf([named(asking).description, t(asking === "full" ? "studio.card.approval.every" : "studio.card.approval.new")], asking !== saved)} />}
  </CardRow>;
}

/** Whether what goes out in the person's name waits for them. */
export function SendsRow() {
  const { bot, who, save, saving } = useCard(), [asking, setAsking] = useState(false);
  const { policy } = effectiveOutboundPolicy(bot.outbound, approvalModeFor(bot) === "full"), label = t("permissions.outbound.title");
  const words = { ask: t("permissions.outbound.ask"), allow: t("permissions.outbound.allow") };
  const put = (to: OutboundPolicy["policy"]) => { setAsking(false); void save({ outbound: { policy: to } }, { at: "sends", said: t("common.saved"), absent: { outbound: { policy } } }); };
  const pick = (to: OutboundPolicy["policy"]) => { if (to === bot.outbound?.policy) setAsking(false); else if (to === "allow") setAsking(true); else put(to); };
  return <CardRow id="sends" label={label} value={words[policy]}>
    {who.manages ? <>
      <div className="mt-1"><Segmented label={label} attr="data-sends" value={policy} onChange={pick} options={[{ value: "ask", label: words.ask, tooltip: t("permissions.outbound.askHint") }, { value: "allow", label: words.allow, tooltip: t("permissions.outbound.allowHint") }]} /></div>
      <p className="mt-1 text-[12px] leading-4 text-ink-secondary">{t("permissions.outbound.help")}</p>
      {asking && <InlinePreview title={words.allow} sending={saving("sends")} onApply={() => put("allow")} onCancel={() => setAsking(false)} preview={previewOf([t("permissions.outbound.allowHint"), t("studio.card.sends.what")])} />}
    </> : undefined}
  </CardRow>;
}
