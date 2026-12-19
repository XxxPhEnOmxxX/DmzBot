// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Group } from "@/state/store";

const api = vi.fn(async (..._args: unknown[]) => ({}));
vi.mock("@/state/store", () => ({ api }));
const { RoomWorkingFolder } = await import("./RoomWorkingFolder");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const group = { id: "g1", cwd: "/work/old" } as Group;

beforeEach(() => {
  api.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it("no navegador a pasta é um campo de texto e salva pela API", async () => {
  await act(async () => { root.render(createElement(RoomWorkingFolder, { group })); });
  expect(host.querySelector("[data-room-working-folder] button:not([type=submit])")).toBeNull();
  const input = host.querySelector("input") as HTMLInputElement;
  expect(input.value).toBe("/work/old");
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => { setValue.call(input, " /work/new "); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => { (host.querySelector("form") as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  expect(api).toHaveBeenCalledWith("/api/groups/g1", { method: "PATCH", body: JSON.stringify({ cwd: "/work/new" }) });
});
