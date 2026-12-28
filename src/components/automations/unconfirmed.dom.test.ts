// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ you: true, refuses: false, calls: [] as { path: string; body: unknown }[] }));
vi.mock("@/state/store", () => ({
  api: async (path: string, init: { method?: string; body?: string } = {}) => {
    if (init.method !== "POST") return path.endsWith("/mandate") ? { responsible: { name: "Ana", you: server.you } } : { pendings: [], events: [] };
    server.calls.push({ path, body: JSON.parse(init.body!) });
    if (server.refuses) throw new Error("This automation changed since you opened it.");
    return { ok: true };
  },
}));
import { UnconfirmedNotice } from "./UnconfirmedNotice";

let root: Root;
const confirmed = vi.fn();
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.assign(server, { you: true, refuses: false, calls: [] });
  confirmed.mockReset();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const show = () => act(async () => root.render(createElement(UnconfirmedNotice, { id: "r1", seen: 7, onConfirmed: confirmed })));
const button = () => document.querySelector("button");

it("says it runs with the cut and takes its author's yes for the version shown", async () => {
  await show();
  expect(document.body.textContent).toContain("without your administrative permissions");
  await act(async () => button()!.click());
  expect(server.calls).toEqual([{ path: "/api/automations/r1/confirm", body: { seen: 7 } }]);
  expect(confirmed).toHaveBeenCalledOnce();
});

it("shows why the yes was not taken", async () => {
  server.refuses = true;
  await show();
  await act(async () => button()!.click());
  expect(document.querySelector("[role=alert]")!.textContent).toContain("changed since you opened it");
  expect(confirmed).not.toHaveBeenCalled();
});

it("tells anyone else who has to confirm it, with no button", async () => {
  server.you = false;
  await show();
  expect(document.body.textContent).toContain("Ana");
  expect(button()).toBeNull();
});
