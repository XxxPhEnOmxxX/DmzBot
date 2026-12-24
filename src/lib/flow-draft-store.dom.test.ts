// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";

import { clearDrafts, hearSignOut, readDraft, saveDraft } from "./flow-draft-store";

it("keeps no draft in a tab left open when another one signs out", () => {
  const keep = () => saveDraft("p_ada", "ch_1", [[{ remove: "in" }]]), told: [string, string][] = [];
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation((key, value) => { told.push([key, value]); });
  clearDrafts();
  write.mockRestore();
  expect(localStorage).toHaveLength(0);
  expect(keep(), "a draft saved or discarded elsewhere ends nothing").toBe(true);
  localStorage.clear();
  const deaf = hearSignOut();
  // What a browser tells every other tab.
  for (const [key, newValue] of told) window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
  deaf();
  expect(keep()).toBe(false);
  expect(readDraft("p_ada", "ch_1")).toEqual([]);
});
