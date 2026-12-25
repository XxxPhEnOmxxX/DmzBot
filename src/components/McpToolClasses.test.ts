// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/store", () => ({ api: fixture.api }));

import { McpToolClasses } from "./McpToolClasses";

let host: HTMLDivElement;
let root: Root;
const settle = () => act(async () => { for (let turn = 0; turn < 8; turn += 1) await Promise.resolve(); });
const button = (label: string) => [...host.querySelectorAll("button")].find((element) => element.textContent?.trim() === label)!;
const click = async (label: string) => { await act(async () => button(label).click()); await settle(); };
const selects = () => [...host.querySelectorAll("select")];
const pick = async (select: HTMLSelectElement, value: string) => {
  await act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle();
};

beforeEach(async () => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  let rows = [{ tool: "lookup_order", counts: "read" }, { tool: "create_order", counts: "write" }];
  fixture.api.mockImplementation(async (path: string, options?: { method?: string; body?: string }) => {
    if (path.endsWith("/tools")) return { tools: rows };
    const { tool, class: cls } = JSON.parse(options!.body!) as { tool: string; class: string | null };
    rows = rows.map((row) => row.tool === tool ? (cls ? { tool, counts: cls, decided: true } : { tool, counts: "write" }) : row);
    return { ok: true };
  });
  await act(async () => root.render(createElement(McpToolClasses, { name: "shop" })));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); fixture.api.mockReset(); });

describe("how a server's tools count", () => {
  it("starts nothing until asked, then lists each tool with what it counts as", async () => {
    expect(fixture.api).not.toHaveBeenCalled();
    await click("Show tools");
    expect(fixture.api).toHaveBeenCalledWith("/api/mcp/servers/shop/tools", expect.objectContaining({ method: "POST" }));
    expect(host.textContent).toContain("lookup_order");
    expect(selects().map((select) => [select.value, select.selectedOptions[0]!.textContent])).toEqual([["", "Automatic (reads only)"], ["", "Automatic (changes something)"]]);
  });

  it("saves what the person picks, and goes back to automatic", async () => {
    await click("Show tools");
    await pick(selects()[1]!, "read");
    expect(fixture.api).toHaveBeenCalledWith("/api/mcp/servers/shop/tool-classes", { method: "PUT", body: JSON.stringify({ tool: "create_order", class: "read" }) });
    expect(selects()[1]!.value).toBe("read");
    await pick(selects()[1]!, "");
    expect(selects()[1]!.value).toBe("");
  });

  it("says why the tools couldn't be listed", async () => {
    fixture.api.mockRejectedValueOnce(new Error("The command did not start."));
    await click("Show tools");
    expect(host.querySelector("[role=alert]")!.textContent).toBe("The command did not start.");
  });
});
