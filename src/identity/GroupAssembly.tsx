// A group still being put together (2026-12-27-88): what it lacks and its activation, shown first and undone from here.
// Only who manages the group is told of it; the server refuses everyone else.
import { AssemblyNote } from "@/components/studio/AssemblyNote";
import { FieldNotice } from "@/components/studio/open/FieldNotice";
import { InlinePreview } from "@/components/studio/open/InlinePreview";
import { useStudioChanges } from "@/components/studio/use-studio-changes";
import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { t } from "@/lib/i18n";
import type { GroupRequest } from "@/lib/open-group";
import { missingOf } from "../../shared/group-missing";
import type { OrgUnitView, OrgView } from "../../shared/org";
import { nodeId } from "../../shared/studio";

/** This page reads the groups by itself: nothing has to be held still. */
const hold = () => () => {};

export function GroupAssembly({ view, unit, onGo }: { view: OrgView; unit: OrgUnitView; onGo: (block: GroupRequest["block"]) => void }) {
  const { asking, notice, activate, apply, cancel, undo, dismiss } = useStudioChanges({ hold });
  if (!unit.assembling && !notice) return null;
  const missing = missingOf({
    bots: view.movable?.some((bot) => bot.unitId === unit.id) === true, coordinator: unit.coordinatorId !== undefined, resource: unit.work?.resource,
  }, true);
  return (
    <SettingsGroup label={t("studio.state.assembling")} block="group-assembly" footnote={unit.assembling && t("studio.assembly.hint")}>
      <SettingsRows>
        <div className="px-4 py-3">
          {unit.assembling && !asking && <button type="button" data-group-activate className="ui-button ui-button-md ui-button-primary rounded-full" disabled={notice?.sending} onClick={() => activate(nodeId("unit", unit.id), unit.name)}>{t("studio.assembly.activate")}</button>}
          {unit.assembling && !asking && <AssemblyNote missing={missing} onGo={onGo} />}
          {asking ? <InlinePreview title={t("studio.assembly.ask", { name: unit.name })} preview={asking.preview} error={asking.error} sending={asking.sending} applyLabel={t("studio.assembly.activate")} onApply={apply} onCancel={cancel} />
            : notice && <FieldNotice key={notice.key} text={notice.text} failed={notice.failed || notice.stays} sending={notice.sending} onUndo={notice.change === undefined ? undefined : undo} onDone={dismiss} />}
        </div>
      </SettingsRows>
    </SettingsGroup>
  );
}
