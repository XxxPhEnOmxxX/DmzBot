// Settings → Groups in server mode: the tree everyone reads, and the group that opens in the same page. What a person may
// change comes from the server's answer (`structure`, `manages`), which also refuses the rest.
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, Plus } from "lucide-react";

import { GroupLinks } from "@/components/agent-links/GroupLinks";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DataList, type DataListRow } from "@/components/DataList";
import { Select } from "@/components/Select";
import { Segmented, SettingsEmptyRow, SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { TextField } from "@/components/TextField";
import { t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";
import { finishGroupRequest, useGroupRequest, type GroupRequest } from "@/lib/open-group";
import { useOrgChanges } from "@/lib/org-events";
import { archiveUnit, changeUnit, createUnit, loadGroupGains, loadOrg, orgErrorText, removePerson, setPerson, setReach, type UnitDraft } from "@/lib/org-api";
import type { OrgReach, OrgRole, OrgUnitView, OrgView } from "../../shared/org";
import { GroupBots, GroupCoordinator } from "./BotGroups";
import { GroupAssembly } from "./GroupAssembly";
import { GroupBotSettings } from "./GroupBotSettings";
import { GroupComputer } from "./GroupComputer";
import { GroupContext } from "./GroupContext";
import { GroupMemory } from "./GroupMemory";
import { GroupPause } from "./GroupPause";
import { GroupResources } from "./GroupResources";
import { GroupSkills } from "./GroupSkills";
import { GroupTemplate } from "./GroupTemplate";
import { GroupDefaults } from "./GroupDefaults";
import { OpenRoom } from "./GroupRoom";
import { UngroupedBots } from "./UngroupedBots";
import type { Result } from "./identity-api";

/** The `open` value for a group that does not exist yet. */
const NEW = "new";
const button = "ui-button ui-button-md rounded-full";

const keys = (draft: UnitDraft) => Object.keys(draft) as Array<keyof UnitDraft>;
/** As the server stores a name or label: trimmed, composed. */
const same = (a: unknown, b: unknown) => (typeof a === "string" && typeof b === "string" ? a.trim().normalize("NFC") === b.trim().normalize("NFC") : a === b);

/** Parents before their children, siblings by name. */
function inTreeOrder(units: readonly OrgUnitView[], parentId: string | null = null): OrgUnitView[] {
  return units.filter((unit) => unit.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((unit) => [unit, ...inTreeOrder(units, unit.id)]);
}

const below = (units: readonly OrgUnitView[], id: string): Set<string> => new Set([id, ...inTreeOrder(units, id).map((unit) => unit.id)]);

/** Brings a block of the group into view, with the keyboard on its first control. */
function goToBlock(block: GroupRequest["block"]) {
  const at = document.querySelector<HTMLElement>(`[data-settings-block="${block}"]`);
  at?.scrollIntoView?.({ block: "center" });
  at?.querySelector<HTMLElement>("select, button")?.focus({ preventScroll: true });
}

export function GroupsPage() {
  const [seen, setSeen] = useState<OrgView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  // Their routes are for whoever manages bots, and so is the block.
  const managesBots = useCan("bots.manage") === true;
  const load = useCallback(async () => {
    setFailed(null);
    const result = await loadOrg();
    if (result.ok) setSeen(result.data); else setFailed(orgErrorText(result.refusal));
  }, []);
  useEffect(() => { void load(); }, [load]);
  useOrgChanges(() => void load());

  const wanted = useGroupRequest(), landed = useRef<GroupRequest | null>(null);
  useEffect(() => { if (wanted) setOpen(wanted.unit); }, [wanted]);
  // Once the group is on the page.
  useEffect(() => {
    if (!wanted || landed.current === wanted || open !== wanted.unit || !seen) return;
    landed.current = wanted;
    goToBlock(wanted.block);
    finishGroupRequest(wanted);
  }, [wanted, open, seen]);

  const opened = seen?.units.find((unit) => unit.id === open);
  if (seen && (opened || (open === NEW && seen.structure))) {
    return <Group key={open} view={seen} unit={opened} onBack={() => setOpen(null)} onChanged={load} onGone={async () => { setOpen(null); await load(); }} />;
  }

  const nameOf = new Map(seen?.units.map((unit) => [unit.id, unit.name]));
  const rows: DataListRow[] | undefined = seen ? inTreeOrder(seen.units).map((unit) => ({
    id: unit.id,
    title: unit.name,
    meta: [
      unit.assembling ? t("studio.state.assembling") : "",
      unit.label,
      unit.parentId ? t("org.inside", { name: nameOf.get(unit.parentId) ?? "" }) : "",
      unit.people ? t(unit.people.length === 1 ? "org.people.one" : "org.people.other", { count: unit.people.length }) : "",
    ].filter(Boolean).join(" · "),
    onOpen: () => setOpen(unit.id),
  })) : undefined;
  return <>
    <SettingsGroup block="groups" actions={seen?.structure && (
      <button type="button" className={`${button} ui-button-primary`} onClick={() => setOpen(NEW)}>
        <Plus size={16} aria-hidden="true" />{t("org.new")}
      </button>)}>
      <SettingsRows>
        {!failed && <DataList flush label={t("settings.page.groups")} rows={rows} loading={!seen} empty={t("org.none")} />}
        {failed && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <p role="alert" className="text-[13px] text-danger">{failed}</p>
            <button type="button" className={button} onClick={() => void load()}>{t("common.tryAgain")}</button>
          </div>
        )}
      </SettingsRows>
    </SettingsGroup>
    {seen?.structure && seen.units.length > 0 && <ReachSetting reach={seen.reach} onChanged={load} />}
    {managesBots && <UngroupedBots />}
  </>;
}

/** What bots of different groups may do, the installation's one setting about them. */
function ReachSetting({ reach, onChanged }: { reach: OrgReach; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choose = async (next: OrgReach) => {
    setBusy(true);
    setError(null);
    const result = await setReach(next);
    if (result.ok) await onChanged(); else setError(orgErrorText(result.refusal));
    setBusy(false);
  };
  return (
    <SettingsGroup block="group-reach" footnote={t("org.reachHint")}>
      {error && <p role="alert" className="px-4 text-[13px] text-danger">{error}</p>}
      <SettingsRows>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <span className="text-[13px] text-ink">{t("org.reach")}</span>
          <Select aria-label={t("org.reach")} value={reach} disabled={busy} onChange={(event) => void choose(event.target.value as OrgReach)}>
            <option value="open">{t("org.reach.open")}</option>
            <option value="coordinators">{t("org.reach.coordinators")}</option>
            <option value="closed">{t("org.reach.closed")}</option>
          </Select>
        </div>
      </SettingsRows>
    </SettingsGroup>
  );
}

function Group({ view, unit, onBack, onChanged, onGone }: {
  view: OrgView;
  /** Undefined: a new group. */
  unit: OrgUnitView | undefined;
  onBack: () => void;
  onChanged: () => Promise<void>;
  onGone: () => Promise<void>;
}) {
  const saved: UnitDraft = { name: unit?.name ?? "", label: unit?.label ?? "", parentId: unit?.parentId ?? null, defaultLevel: unit?.defaultLevel ?? "chat" };
  const [draft, setDraft] = useState(saved);
  const [base, setBase] = useState(saved);
  const [overtaken, setOvertaken] = useState(false);
  // A newer group arrived: a field nobody touched follows it, one being typed stays, and the page says so.
  if (keys(saved).some((key) => saved[key] !== base[key])) {
    const next = { ...draft };
    for (const key of keys(saved)) {
      if (same(draft[key], base[key])) Object.assign(next, { [key]: saved[key] });
      else if (!same(base[key], saved[key]) && !same(draft[key], saved[key])) setOvertaken(true);
    }
    setBase(saved);
    setDraft(next);
  }
  const [adding, setAdding] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** What the group's bots would get by the move being saved; asked about before it is. */
  const [gaining, setGaining] = useState<{ gains: string[]; hidden: boolean } | null>(null);
  const changed = keys(saved).some((key) => saved[key] !== draft[key]);
  const run = async (send: () => Promise<Result<unknown>>, after = onChanged) => {
    setBusy(true);
    setError(null);
    const result = await send();
    setBusy(false);
    if (!result.ok) return setError(orgErrorText(result.refusal));
    await after();
  };
  const save = () => run(() => (unit ? changeUnit(unit.id, draft) : createUnit(draft)), unit ? onChanged : onGone);
  const submit = async () => {
    if (!unit || !draft.parentId || draft.parentId === saved.parentId) return save();
    setBusy(true);
    setError(null);
    const result = await loadGroupGains(unit.id, draft.parentId);
    setBusy(false);
    // A question that could not name what the move brings is not asked, and nothing moves.
    if (!result.ok) return setError(orgErrorText(result.refusal));
    if (result.data.gains.length || result.data.hidden) setGaining(result.data); else await save();
  };
  const away = unit ? below(view.units, unit.id) : new Set<string>();
  const people = unit?.people;
  const inside = new Set(people?.map((person) => person.id));
  const free = view.candidates?.filter((person) => !inside.has(person.id)) ?? [];
  const roles: Array<{ value: OrgRole; label: string }> = [{ value: "member", label: t("org.role.member") }, { value: "responsible", label: t("org.role.responsible") }];
  const rows: DataListRow[] | undefined = people?.map((person) => ({
    id: person.id,
    title: person.name,
    meta: [view.structure ? "" : t(`org.role.${person.role}`), person.active ? "" : t("org.personOff")].filter(Boolean).join(" · "),
    actions: unit!.manages && <>
      {view.structure && (
        <Select size="sm" aria-label={t("org.roleOf", { name: person.name })} value={person.role} disabled={busy}
          onChange={(event) => void run(() => setPerson(unit!.id, person.id, event.target.value as OrgRole))}>
          {roles.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
        </Select>
      )}
      {(view.structure || person.role === "member") && (
        <button type="button" className={button} disabled={busy} onClick={() => void run(() => removePerson(unit!.id, person.id))}>
          {t("org.remove", { name: person.name })}
        </button>
      )}
    </>,
  }));

  return <>
    <div className="flex flex-col gap-2 px-4">
      <button type="button" className="flex min-h-11 w-fit cursor-pointer items-center gap-1 text-[13px] text-ink-secondary hover:text-ink sm:min-h-7" onClick={onBack}>
        <ChevronLeft size={14} aria-hidden="true" className="rtl:-scale-x-100" />{t("org.back")}
      </button>
      <h3 dir="auto" className="break-words text-[14px] font-semibold text-ink">{unit ? unit.name : t("org.new")}</h3>
    </div>
    {error && <p role="alert" className="px-4 text-[13px] text-danger">{error}</p>}
    {overtaken && changed && <p role="status" className="px-4 text-[13px] text-warning">{t("org.newerVersion")}</p>}
    {unit?.room && <OpenRoom unitId={unit.id} />}
    {unit?.manages && <GroupAssembly key={`assembly-${unit.id}`} view={view} unit={unit} onGo={goToBlock} />}

    {view.structure && (
      <SettingsGroup block="group">
        <SettingsRows>
          <form className="flex flex-col gap-3 px-4 py-3" onSubmit={(event) => {
            event.preventDefault();
            if (!draft.name.trim() || busy) return;
            void submit();
          }}>
            <TextField label={t("org.name")} value={draft.name} onChange={(name) => setDraft({ ...draft, name })} maxLength={80} required />
            <TextField label={t("org.label")} help={t("org.labelHelp")} value={draft.label} onChange={(label) => setDraft({ ...draft, label })} maxLength={40} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] text-ink">{t("org.parent")}</span>
              <Select aria-label={t("org.parent")} value={draft.parentId ?? ""} onChange={(event) => setDraft({ ...draft, parentId: event.target.value || null })}>
                <option value="">{t("org.top")}</option>
                {inTreeOrder(view.units).filter((other) => !away.has(other.id)).map((other) => <option key={other.id} value={other.id}>{other.name}</option>)}
              </Select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] text-ink">{t("org.defaultLevel")}</span>
              <Segmented label={t("org.defaultLevel")} value={draft.defaultLevel} onChange={(defaultLevel) => setDraft({ ...draft, defaultLevel })}
                options={[{ value: "view", label: t("org.level.view") }, { value: "chat", label: t("org.level.chat") }]} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className={`${button} ui-button-primary`} disabled={busy || !draft.name.trim() || (unit !== undefined && !changed)}>
                {unit ? t("common.save") : t("org.create")}
              </button>
              {unit && <button type="button" className={`${button} text-danger`} disabled={busy} onClick={() => setAsking(true)}>{t("org.archive")}</button>}
            </div>
          </form>
        </SettingsRows>
      </SettingsGroup>
    )}

    {unit && (
      <SettingsGroup label={t("org.peopleTitle")} block="group-people"
        footnote={unit.manages && unit.defaultLevel === "chat" ? t("org.chatWarning") : undefined}>
        <SettingsRows>
          {people
            ? <DataList flush label={t("org.peopleTitle")} rows={rows} empty={t("org.nobody")} />
            : <SettingsEmptyRow>{t("org.hidden")}</SettingsEmptyRow>}
          {unit.manages && free.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 px-4 py-3">
              <Select aria-label={t("org.addPerson")} value={adding} onChange={(event) => setAdding(event.target.value)}>
                <option value="">{t("org.addPerson")}</option>
                {free.map((person) => <option key={person.id} value={person.id}>{`${person.name} (${person.email})`}</option>)}
              </Select>
              <button type="button" className={button} disabled={busy || !adding}
                onClick={() => void run(() => setPerson(unit.id, adding, "member"), async () => { setAdding(""); await onChanged(); })}>
                {t("org.add")}
              </button>
            </div>
          )}
        </SettingsRows>
      </SettingsGroup>
    )}

    {unit && <GroupBots view={view} unit={unit} onChanged={onChanged} />}

    {unit && <GroupCoordinator view={view} unit={unit} onChanged={onChanged} />}
    {unit?.manages && <GroupLinks key={`links-${unit.id}`} unitId={unit.id} units={view.units} />}

    {unit && <GroupResources key={`resources-${unit.id}`} units={view.units} unit={unit} />}

    {unit?.manages && <GroupContext key={unit.id} unitId={unit.id} />}
    {unit?.manages && <GroupPause key={`pause-${unit.id}`} unitId={unit.id} />}
    {unit?.manages && <GroupMemory key={`memory-${unit.id}`} unitId={unit.id} name={unit.name} />}
    {unit?.manages && <GroupComputer key={`computer-${unit.id}`} unitId={unit.id} />}
    {unit?.manages && <GroupSkills key={`skills-${unit.id}`} unitId={unit.id} />}
    {unit?.manages && <GroupTemplate key={`template-${unit.id}`} unitId={unit.id} name={unit.name} />}
    {unit?.manages && <GroupDefaults key={`defaults-${unit.id}`} unitId={unit.id} />}
    {unit?.manages && <GroupBotSettings key={`bot-settings-${unit.id}`} unitId={unit.id} name={unit.name} />}

    <ConfirmDialog open={gaining !== null} tone="neutral"
      title={t("org.move.title", { group: unit?.name ?? "", parent: view.units.find((one) => one.id === draft.parentId)?.name ?? "" })}
      body={<>
        {!!gaining?.gains.length && <span className="block break-words">{t("org.move.gains", { resources: gaining.gains.join(", ") })}</span>}
        {gaining?.hidden && <span className="block">{t("org.move.hidden")}</span>}
      </>} confirmLabel={t("org.move.confirm")}
      onCancel={() => setGaining(null)} onConfirm={() => { setGaining(null); void save(); }} />
    <ConfirmDialog open={asking} title={t("org.archiveTitle", { name: unit?.name ?? "" })} body={t("org.archiveBody")} confirmLabel={t("org.archive")}
      onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); void run(() => archiveUnit(unit!.id), onGone); }} />
  </>;
}
