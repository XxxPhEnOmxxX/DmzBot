import { useCallback, useEffect, useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { storageSize } from "@/lib/storage-report";
import type { LocaleKey } from "@/locales";
import { api } from "@/state/api";
import { LoadFailed, Loading } from "../LoadFailed";
import { SettingsEmptyRow, SettingsGroup, SettingsRows } from "../SettingsPrimitives";

/** GET /api/server/disk; `level` is null before the server's first reading. */
type DiskAnswer = { level: "ok" | "warn" | "full"; freeBytes: number } | { level: null };

const MEANING: Record<"ok" | "warn" | "full", { key: LocaleKey; ink: string }> = {
  ok: { key: "settings.storage.disk.ok", ink: "text-ink-secondary" },
  warn: { key: "settings.storage.disk.warn", ink: "text-warning" },
  full: { key: "settings.storage.disk.full", ink: "text-danger" },
};

/** Settings → Storage: what the server does with new files given how full its disk is. The used size is the card's below;
 * the two readings count the blocks kept for root differently, so only the free space is repeated here. */
export function DiskStatus() {
  const [answer, setAnswer] = useState<DiskAnswer | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    api<DiskAnswer>("/api/server/disk").then(setAnswer, () => setFailed(true));
  }, []);
  useEffect(load, [load]);
  return (
    <SettingsGroup label={t("settings.storage.disk")} block="storage-disk">
      <SettingsRows>
        {failed ? <LoadFailed onRetry={load} className="px-4 py-3" />
          : !answer ? <div className="px-4 py-3"><Loading /></div>
          : !answer.level ? <SettingsEmptyRow>{t("settings.storage.disk.notRead")}</SettingsEmptyRow>
          : (
            <div data-disk-level={answer.level} className="flex min-h-11 flex-col gap-0.5 px-4 py-3 text-[13px] leading-[18px]">
              <p className="tabular-nums text-ink">{t("settings.storage.disk.free", { size: storageSize(answer.freeBytes) })}</p>
              <p className={cn(MEANING[answer.level].ink)}>{t(MEANING[answer.level].key)}</p>
            </div>
          )}
      </SettingsRows>
    </SettingsGroup>
  );
}
