// @vitest-environment happy-dom
// The tool selection card on a Claude bot: native names are its to limit, and a name it does not know is only warned about.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Bot } from "@/state/store";

vi.mock("./BotEditorContext", () => ({ useBotEditor: () => ({ request: vi.fn() }) }));
const { ToolSelectionCard } = await import("./ToolSelectionCard");

let host: HTMLDivElement;
let root: Root;
const render = (engineKind: string, toolScope?: Bot["toolScope"]) => flushSync(() => root.render(createElement(ToolSelectionCard, { bot: { id: "scout", toolScope } as Bot, engineKind })));
const alerts = () => [...host.querySelectorAll('[role="alert"]')].map((node) => node.textContent);
const saveButton = () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Save tool selection")!;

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

describe("a Claude bot's tool selection", () => {
  it("accepts a native limit without a warning, with Claude's own names as the example", () => {
    render("claudeAgent", { allow: ["native:Read", "mcp:mail:*"], deny: ["native:WebSearch"] });
    expect(alerts()).toEqual([]);
    expect(host.querySelector("textarea")!.placeholder).toContain("native:Read");
  });

  it("warns about a native name Claude does not know, on either list", () => {
    render("claudeAgent", { allow: ["native:read", "native:Read", "native:*"], deny: ["native:WebSerch", "mcp:mail:send"] });
    expect(alerts()).toEqual([expect.stringContaining("read, WebSerch")]);
  });

  it("says that ToolSearch stays, and where the saving comes from", () => {
    render("claudeAgent", { allow: ["native:Read"] });
    expect(host.textContent).toContain("native:ToolSearch");
    render("piAgent", { allow: ["native:read"] });
    expect(host.textContent).not.toContain("native:ToolSearch");
  });

  it("leaves other AIs' native names alone", () => {
    render("piAgent", { allow: ["native:read"] });
    expect(alerts()).toEqual([]);
  });

  it("does not block saving over an unknown name", async () => {
    render("claudeAgent", { deny: ["native:Nope"] });
    const area = host.querySelectorAll("textarea")[1]!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    flushSync(() => { setter.call(area, "native:Nope\nnative:Other"); area.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(alerts()).toEqual([expect.stringContaining("Nope, Other")]);
    expect(saveButton().disabled).toBe(false);
  });
});
