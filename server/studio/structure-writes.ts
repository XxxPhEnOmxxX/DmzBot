// What changes the structure without a preview: its older routes, an import and a new bot's group (2026-12-27-88). Each goes
// through the one executor (operations.ts) and leaves one line in `org_changes`, in the same transaction.
// Security: who may is asked there of the person as always; the yes is the screen's, which asks it before calling.
import type { OrgOperation } from "../../shared/org.ts";
import type { OrgHost } from "../host/org-host.ts";
import type { Changes, StoredOperation } from "./changes.ts";
import { GROUP_TOUCHES } from "./group-operations.ts";
import { createOperations, type OperationPath, type OrgBots, type Outcome, type PlannedOperation } from "./operations.ts";
import { touchedBy, type Touches } from "./touched.ts";

export interface StructureWritesDeps {
  org: OrgHost;
  bots: OrgBots;
  changes: Pick<Changes, "recordChange">;
  /** The id of who has this key. */
  personId(person: string): string;
}

export interface WriteOptions {
  via?: OperationPath;
  /** The bots made in this same act, which nobody had to manage before: it is one line that nothing undoes, since what
   * would undo it is taking them away. */
  born?: readonly string[];
}

export type StructureWrite = (person: string, operations: readonly PlannedOperation[], options?: WriteOptions) => Outcome;

export function createStructureWrites({ org, bots, changes, personId }: StructureWritesDeps): StructureWrite {
  const operations = createOperations({ org, bots });
  return (person, asked, { via = "screen", born } = {}) => operations.run(person, asked as readonly OrgOperation[], via, {
    ...(born ? { born: new Set(born) } : {}),
    record({ kept, undo, undoable }) {
      if (!kept.length) return;
      const back = !born && undoable && undo.length > 0;
      changes.recordChange({
        by: personId(person), via, operations: kept, undo: back ? undo as unknown as StoredOperation[] : null, orgVersion: org.version(),
        // What nothing undoes is never compared.
        touched: touchedBy(kept, (op) => (GROUP_TOUCHES as Record<string, Touches>)[op], back ? operations.valueOf : () => null),
      });
    },
  });
}
