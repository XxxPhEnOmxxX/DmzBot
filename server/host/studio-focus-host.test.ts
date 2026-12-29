import { expect, it, vi } from "vitest";

import { STUDIO_ROOT, type StudioView } from "../../shared/studio.ts";
import type { StudioViewer } from "../studio/structure.ts";
import { createStudioFocusHost } from "./studio-focus-host.ts";
import { pageMessage } from "./message-pages.ts";

const SEES: Record<string, string[]> = { ana: ["bot:till", "unit:pay"], rui: ["unit:pay"] };
let names: Record<string, string> = { "bot:till": "Caixa", "unit:pay": "Contas a pagar" };
const read = vi.fn((viewer: StudioViewer): StudioView => ({
  version: "v", root: STUDIO_ROOT, places: [], items: [], links: [], unavailable: [],
  nodes: SEES[viewer.person]!.map((id) => ({ id, kind: id.split(":")[0]!, name: names[id]!, can: [] })),
}));
const host = createStudioFocusHost({ read, viewer: (person) => (SEES[person] ? { person } as StudioViewer : null) });
const bot = (person?: string) => ({ id: "main", ...(person ? { defaultBot: { person } } : {}) }) as never;
const row = { id: "m", at: 1, role: "user", kind: "text", text: "pause it", studioFocus: ["bot:till", "unit:pay"] } as never;

it("is for the person's own main bot alone", () => {
  for (const other of [bot(), bot("rui")]) expect(host.accept("ana", other, { nodes: ["bot:till"] })).toMatchObject({ ok: false, status: 400 });
  expect(host.accept(null, bot("ana"), { nodes: ["bot:till"] })).toMatchObject({ ok: false, status: 400 });
  expect(host.accept("ana", bot("ana"), { nodes: "x" })).toMatchObject({ ok: false, status: 400 });
  expect(host.accept("ana", bot("ana"), undefined)).toBeNull();
});

it("keeps the ids the person sees and no name, and answers the same of one unseen and one that is not", () => {
  const taken = host.accept("rui", bot("rui"), { nodes: ["bot:till", "unit:pay"] });
  expect(taken).toEqual(host.accept("rui", bot("rui"), { nodes: ["bot:nowhere", "unit:pay"] }));
  expect(taken).toMatchObject({ ok: true, ids: ["unit:pay"] });
  expect(host.accept("rui", bot("rui"), { nodes: ["bot:till"] })).toEqual(host.accept("rui", bot("rui"), { nodes: ["bot:nowhere"] }));
  expect(host.accept("rui", bot("rui"), { nodes: ["bot:till"] })).toMatchObject({ ok: true, ids: [], block: "" });
});

it("is read again when the message runs, by the names and the sight of then", () => {
  names = { ...names, "bot:till": "Tesouraria" };
  expect(host.lead("ana", ["bot:till"])).toContain("Tesouraria");
  SEES.ana = ["unit:pay"];
  expect(host.lead("ana", ["bot:till"])).toBe("");
  expect(host.lead(undefined, ["bot:till"])).toBe("");
  expect(host.lead("gone", ["bot:till"])).toBe("");
  SEES.ana = ["bot:till", "unit:pay"];
});

it("labels each reader's copy with what they see, reading once, and never sends the ids", () => {
  expect(JSON.stringify(pageMessage(row))).not.toMatch(/studioFocus|till/);
  expect(host.label("rui", row)).toEqual({ id: "m", at: 1, role: "user", kind: "text", text: "pause it", studioNodes: [{ id: "unit:pay", kind: "unit", name: "Contas a pagar" }] });
  read.mockClear();
  const plain = { id: "n", role: "user", kind: "text", text: "hi" }, source = () => [row, plain] as never[];
  const seen = (person: string) => host.labelled(person, source(), [row, plain].map((one) => pageMessage(one as never)) as never) as Record<string, unknown>[];
  expect(seen("ana")[0]).toMatchObject({ id: "m", studioNodes: [{ id: "bot:till", kind: "bot", name: "Tesouraria" }, { id: "unit:pay" }] });
  expect(read).toHaveBeenCalledTimes(1);
  expect(seen("rui")[0]!.studioNodes).toEqual([{ id: "unit:pay", kind: "unit", name: "Contas a pagar" }]);
  SEES.rui = [];
  expect(seen("rui")[0]).not.toHaveProperty("studioNodes");
  read.mockClear();
  host.labelled("ana", [plain] as never, [plain] as never);
  expect(read).not.toHaveBeenCalled();
});
