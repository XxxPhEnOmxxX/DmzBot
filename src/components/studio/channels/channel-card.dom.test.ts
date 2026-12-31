// @vitest-environment happy-dom
// The bot's card says which channels it is on (2026-12-27-87, T19b): a family like the others, from the links to it.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioView } from "../../../../shared/studio";
import { setLocale } from "@/lib/i18n";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
const card = vi.hoisted(() => ({ edits: false, open: [] as [string, string][] }));
vi.mock("../card/card-hold", () => ({ useCard: () => ({ node: "bot:led", config: { nodes: { open: (bot: string, what: string) => card.open.push([bot, what]) } }, who: { edits: card.edits } }) }));
import { FamiliesLine } from "../card/FamiliesLine";

const link = (id: string, to: string, kind = "channel") => ({ id, from: "channel:tg", to, kind, state: "active", can: [] });
const view = (links: StudioView["links"], can: StudioView["nodes"][number]["can"]): StudioView => ({ version: "1", root: "company", links, unavailable: [], items: [], places: [], nodes: [{ id: "bot:led", kind: "bot", name: "Ledger", can }] });

let root: Root;
const draw = async (links: StudioView["links"], can: StudioView["nodes"][number]["can"] = []) => act(async () => root.render(h(FamiliesLine, { view: view(links, can) })));
const buttons = () => [...document.querySelectorAll("button")];

beforeEach(() => { setLocale("en"); card.edits = false; card.open = []; root = createRoot(document.body.appendChild(document.createElement("div"))); });
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; });

describe("the channels of a bot, in its card", () => {
  it("counts the links to this bot and opens them", async () => {
    await draw([link("channel-link:a", "bot:led"), link("channel-link:b", "bot:led"), link("channel-link:c", "bot:other"), link("x", "bot:led", "link")]);
    const channels = buttons().find((one) => one.textContent === "Channels · 2")!;
    await act(async () => channels.click());
    expect(card.open).toEqual([["bot:led", "channels"]]);
  });

  it("is not there for a bot on no channel, even for who edits it", async () => {
    card.edits = true;
    await draw([]);
    expect(buttons().some((one) => one.textContent?.startsWith("Channels"))).toBe(false);
  });

  it("is there with none yet for who may create one on this bot, and only then", async () => {
    await draw([], [{ op: "add_channel", allowed: false, reason: "policy" }]);
    expect(buttons().some((one) => one.textContent?.startsWith("Channels"))).toBe(false);
    await draw([], [{ op: "add_channel", allowed: true }]);
    await act(async () => buttons().find((one) => one.textContent === "Channels · 0")!.click());
    expect(card.open).toEqual([["bot:led", "channels"]]);
  });
});
