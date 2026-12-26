// The group a list is narrowed to. Without groups to choose, or once the chosen one is gone, it is all of them.
import { useMemo, useState } from "react";

import { groupOptions, inGroup } from "@/lib/group-filter";
import { useOrgView } from "@/lib/use-org-view";
import type { OrgUnitView } from "../../shared/org";

const NONE: OrgUnitView[] = [];

export function useGroupFilter(bots: readonly { id: string; unitId?: string; hidden?: boolean }[]) {
  const units = useOrgView(bots.some((bot) => bot.unitId && !bot.hidden))?.units ?? NONE;
  const options = groupOptions(units, bots);
  const [asked, choose] = useState("all");
  const chosen = options.find((option) => option.id === asked);
  const id = chosen?.id;
  /** Whether a bot passes; absent while nothing is chosen. */
  const within = useMemo(() => (id === undefined ? undefined : (botId: string) => inGroup(units, bots.find((bot) => bot.id === botId), id)), [units, bots, id]);
  /** The chosen group no longer holds a shown bot: the list is back to all of them. */
  const gone = asked !== "all" && !chosen;
  return { options, value: id ?? "all", label: chosen?.label, choose, within, gone };
}
