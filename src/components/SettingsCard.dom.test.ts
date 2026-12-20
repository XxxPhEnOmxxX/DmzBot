// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import type { Message } from "@/state/store";

vi.mock("@/state/store", () => ({ useStore: () => ({ state: { config: {} }, dispatch: () => {} }), api: async () => ({}) }));
const { RichMessageRow, richRowKind } = await import("./RichMessageRow");

const TEXT = "Let my other computers connect: this is turned on in DmzBot on the computer itself.";
const message = { id: "m1", role: "bot", kind: "text", text: TEXT, settingsCard: { id: "other-computers" } } as unknown as Message;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

async function show(row: Message = message) {
  flushSync(() => root.render(createElement(RichMessageRow, { botId: "kiwi", botName: "Kiwi", threadId: "t-kiwi", message: row })));
  await vi.waitFor(() => expect(host.querySelector("p")).not.toBeNull());
  return host;
}

describe("a settings card in chat", () => {
  it("is drawn as a card row, not as the bot's text", () => {
    expect(richRowKind(message)).toBe("widget");
  });

  it.each(["other-computers", "phone-pairing"])("falls back to the row's own words for the card %s, which this version does not know", async (id) => {
    const chat = await show({ ...message, settingsCard: { id } } as unknown as Message);
    expect(chat.textContent).toBe(TEXT);
    expect(chat.querySelector('[role="switch"]')).toBeNull();
    expect(chat.querySelector("button")).toBeNull();
  });
});
