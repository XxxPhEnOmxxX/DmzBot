// Arranging a node of the Studio (layout.ts), as a family of its operations. It asks no yes: it gives and takes nothing.
import { z } from "zod";

import { STUDIO_ROOT, type StudioView } from "../../shared/studio.ts";
import { serverLine } from "../server-lines.ts";
import type { FamilyOutcome, OperationFamily } from "./apply.ts";
import type { ArrangeRequest, Layout } from "./layout.ts";
import type { StudioViewer } from "./structure.ts";

const node = z.string().min(1).max(300);
export const arrangeSchema = z.object({ op: z.literal("arrange"), node, parent: node, after: node.nullable(), side: z.enum(["left", "right"]).optional() }).strict();

export interface ArrangeFamilyDeps {
  layout: Layout;
  /** The tree as this person reads it now. */
  tree(viewer: StudioViewer): Pick<StudioView, "nodes" | "places">;
  transaction<T>(work: () => T): T;
  language?(person: string): string | undefined;
}

/** The family, which also answers at once, for who can't wait (org-setup-requests.ts). */
export interface ArrangeFamily extends OperationFamily {
  rehearse(...args: Parameters<OperationFamily["rehearse"]>): FamilyOutcome;
  run(...args: Parameters<OperationFamily["run"]>): void;
}

export function arrangeFamily({ layout, tree, transaction, language }: ArrangeFamilyDeps): ArrangeFamily {
  /** `by` is said by who records the change; a rehearsal writes nothing. */
  const look = (viewer: StudioViewer, asked: ArrangeRequest) => {
    const { nodes, places } = tree(viewer);
    layout.check({ by: "", nodes, places }, asked);
    const name = (id: string) => nodes.find((one) => one.id === id)?.name ?? "";
    const arranged = new Set(nodes.filter((one) => one.can.some((can) => can.op === "arrange")).map((one) => one.id));
    const beside = layout.ordered(places, nodes).filter((place) => place.parent === asked.parent && arranged.has(place.node));
    const at = beside.findIndex((place) => place.node === asked.node);
    const operation = { op: "arrange", node: asked.node, parent: asked.parent, after: asked.after, ...(asked.side ? { side: asked.side } : {}) };
    const outcome: FamilyOutcome = {
      lines: [serverLine(language?.(viewer.person), "server.studio.arranged", { name: name(asked.node), parent: name(asked.parent) })], shown: [],
      undo: [{ op: "arrange", node: asked.node, parent: asked.parent, after: beside[at - 1]?.node ?? null, ...(asked.parent === STUDIO_ROOT ? { side: beside[at]?.side ?? null } : {}) }],
      confirm: false, undoable: true, kept: [operation], gains: [], losses: [], hidden: false,
    };
    return { nodes, places, outcome };
  };
  const one = (asked: readonly { op: string }[]) => asked[0] as unknown as ArrangeRequest;
  return {
    name: "arrange",
    operations: { arrange: { paths: ["screen", "bot"], input: arrangeSchema, alone: true, touches: ({ node: arranged }) => [`${arranged}.place`] } },
    valueOf: (key) => layout.placeOf(key.slice(0, -".place".length)),
    rehearse: (viewer, asked) => look(viewer, one(asked)).outcome,
    run(viewer, asked, { expect, record }, _via, by) {
      transaction(() => {
        const { nodes, places, outcome } = look(viewer, one(asked));
        expect(outcome);
        layout.arrange({ by, nodes, places }, one(asked));
        record(outcome);
      });
    },
  };
}
