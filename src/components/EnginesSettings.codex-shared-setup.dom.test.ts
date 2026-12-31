// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, InstanceInfo } from "@/state/store";
import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ state: { instances: [] as InstanceInfo[], bots: [] as Bot[], config: {} as Record<string, unknown> }, listed: {} as Record<string, unknown> }));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: () => {}, refreshInstances: async () => {}, refreshModels: async () => {} }),
  api: async (path: string) => (path === "/api/instances" ? fixture.listed : {}),
}));
import { EnginesSettings } from "./EnginesSettings";

function codex(): InstanceInfo {
  return {
    instanceId: "codex", driverKind: "codex", displayName: "Codex", cliDefault: "codex",
    snapshot: { state: "available", authenticated: true, chatgptPlan: true }, models: { default: "gpt", options: [] },
  } as InstanceInfo;
}
function claude(): InstanceInfo {
  return {
    instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", cliDefault: "claude",
    snapshot: { state: "available", authenticated: true }, models: { default: "claude", options: [] },
  } as InstanceInfo;
}

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const render = async (instances: InstanceInfo[]) => {
  fixture.state = { instances, bots: [], config: {} };
  await act(async () => { root.render(createElement(EnginesSettings)); });
};

describe("Settings → Codex accounts", () => {
  it("says bots follow the person's own Codex setup", async () => {
    await render([codex()]);
    const notes = container.querySelectorAll("[data-accounts='chatgpt'] ~ [data-codex-shared-setup]");
    expect(notes).toHaveLength(1);
    expect(notes[0]!.textContent).toContain("your own Codex setup");
    expect(notes[0]!.textContent).toContain("not your own instructions (AGENTS.md)");
  });

  it("says that deleted conversations' text is still on this server, one or several", async () => {
    const said = () => [...container.querySelectorAll("[data-codex-unerased]")].map((note) => note.textContent);
    await render([codex()]);
    expect(said()).toEqual([]);
    await render([{ ...codex(), unerasedConversations: 2 }]);
    expect(said()).toEqual(["Text from 2 deleted conversations is still on this server. The server keeps trying to erase it."]);
    await act(async () => root.render(null));
    await render([{ ...codex(), unerasedConversations: 1 }]);
    expect(said()).toEqual(["Text from 1 deleted conversation is still on this server. The server keeps trying to erase it."]);
  });

  it("says it on the closed card, before anything is opened", async () => {
    await act(async () => {
      fixture.state = { instances: [{ ...codex(), unerasedConversations: 2 }], bots: [], config: {} };
      root.render(createElement(EnginesSettings, { simple: true, more: { id: "more", open: false, onToggle: () => {} } }));
    });
    expect(container.querySelector("[data-provider-fold]")).toBeNull();
    expect(container.querySelector("[data-codex-unerased-short]")?.textContent).toBe("Text from 2 deleted conversations is still on this server.");
  });

  it("says when waiting will not help, and what to do then", async () => {
    await render([{ ...codex(), unerasedConversations: 3, unerasedBlocked: 1 }]);
    const said = [...container.querySelectorAll("[data-codex-unerased]")].map((note) => note.textContent);
    expect(said).toEqual([
      "Text from 2 deleted conversations is still on this server. The server keeps trying to erase it.",
      expect.stringContaining("The server can't erase the text of 1 deleted conversation:"),
    ]);
  });

  it("says which folders to clear and where each link points, as text to copy", async () => {
    fixture.listed = { unerasedFolders: ["/srv/a/codex", "/srv/b/codex"], unerasedLinks: [{ link: "/srv/a/codex/sessions", target: "/elsewhere/x" }] };
    try {
      await render([{ ...codex(), unerasedConversations: 1, unerasedBlocked: 1 }]);
      const box = container.querySelector("[data-codex-unerased-places]")!;
      expect([...box.querySelectorAll("code")].map((line) => line.textContent)).toEqual(["/srv/a/codex/sessions points to /elsewhere/x", "/srv/a/codex", "/srv/b/codex"]);
      expect(box.textContent).toContain("Folders:");
      expect(box.textContent).toContain("delete only the link");
      expect(box.querySelector("a")).toBeNull();
      await act(async () => root.render(null));
      fixture.listed = { unerasedFolders: ["/srv/a/codex"] };
      await render([{ ...codex(), unerasedConversations: 1, unerasedBlocked: 1 }]);
      const one = container.querySelector("[data-codex-unerased-places]")!;
      expect(one.textContent).toContain("Folder:");
      expect(one.textContent).not.toContain("delete only the link");
    } finally { fixture.listed = {}; }
  });

  it("says it with no Codex engine listed too", async () => {
    fixture.listed = { unerasedConversations: 2 };
    try {
      await render([claude()]);
      expect(container.querySelector("[data-codex-unerased]")?.textContent).toContain("2 deleted conversations");
    } finally { fixture.listed = {}; }
  });

  it("keeps the note off other engines' account cards", async () => {
    await render([claude()]);
    expect(container.querySelector("[data-codex-shared-setup]")).toBeNull();
  });
});
