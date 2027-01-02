// @vitest-environment happy-dom
// The notice that a channel is out leads to connecting it, under its line in the person's inbox conversation.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import type { AppState, Bot, InstanceInfo, Message } from "@/state/store";

vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/cloud-guest", () => ({ useReactor: () => "user", useSpeakerViewer: () => null }));
vi.mock("./ModelPicker", () => ({ ModelPicker: () => null }));

const { ChatView } = await import("./ChatView");
const { BotEditorStore, initialState } = await import("@/state/store");

const notice: Message = {
  id: "n1", role: "bot", kind: "text", at: new Date(2027, 0, 1, 9, 0).getTime(), text: "The service refused the credential of channel Front desk.",
  inbox: { kind: "notice", from: { name: "DmzBot" }, channel: "c1" },
};
const bot: Bot = {
  id: "pepper", threadId: "pepper-thread", name: "Pepper", title: "", description: "", soul: "Helps.", color: "green",
  notifications: true, unread: false, busy: false, messages: [notice], activeLeafId: "n1", modelSelection: { instanceId: "test", model: "m" },
  tasks: [{ threadId: "pepper-thread", title: "Inbox", createdAt: 1, busy: false, activity: "idle", modelSelection: { instanceId: "test", model: "m" }, approvalMode: "ask" }],
};

let root: Root, manages: boolean;
const settle = async () => { for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0)); };
async function draw() {
  const state: AppState = {
    ...initialState, connected: true, selectedId: bot.id, bots: [bot],
    instances: [{ instanceId: "test", driverKind: "codex", displayName: "Test", snapshot: { state: "available" }, capabilities: { agentsMcp: true } } as InstanceInfo],
  };
  const value = { state, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(ChatView, { bot }) })));
  await settle();
}
const connect = () => [...document.querySelectorAll<HTMLButtonElement>('[data-mid="n1"] button')].find((one) => one.textContent === t("studio.channels.connect"));

beforeEach(() => {
  setLocale("en");
  manages = true;
  vi.stubGlobal("fetch", (url: string) => {
    const path = String(url);
    const body = path.endsWith("/api/messengers") ? { channels: [{ id: "c1", kind: "telegram", name: "Front desk", on: true, state: "refused", why: "credentials", revision: 1, manages, links: [] }], policy: "allow" }
      : path.endsWith("/api/messengers/kinds") ? { kinds: [{ kind: "telegram", fields: [{ name: "token", secret: true }], simulated: false }] } : { ok: true };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => { root.unmount(); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("the notice that a channel is out, in the chat", () => {
  it("opens the window that connects that channel", async () => {
    await draw();
    flushSync(() => connect()!.click());
    await settle();
    expect(document.querySelector("[data-studio-modal]")!.textContent).toContain(t("studio.connect.title", { channel: "Front desk" }));
  });

  it("offers nothing to who does not manage the channel", async () => {
    manages = false;
    await draw();
    expect(connect()).toBeUndefined();
  });
});
