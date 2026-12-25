// The group a channel belongs to (ADR 0014): written by the edit, kept with each revision, left out of its file.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { CHANNELS_DB_FILE } from "./db.ts";
import { approvalCases } from "./diff.ts";
import { applyEdits } from "./edits.ts";
import { openEventChannels } from "./store.ts";
import { exportFlow, importedContent } from "./transfer.ts";

const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const content = { flow, slots: {}, log: true };
const cleanup: (() => unknown)[] = [];
afterEach(() => { for (const undo of cleanup.splice(0).toReversed()) undo(); });
function folder() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-owner-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

it("is set and taken back by the channel edit, and a slot takes a group", () => {
  const owned = applyEdits(content, [{ channel: { unit: "u_desk" } }, { slot: "north-team", to: { unit: "u_desk" } }]);
  expect(owned).toMatchObject({ ok: true, unit: "u_desk", slots: { "north-team": { unit: "u_desk" } } });
  expect(applyEdits({ ...content, unit: "u_desk" }, [{ channel: { name: "Other" } }])).toMatchObject({ ok: true, unit: "u_desk" });
  const back = applyEdits({ ...content, unit: "u_desk" }, [{ channel: { unit: null } }]);
  expect(back.ok && "unit" in back).toBe(false);
  expect(applyEdits(content, [{ slot: "north-team", to: { unit: "u_desk", team: "sales" } }])).toMatchObject({ ok: false });
});

it("is kept with each revision, and a file written before groups opens with nothing lost", () => {
  const dir = folder(), first = openEventChannels(dir);
  const { id } = first.create({ ...content, slots: { "north-team": { team: "sales" } }, by: "p_author" });
  first.close();
  // As the file was before: no column for the group.
  const db = new DatabaseSync(join(dir, CHANNELS_DB_FILE));
  db.exec("ALTER TABLE revisions DROP COLUMN unit");
  db.close();

  const again = openEventChannels(dir);
  cleanup.push(() => again.close());
  expect(again.get(id)).toMatchObject({ revision: 1, slots: { "north-team": { team: "sales" } } });
  expect(again.get(id)!.unit).toBeUndefined();
  again.revise(id, 1, { ...content, unit: "u_desk", by: "p_author" });
  expect(again.get(id)).toMatchObject({ unit: "u_desk" });
  expect([again.contentAt(id, 1)!.unit, again.contentAt(id, 2)!.unit]).toEqual([undefined, "u_desk"]);
});

it("does not travel in the flow's file, and importing a file keeps the channel's own", () => {
  const file = exportFlow(flow);
  expect(file.ok && file.text).not.toContain("u_desk");
  expect(importedContent({ ...content, unit: "u_desk" }, flow)).toMatchObject({ unit: "u_desk" });
  expect("unit" in importedContent(content, flow)).toBe(false);
});

it("asks the same yes as moving a destination once the channel is connected", () => {
  const now = { ...content, connected: true };
  expect(approvalCases(now, { to: { ...now, unit: "u_desk" } })).toEqual([{ case: "destination", option: "unit" }]);
  expect(approvalCases({ ...now, unit: "u_desk" }, { to: now })).toEqual([{ case: "destination", option: "unit" }]);
  expect(approvalCases({ ...now, connected: false }, { to: { ...now, unit: "u_desk", connected: false } })).toEqual([]);
});
