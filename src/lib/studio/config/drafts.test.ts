import { expect, it, vi } from "vitest";

import { createDrafts } from "./drafts";
import { createOpenNodes } from "./open-nodes";

it("keeps what was typed by bot and field, whatever opens or closes meanwhile", () => {
  const drafts = createDrafts(), open = createOpenNodes();
  open.open("bot:a", "memory");
  drafts.set("bot:a", "memory/MEMORY.md", { text: "Prazo: cinco dias", base: "hash-1" });
  drafts.set("bot:b", "memory/MEMORY.md", { text: "Outro" });
  open.open("bot:a", "tools");
  open.keep(() => false);
  expect(drafts.get("bot:a", "memory/MEMORY.md")).toEqual({ text: "Prazo: cinco dias", base: "hash-1" });
  expect(drafts.get("bot:b", "memory/MEMORY.md")).toEqual({ text: "Outro" });
  expect(drafts.get("bot:a", "soul")).toBeNull();
});

it("keeps an emptied text as a draft, and forgets one that is cleared", () => {
  const drafts = createDrafts();
  drafts.set("bot:a", "soul", { text: "" });
  expect(drafts.get("bot:a", "soul")).toEqual({ text: "" });
  drafts.clear("bot:a", "soul");
  expect(drafts.get("bot:a", "soul")).toBeNull();
});

it("says which fields of a bot wait, and whether any does", () => {
  const drafts = createDrafts();
  expect([drafts.any(), drafts.fields("bot:a")]).toEqual([false, []]);
  drafts.set("bot:a", "soul", { text: "um" });
  drafts.set("bot:a", "description", { text: "dois" });
  expect([drafts.any(), drafts.fields("bot:a"), drafts.fields("bot:b")]).toEqual([true, ["soul", "description"], []]);
  drafts.clear("bot:a", "soul");
  drafts.clear("bot:a", "description");
  expect([drafts.any(), drafts.fields("bot:a")]).toEqual([false, []]);
});

it("gives the same list of fields while it does not change, for whoever draws from it", () => {
  const drafts = createDrafts();
  drafts.set("bot:a", "soul", { text: "um" });
  const before = drafts.fields("bot:a");
  drafts.set("bot:a", "soul", { text: "um dois" });
  expect(drafts.fields("bot:a")).toBe(before);
  expect(drafts.fields("bot:b")).toBe(drafts.fields("bot:c"));
});

it("tells whoever listens, until they leave", () => {
  const drafts = createDrafts(), heard = vi.fn(), leave = drafts.subscribe(heard);
  drafts.set("bot:a", "soul", { text: "um" });
  drafts.clear("bot:a", "soul");
  drafts.clear("bot:a", "soul");
  expect(heard).toHaveBeenCalledTimes(2);
  leave();
  drafts.set("bot:a", "soul", { text: "dois" });
  expect(heard).toHaveBeenCalledTimes(2);
});

it("leaves nothing in the browser's storage", () => {
  const setItem = vi.fn();
  for (const name of ["localStorage", "sessionStorage"]) vi.stubGlobal(name, { getItem: () => null, setItem, removeItem: vi.fn() });
  const drafts = createDrafts();
  drafts.set("bot:a", "soul", { text: "segredo" });
  drafts.clear("bot:a", "soul");
  expect(setItem).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
