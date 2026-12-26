// Opening a group's room from its page (ADR 0014, item 3.1): the server makes it the first time and says who may.
import { useState } from "react";

import { ensureDefaultGroup } from "@/lib/department-api";
import { t } from "@/lib/i18n";
import { useStoreDispatch } from "@/state/store-select";

export function OpenRoom({ unitId }: { unitId: string }) {
  const dispatch = useStoreDispatch();
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      const { group } = await ensureDefaultGroup({ kind: "unit", unitId });
      dispatch({ type: "groupPatched", group });
      dispatch({ type: "select", id: group.id });
    } catch (error) {
      dispatch({ type: "error", message: error instanceof Error ? error.message : String(error) });
      setBusy(false);
    }
  };
  return <div className="flex flex-col items-start gap-1.5 px-4">
    <button type="button" className="ui-button ui-button-md rounded-full" disabled={busy} onClick={() => void open()}>{t("org.openRoom")}</button>
    <p className="text-[12px] text-ink-secondary">{t("org.openRoomHint")}</p>
  </div>;
}
