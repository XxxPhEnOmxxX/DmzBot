// @vitest-environment happy-dom
// The Tools node reads the connections already in the reader's words, and still disconnects them by their ids.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { inWords } from "@/lib/studio/in-words";
import type { StudioView } from "../../../../shared/studio";

const changed = vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; return vi.fn(); });
const bot = vi.hoisted(() => ({ memoryEnabled: undefined as boolean | undefined }));
vi.mock("@/state/store-select", () => ({ useStoreSelector: (pick: (state: unknown) => unknown) => pick({ bots: [{ id: "led", ...bot }] }) }));
vi.mock("../use-studio-changes", () => ({ useStudioChanges: () => ({ notice: null, change: changed, undo: () => {} }) }));
import { CapabilityRows } from "./CapabilityRows";

let host: HTMLDivElement, root: Root;
const draw = async () => {
  setLocale("en");
  const item = (id: string) => ({ id: `bot:led/capability/${id}`, holder: "bot:led", family: "capability", name: id, can: [{ op: "disconnect_bot", allowed: true }] });
  const view = inWords({ nodes: [], places: [], links: [], unavailable: [], items: [item("web"), item("dmzbot-docs")] } as unknown as StudioView);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(h(CapabilityRows, { bot: "led", node: "bot:led", view, hold: () => () => {} })));
};
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); bot.memoryEnabled = undefined; });

it("says the memory is off when the bot has it off", async () => {
  const memory = () => host.querySelector('[data-capability="memory"]')!.textContent;
  bot.memoryEnabled = false;
  await draw();
  expect(memory()).toContain("Off");
});

it("names each one and disconnects it by its id", async () => {
  await draw();
  expect(host.querySelector('[data-capability="memory"]')!.textContent).toContain("On");
  expect([...host.querySelectorAll("[data-capability]")].map((one) => one.getAttribute("data-capability"))).toEqual(["memory", "conversations", "cards", "web", "dmzbot-docs"]);
  const row = host.querySelector('[data-capability="dmzbot-docs"]')!;
  expect(row.textContent).toContain("DmzBot docs skill");
  await act(async () => row.querySelector<HTMLElement>('[role="switch"]')!.click());
  expect(changed.mock.calls[0]![0]).toEqual({ op: "disconnect_bot", bot: "led", items: ["dmzbot-docs"] });
});
