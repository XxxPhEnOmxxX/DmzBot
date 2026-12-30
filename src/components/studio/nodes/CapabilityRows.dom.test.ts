// @vitest-environment happy-dom
// The Tools node reads the connections already in the reader's words, and still disconnects them by their ids.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { inWords } from "@/lib/studio/in-words";
import type { StudioView } from "../../../../shared/studio";

const changed = vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; return vi.fn(); });
vi.mock("../use-studio-changes", () => ({ useStudioChanges: () => ({ notice: null, change: changed, undo: () => {} }) }));
import { CapabilityRows } from "./CapabilityRows";

let host: HTMLDivElement, root: Root;
beforeEach(async () => {
  setLocale("en");
  const item = (id: string) => ({ id: `bot:led/capability/${id}`, holder: "bot:led", family: "capability", name: id, can: [{ op: "disconnect_bot", allowed: true }] });
  const view = inWords({ nodes: [], places: [], links: [], unavailable: [], items: [item("web"), item("dmzbot-docs")] } as unknown as StudioView);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(h(CapabilityRows, { bot: "led", node: "bot:led", view, hold: () => () => {} })));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); });

it("names each one and disconnects it by its id", async () => {
  expect([...host.querySelectorAll("[data-capability]")].map((one) => one.getAttribute("data-capability"))).toEqual(["memory", "conversations", "cards", "web", "dmzbot-docs"]);
  const row = host.querySelector('[data-capability="dmzbot-docs"]')!;
  expect(row.textContent).toContain("DmzBot docs skill");
  await act(async () => row.querySelector<HTMLElement>('[role="switch"]')!.click());
  expect(changed.mock.calls[0]![0]).toEqual({ op: "disconnect_bot", bot: "led", items: ["dmzbot-docs"] });
});
