// @vitest-environment happy-dom
// A change to a bot, for who audits and does not edit it (2026-12-28-04): the fields, and why there are no values.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";

import type { ActivityEntry } from "@/lib/activity";
import { ActivityRow } from "./ActivitySection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const entry: ActivityEntry = { type: "admin", at: "2026-12-28T09:00:00.000Z", who: "Ana", what: "bot", action: "bot.update", target: { kind: "bot", id: "b", name: "Cotador" }, changed: ["cwd"] };
const open = async (shown: ActivityEntry) => {
  await act(async () => root.render(createElement(ActivityRow, { entry: shown })));
  await act(async () => document.querySelector<HTMLElement>("[aria-expanded]")!.click());
  return document.body.textContent ?? "";
};
beforeEach(() => { root = createRoot(document.body.appendChild(document.createElement("div"))); });
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; });

it("says who sees the values, instead of showing empty ones", async () => {
  const said = await open({ ...entry, valuesHidden: true });
  expect(said).toContain("Changed: cwd");
  expect(said).toContain("Only people who can edit this bot see the values.");
  expect(said).not.toContain("Before");
});

it("shows them to who has them", async () => {
  const said = await open({ ...entry, before: { cwd: "/old" }, after: { cwd: "/new" } });
  expect(said).toContain("/old");
  expect(said).not.toContain("Only people");
});
