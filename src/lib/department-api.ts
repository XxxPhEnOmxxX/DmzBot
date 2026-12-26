import { api } from "../state/api";
import type { Group } from "../state/store";

export async function ensureDefaultGroup(
  target: { kind: "team" } | { kind: "unit"; unitId: string },
): Promise<{ group: Group; created: boolean }> {
  return api("/api/groups/default", {
    method: "POST",
    body: JSON.stringify(target),
  });
}
