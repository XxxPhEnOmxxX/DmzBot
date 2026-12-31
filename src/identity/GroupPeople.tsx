// Who is in a group and who answers for it, as the settings page and the group's node of the Studio both show it.
import { useState } from "react";

import { DataList, type DataListRow } from "@/components/DataList";
import { Select } from "@/components/Select";
import { SettingsEmptyRow, SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { t } from "@/lib/i18n";
import { removePerson, setPerson } from "@/lib/org-api";
import type { OrgRole, OrgUnitView, OrgView } from "../../shared/org";
import type { Result } from "./identity-api";

const button = "ui-button ui-button-md rounded-full";

export function GroupPeople({ view, unit, busy, run, onChanged }: {
  view: OrgView;
  unit: OrgUnitView;
  busy: boolean;
  run: (send: () => Promise<Result<unknown>>, after?: () => Promise<void>) => Promise<unknown>;
  onChanged: () => Promise<void>;
}) {
  const [adding, setAdding] = useState("");
  const people = unit.people;
  const inside = new Set(people?.map((person) => person.id));
  const free = view.candidates?.filter((person) => !inside.has(person.id)) ?? [];
  const roles: Array<{ value: OrgRole; label: string }> = [{ value: "member", label: t("org.role.member") }, { value: "responsible", label: t("org.role.responsible") }];
  const rows: DataListRow[] | undefined = people?.map((person) => ({
    id: person.id,
    title: person.name,
    meta: [view.structure ? "" : t(`org.role.${person.role}`), person.active ? "" : t("org.personOff")].filter(Boolean).join(" · "),
    actions: unit.manages && <>
      {view.structure && (
        <Select size="sm" aria-label={t("org.roleOf", { name: person.name })} value={person.role} disabled={busy}
          onChange={(event) => void run(() => setPerson(unit.id, person.id, event.target.value as OrgRole))}>
          {roles.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
        </Select>
      )}
      {(view.structure || person.role === "member") && (
        <button type="button" className={button} disabled={busy} onClick={() => void run(() => removePerson(unit.id, person.id))}>
          {t("org.remove", { name: person.name })}
        </button>
      )}
    </>,
  }));
  return (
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
  );
}
