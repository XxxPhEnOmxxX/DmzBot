import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, expect, it, vi } from "vitest";

vi.mock("@/state/store", () => ({
  api: vi.fn(() => new Promise(() => {})),
  useStore: () => ({ state: { config: null }, dispatch: vi.fn() }),
}));
vi.stubGlobal("window", {});
const { McpServersPanel } = await import("./McpServersPanel");

afterAll(() => vi.unstubAllGlobals());

// Server rendering runs no effect: this is the frame a person sees before the first load starts.
it("is born with Add MCP server off, so no click is lost when the first load starts", () => {
  const html = renderToStaticMarkup(createElement(() => McpServersPanel({ embedded: true })));
  const add = html.split("<button").find((part) => part.split("</button>")[0].endsWith(" Add MCP server"));
  expect(add).toBeDefined();
  expect(add!.slice(0, add!.indexOf(">"))).toContain('disabled=""');
});
