// A group's node, open: what Settings → Groups says of it and changes, with the same reader of each block. Moving and
// archiving it stay where they are: by dragging on the map, and in the settings.
import { useState } from "react";
import { GroupContext } from "@/identity/GroupContext";
import { GroupCoordinator } from "@/identity/BotGroups";
import { GroupDefaults } from "@/identity/GroupDefaults";
import { GroupPeople } from "@/identity/GroupPeople";
import { t } from "@/lib/i18n";
import { same, useFollowedDraft } from "@/identity/use-followed-draft";
import { changeUnit, orgErrorText } from "@/lib/org-api";
import { useOrgRead } from "@/lib/use-org-view";
import type { Result } from "@/identity/identity-api";
import type { OrgUnitView, OrgView } from "../../../../shared/org";
import { parseNodeId, type StudioView } from "../../../../shared/studio";
import { AddChannel } from "../channels/AddChannel";
import { TextField } from "../../TextField";
import { Segmented } from "../../SettingsPrimitives";
import { LoadFailed, Loading } from "../../LoadFailed";
import { NodeModal } from "../open/NodeModal";
import { ResourceBotRows } from "./ResourceBotRows";

export function UnitOpen({ node, view: studio, hold, reload }: { node: string; view: StudioView; hold: () => () => void; reload: () => void }) {
  const { view, failed, again } = useOrgRead(), unit = view?.units.find((one) => one.id === parseNodeId(node)?.id);
  if (!view) return failed ? <LoadFailed onRetry={again} className="p-3" /> : <Loading className="p-3" />;
  return unit ? <>
    <Unit key={unit.id} view={view} unit={unit} hold={hold} reload={reload} />
    <AddChannel view={studio} node={node} hold={hold} reload={reload} />
  </> : null;
}

function Unit({ view, unit, hold, reload }: { view: OrgView; unit: OrgUnitView; hold: () => () => void; reload: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<"context" | "defaults" | null>(null);
  const changed = async () => { reload(); };
  const run = async (send: () => Promise<Result<unknown>>, after = changed) => {
    setBusy(true);
    setError(null);
    const result = await send();
    setBusy(false);
    if (!result.ok) return setError(orgErrorText(result.refusal));
    await after();
  };
  return <>
    {error && <p role="alert" className="px-3 pt-2 text-[13px] text-danger">{error}</p>}
    {view.structure && <NameForm unit={unit} busy={busy} save={(draft) => run(() => changeUnit(unit.id, { ...draft, parentId: unit.parentId }))} />}
    <GroupPeople view={view} unit={unit} busy={busy} run={run} onChanged={changed} />
    <GroupCoordinator view={view} unit={unit} onChanged={changed} />
    <ResourceBotRows view={view} unit={unit} hold={hold} reload={reload} />
    {unit.manages && <div className="flex flex-wrap gap-2 p-3">
      <button type="button" className="ui-button ui-button-sm" onClick={() => setModal("context")}>{t("team.instructions")}</button>
      <button type="button" className="ui-button ui-button-sm" onClick={() => setModal("defaults")}>{t("org.defaultsTitle")}</button>
    </div>}
    {modal && unit.manages && <NodeModal onClose={() => setModal(null)} steps={[{
      title: t(modal === "context" ? "team.instructions" : "org.defaultsTitle"),
      body: modal === "context" ? <GroupContext unitId={unit.id} /> : <GroupDefaults unitId={unit.id} />,
    }]} />}
  </>;
}

function NameForm({ unit, busy, save }: { unit: OrgUnitView; busy: boolean; save: (draft: { name: string; label: string; defaultLevel: OrgUnitView["defaultLevel"] }) => void }) {
  const saved = { name: unit.name, label: unit.label, defaultLevel: unit.defaultLevel };
  const { draft, setDraft, overtaken } = useFollowedDraft(saved);
  const changed = draft.defaultLevel !== saved.defaultLevel || !same(draft.name, saved.name) || !same(draft.label, saved.label);
  return <form className="flex flex-col gap-3 p-3" onSubmit={(event) => { event.preventDefault(); if (draft.name.trim() && !busy) save(draft); }}>
    {overtaken && changed && <p role="status" className="text-[13px] text-warning">{t("org.newerVersion")}</p>}
    <TextField label={t("org.name")} value={draft.name} onChange={(name) => setDraft({ ...draft, name })} maxLength={80} required />
    <TextField label={t("org.label")} help={t("org.labelHelp")} value={draft.label} onChange={(label) => setDraft({ ...draft, label })} maxLength={40} />
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-[13px] text-ink">{t("org.defaultLevel")}</span>
      <Segmented label={t("org.defaultLevel")} value={draft.defaultLevel} onChange={(defaultLevel) => setDraft({ ...draft, defaultLevel })}
        options={[{ value: "view", label: t("org.level.view") }, { value: "chat", label: t("org.level.chat") }]} />
    </div>
    <button type="submit" className="ui-button ui-button-sm ui-button-primary w-fit" disabled={busy || !changed || !draft.name.trim()}>{t("common.save")}</button>
  </form>;
}
