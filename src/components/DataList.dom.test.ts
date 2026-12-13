// @vitest-environment happy-dom
// DataList: rows of a title, meta and actions; a one-line empty state; space kept while loading.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";

import { DataList, type DataListProps } from "./DataList";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});
const render = (props: Partial<DataListProps>) => flushSync(() => root.render(createElement(DataList, { label: "People", ...props } as DataListProps)));

it("lists each row with its title, meta and actions, named by its label", () => {
  render({
    rows: [
      { id: "a", title: "Ada Lovelace", meta: "ada@example.test · Admin", actions: createElement("button", { type: "button" }, "End") },
      { id: "b", title: "Grace", meta: "grace@example.test" },
    ],
  });
  const list = host.querySelector("ul")!;
  expect(list.getAttribute("aria-label")).toBe("People");
  const rows = list.querySelectorAll("li");
  expect(rows.length).toBe(2);
  expect(rows[0].textContent).toContain("Ada Lovelace");
  expect(rows[0].textContent).toContain("ada@example.test · Admin");
  expect(rows[0].querySelector("button")!.textContent).toBe("End");
  expect(rows[1].querySelector("button")).toBeNull();
});

it("stacks a row into a block on a narrow screen, with the actions under the text", () => {
  render({ rows: [{ id: "a", title: "A", actions: createElement("button", { type: "button" }, "End") }] });
  const row = host.querySelector("li")!;
  expect(row.className).toContain("flex-col");
  expect(row.className).toMatch(/sm:flex-row|@\w+:flex-row/);
});

it("says what goes here in one line when it is empty", () => {
  render({ rows: [], empty: "No devices yet." });
  expect(host.querySelectorAll("li").length).toBe(0);
  const empty = host.querySelector("[data-data-list-empty]")!;
  expect(empty.textContent).toBe("No devices yet.");
});

it("keeps the space of its rows while it loads, and tells screen readers it is busy", () => {
  render({ rows: undefined, loading: true });
  expect(host.querySelector("ul")!.getAttribute("aria-busy")).toBe("true");
  expect(host.querySelectorAll("li[data-data-list-placeholder]").length).toBeGreaterThanOrEqual(2);
});

it("keeps a 60-character title and right-to-left text inside the row", () => {
  const long = "a".repeat(60) + "@example.test";
  render({ rows: [{ id: "a", title: long, meta: "مرحبا بك" }] });
  const title = host.querySelector("li [data-data-list-title]")!;
  expect(title.className).toContain("break-words");
  expect(title.getAttribute("dir")).toBe("auto");
  expect(title.textContent).toBe(long);
});

it("makes the whole row the button when it opens something, with its mark and its facts inside", () => {
  let opened = 0;
  render({ flush: true, rows: [{ id: "a", title: "Grace", meta: "grace@example.test", leading: "GH", columns: ["Member", "Locked"], onOpen: () => { opened += 1; } }] });
  const button = host.querySelector<HTMLButtonElement>("li > button[data-data-list-open]")!;
  expect(button.type).toBe("button");
  for (const text of ["GH", "Grace", "grace@example.test", "Member", "Locked"]) expect(button.textContent).toContain(text);
  expect(button.querySelector("p, div")).toBeNull();
  expect(button.className).toContain("px-4");
  button.click();
  expect(opened).toBe(1);
});

it("keeps the actions of a row that does not open under its facts, never inside another button", () => {
  render({ flush: true, rows: [{ id: "a", title: "A", leading: "A", columns: ["Member", "Invited"], actions: createElement("button", { type: "button" }, "Send again") }] });
  const row = host.querySelector("li")!;
  expect(row.querySelector("[data-data-list-open]")).toBeNull();
  expect(row.className).toContain("px-4");
  expect(row.querySelectorAll("button").length).toBe(1);
  expect(row.textContent).toContain("Invited");
});
