// A Chief's "also in charge of" grants are no longer read (2026-12-13-11, R6c): the coordinator of a parent group covers
// the groups below it. These names stay only until the field and its callers go.
import { AsyncLocalStorage } from "node:async_hooks";

import type { Store } from "./store.ts";

export interface DepartmentGrant { id: string; name: string; before: string[]; after: string[] }

export const departmentGrants = new AsyncLocalStorage<DepartmentGrant[]>();

export function grantNewDepartments(_store: Pick<Store, "sections" | "bots" | "bot" | "patchBot">, _added: readonly string[]): void {}
