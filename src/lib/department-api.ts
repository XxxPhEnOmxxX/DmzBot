import type { DepartmentCoordination, DepartmentMetaSnapshot } from "../../shared/departments";
import { api } from "../state/api";
import type { Group } from "../state/store";

export async function fetchDepartmentMeta(): Promise<DepartmentMetaSnapshot> {
  return api<DepartmentMetaSnapshot>("/api/sidebar-sections/meta");
}

export async function saveDepartmentCoordination(
  coordination: DepartmentCoordination,
): Promise<{ coordination: DepartmentCoordination; departmentMeta: DepartmentMetaSnapshot }> {
  return api("/api/sidebar-sections/coordination", {
    method: "PUT",
    body: JSON.stringify(coordination),
  });
}

export async function ensureDefaultGroup(
  target: { kind: "team" } | { kind: "department"; section: string } | { kind: "unit"; unitId: string },
): Promise<{ group: Group; created: boolean }> {
  return api("/api/groups/default", {
    method: "POST",
    body: JSON.stringify(target),
  });
}

export async function createCrossDepartmentRoom(input: {
  sections: string[];
  botIds?: string[];
  name?: string;
  bulletin?: string;
}): Promise<{ group: Group }> {
  return api("/api/groups/cross-department", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
