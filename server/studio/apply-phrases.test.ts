import { expect, it } from "vitest";
import { z } from "zod";

import { temporaryIdentity } from "../identity/test-fixtures.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createStudioOperations, type FamilyOutcome } from "./apply.ts";
import { createChanges } from "./changes.ts";
import type { StudioViewer } from "./structure.ts";

it("shows the phrases of a change, and a yes to some is no yes to others", async () => {
  const { db, close } = temporaryIdentity();
  let phrases: FamilyOutcome["phrases"], ran = 0;
  const outcome = (): FamilyOutcome => ({ lines: ["It goes on."], shown: [], confirm: true, gains: [], losses: [], hidden: false, undoable: false, undo: [], kept: [], ...(phrases ? { phrases } : {}) });
  const service = createStudioOperations({
    families: [{ name: "arrange", operations: { go: { paths: ["screen"], input: z.object({ op: z.literal("go") }), touches: () => [] } }, valueOf: () => null, rehearse: outcome, run(_viewer, _asked, { expect: holds }) { holds(outcome()); ran++; } }],
    changes: createChanges(db), version: () => 1, personId: (key) => key, nodeName: () => null, asNow: (who) => who,
  });
  const viewer = { person: "ana", auth: {} as RequestAuth } as StudioViewer;
  const seen = async () => service.preview(viewer, [{ op: "go" }]);
  const none = await seen();
  phrases = [{ key: "eventChannel.card.case.connect", values: { who: "Ana" } }];
  const first = await seen();
  phrases = [{ key: "eventChannel.card.case.connect", values: { who: "Bia" } }];
  expect(none).not.toHaveProperty("phrases");
  expect(first.phrases).toEqual([{ key: "eventChannel.card.case.connect", values: { who: "Ana" } }]);
  expect(new Set([none.mark, first.mark, (await seen()).mark]).size).toBe(3);
  for (const { mark } of [none, first]) await expect(service.apply(viewer, [{ op: "go" }], mark)).rejects.toMatchObject({ code: "changed", preview: { phrases } });
  expect(ran).toBe(0);
  await service.apply(viewer, [{ op: "go" }], (await seen()).mark);
  expect(ran).toBe(1);
  close();
});
