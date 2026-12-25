// Which releases to a group reach a bot (ADR 0025; 2026-12-13-12 F8): those of its group and of every group above it.

/** The group and those above it. None for no group, or where any of them is missing or archived: that releases nothing. */
export function unitLine(units: ReadonlyMap<string, { parentId: string | null; archived: boolean }>, unitId: string | null | undefined): string[] {
  const line: string[] = [];
  for (let at = unitId ?? null; at !== null; at = units.get(at)!.parentId) {
    const unit = units.get(at);
    if (!unit || unit.archived || line.includes(at)) return [];
    line.push(at);
  }
  return line;
}
