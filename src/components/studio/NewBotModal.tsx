// The short window of a group's "+" (2026-12-27-89): name, model and group, with what the bot will be born connected to
// and what will stay under "What's missing", both told by the server before anything is made. One request makes it;
// "More options" opens the whole editor.
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Shuffle } from "lucide-react";
import type { BotModel } from "../../../shared/bot-models";
import { isConnectableSkill } from "../../../shared/connections";
import type { NewBotDefaults } from "../../../shared/new-bot-defaults";
import { BotCreationDraft, EMPTY_BOT_DEFAULTS } from "@/lib/bot-creation-draft";
import { createConfiguredBot } from "@/lib/create-configured-bot";
import { t } from "@/lib/i18n";
import { openGroup } from "@/lib/open-group";
import { announceNewBot, startingTemplate, type BotDefaultsAnswer } from "@/lib/new-bot";
import { readyBot, readyBotTemplate } from "@/lib/ready-bots";
import { useShowThreads } from "@/lib/thread-preferences";
import { useCanCustomizeNewBot } from "@/lib/use-permission";
import { api } from "@/state/api";
import { useStoreDispatch } from "@/state/store-select";
import { LoadFailed, Loading } from "../LoadFailed";
import { inputCls } from "../bot-settings/field";
import { NewBotDialog } from "../NewBotDialog";
import { itemLabel } from "./item-label";
import { NodeModal } from "./open/NodeModal";

interface Born {
  apps: { slug: string; released: boolean; on: boolean }[];
  mcp: { name: string; on: boolean; released: boolean }[];
  born: { connected: string[]; missing: { item: string; because: string; who: string }[] };
}

const MINIMUM = ["memory", "conversations", "cards"] as const;
const whyMissing = (item: string): string => t(item === "computer" ? "studio.newBot.missing.trust" : item.includes(":") ? "studio.newBot.missing.connectors" : "studio.newBot.missing.manages");

export function NewBotModal({ unitId, unitName, onClose }: { unitId: string; unitName: string; onClose: () => void }) {
  const dispatch = useStoreDispatch(), showThreads = useShowThreads(), customizes = useCanCustomizeNewBot();
  const [defaults, setDefaults] = useState<NewBotDefaults | null>(null), [name, setName] = useState(""), [modelId, setModelId] = useState("new");
  const [models, setModels] = useState<BotModel[] | "failed" | null>(null), [born, setBorn] = useState<Born | "failed" | "no-people" | null>(null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [all, setAll] = useState(false), [round, setRound] = useState(0);
  const again = () => setRound((one) => one + 1);

  const named = useCallback(async () => {
    if (!customizes) return;
    const answer = await api<BotDefaultsAnswer>("/api/bot-defaults");
    const template = startingTemplate(answer, true);
    setDefaults(template);
    setName(template.profile.name ?? "");
  }, [customizes]);
  useEffect(() => { void named().catch(() => undefined); }, [named]);
  useEffect(() => {
    let gone = false;
    api<{ models: BotModel[] }>("/api/bot-models").then((answer) => { if (!gone) setModels(answer.models.filter(({ kind }) => kind !== "personal")); }, () => { if (!gone) setModels("failed"); });
    return () => { gone = true; };
  }, [round]);
  useEffect(() => {
    let gone = false;
    api<Born>(`/api/new-bot?unitId=${encodeURIComponent(unitId)}&model=${encodeURIComponent(modelId)}`).then((answer) => { if (!gone) setBorn(answer); }, (cause: { status?: number }) => { if (!gone) setBorn(cause?.status === 409 ? "no-people" : "failed"); });
    return () => { gone = true; };
  }, [unitId, modelId, round]);

  const create = async () => {
    setBusy(true);
    setError("");
    try {
      const ready = readyBot(modelId), base = defaults ?? EMPTY_BOT_DEFAULTS;
      const template = ready ? readyBotTemplate(base, ready) : structuredClone(base);
      template.profile.name = name.trim();
      const draft = new BotCreationDraft(template, () => {});
      if (ready) draft.role = ready.id;
      const { bot, warnings, paused } = await createConfiguredBot(draft, undefined, undefined, undefined, undefined, unitId);
      announceNewBot(dispatch, bot, warnings, { showThreads, source: ready ? "template" : "blank", role: ready?.id, paused });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    }
  };

  if (all) return createPortal(<NewBotDialog unitId={unitId} readyBotId={readyBot(modelId)?.id} onClose={onClose} />, document.body);
  const failed = models === "failed" || born === "failed";
  // A group with nobody in it has no one to answer for a bot: trying again changes nothing, adding a person does.
  const noPeople = born === "no-people";
  const rows = born && born !== "failed" && born !== "no-people" ? [
    ...[...MINIMUM.map((id) => [id, itemLabel(id)] as const), ["ask", t("studio.newBot.item.ask")] as const].map(([id, label]) => ({ id, label, origin: t("studio.card.connections.origin.minimum") })),
    ...[...born.mcp.filter((one) => one.released && one.on).map((one) => one.name), ...born.apps.filter((one) => one.released && one.on).map((one) => one.slug)].map((label) => ({ id: `granted:${label}`, label, origin: t("studio.newBot.granted", { unit: unitName }) })),
    ...born.born.connected.map((id) => ({ id, label: itemLabel(id), origin: t("studio.newBot.fromModel") })),
  ] : [];
  return <NodeModal onClose={onClose} steps={[{
    title: t("sidebar.newBot"),
    body: <div className="space-y-3 text-[13px] leading-[18px]">
      {noPeople ? <div role="alert" data-new-bot-no-people="" className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 flex-1">{t("studio.newBot.noPeople", { unit: unitName })}</p>
        <button type="button" className="ui-button ui-button-sm ui-button-primary" onClick={() => { dispatch(openGroup(unitId, "group-people")); onClose(); }}>{t("studio.newBot.addPerson")}</button>
      </div> : failed ? <LoadFailed text={t("studio.newBot.failed")} onRetry={again} /> : !born || !models ? <Loading /> : <>
        <label className="block">
          <span className="text-[12px] text-ink-secondary">{t("studio.newBot.name")}</span>
          <span className="mt-1 flex gap-2">
            <input className={inputCls} value={name} maxLength={100} dir="auto" autoFocus onChange={({ target }) => setName(target.value)} />
            {customizes && <button type="button" className="ui-button ui-button-sm" aria-label={t("studio.newBot.shuffle")} title={t("studio.newBot.shuffle")} onClick={() => void named().catch(() => undefined)}><Shuffle size={14} aria-hidden /></button>}
          </span>
        </label>
        <fieldset>
          <legend className="text-[12px] text-ink-secondary">{t("studio.newBot.model")}</legend>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {models.map(({ id }) => <label key={id} className="flex min-h-8 items-center gap-1.5 touch:min-h-10">
              <input type="radio" name="new-bot-model" value={id} checked={modelId === id} onChange={() => setModelId(id)} />
              {id === "new" ? t("studio.newBot.plain") : readyBot(id)?.name ?? id}
            </label>)}
          </div>
        </fieldset>
        <div><span className="text-[12px] text-ink-secondary">{t("studio.newBot.group")}</span><p><bdi>{unitName}</bdi></p></div>
        <section aria-labelledby="new-bot-uses">
          <h3 id="new-bot-uses" className="text-[13px] font-semibold">{t("studio.newBot.uses")}</h3>
          <ul className="divide-y divide-hairline">
            {rows.map((row) => <li key={row.id} data-new-bot-uses={row.id} className="flex items-baseline justify-between gap-3 py-1.5">
              <span className="min-w-0"><bdi className="block break-words">{row.label}</bdi>{isConnectableSkill(row.id) && <span className="block text-[12px] leading-4 text-ink-secondary">{t("studio.card.connections.ownerReopens")}</span>}</span><span className="shrink-0 text-[12px] text-ink-secondary">{row.origin}</span>
            </li>)}
          </ul>
        </section>
        {born.born.missing.length > 0 && <section data-new-bot-missing className="rounded-lg border border-hairline p-3">
          <h3 className="text-[13px] font-semibold">{t("studio.newBot.missing")}</h3>
          <ul>{born.born.missing.map((one) => <li key={one.item} className="mt-1.5"><bdi className="block">{itemLabel(one.item)}</bdi><span className="text-[12px] text-ink-secondary">{whyMissing(one.item)}</span></li>)}</ul>
        </section>}
        {error && <p role="alert" className="text-danger">{error}</p>}
      </>}
    </div>,
    foot: <>
      {!noPeople && <button type="button" className="ui-button ui-button-sm me-auto" onClick={() => setAll(true)}>{t("studio.newBot.more")}</button>}
      <button type="button" className="ui-button ui-button-sm ui-button-primary" disabled={busy || failed || noPeople || !born || !models || !name.trim()} onClick={() => void create()}>{t("newBot.create")}</button>
    </>,
  }]} />;
}
