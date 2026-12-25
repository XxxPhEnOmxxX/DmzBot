// What of the company was released to a group (ADR 0025), on the group's page: its own and what comes from the groups
// above. Only who manages connections reads it, and nobody else is told that there is any.
import { DataList } from "@/components/DataList";
import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { t } from "@/lib/i18n";
import { useResourceGrants } from "@/lib/resource-grants";
import { useCan } from "@/lib/use-permission";
import type { OrgUnitView } from "../../shared/org";

export function GroupResources({ units, unit }: { units: readonly OrgUnitView[]; unit: OrgUnitView }) {
  const connects = useCan("connectors.manage") === true;
  const { grants, error } = useResourceGrants(connects);
  if (!connects) return null;
  const line: OrgUnitView[] = [];
  for (let at: OrgUnitView | undefined = unit; at && !line.includes(at); at = units.find((one) => one.id === at!.parentId)) line.push(at);
  const rows = grants && line.flatMap((group) => Object.entries(grants)
    .filter(([, state]) => state.groups?.includes(group.id))
    .map(([resource]) => ({
      id: `${group.id} ${resource}`,
      title: resource.slice(resource.indexOf(":") + 1),
      meta: [t(resource.startsWith("app:") ? "org.resources.app" : "org.resources.server"), group === unit ? "" : t("org.resources.from", { group: group.name })].filter(Boolean).join(" · "),
    })));
  return (
    <SettingsGroup label={t("org.resources.title")} block="group-resources" footnote={t("org.resources.hint")}>
      <SettingsRows>
        {error && <p role="alert" className="px-4 py-3 text-[13px] text-danger">{t("release.loadError")}</p>}
        {!error && <DataList flush label={t("org.resources.title")} rows={rows ?? undefined} loading={!rows} empty={t("org.resources.none")} />}
      </SettingsRows>
    </SettingsGroup>
  );
}
