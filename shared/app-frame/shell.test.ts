import { describe, expect, it } from "vitest";

import { APP_FRAME_SHELL_CSP, APP_FRAME_SHELL_HTML, APP_FRAME_SHELL_PATH, APP_FRAME_SHELL_SCRIPT, shellLoad, shellReport, shellTheme } from "./shell.ts";

const ORIGIN = "https://dmz.example.test";

/** The shell script run against a fake window: what it posts to its parent, and the frame it makes. */
function boot(options: { top?: boolean } = {}) {
  const toParent: Array<{ data: unknown; origin: string }> = [];
  const toPage: Array<{ data: unknown; origin: string }> = [];
  const listeners: Record<string, Array<(event: any) => void>> = {};
  const add = (type: string, listener: (event: any) => void) => (listeners[type] ??= []).push(listener);
  const parent = { postMessage: (data: unknown, origin: string) => toParent.push({ data, origin }) };
  const page = { postMessage: (data: unknown, origin: string) => toPage.push({ data, origin }) };
  const frames: Array<{ attributes: Record<string, string>; srcdoc: string; style: { colorScheme: string }; contentWindow: unknown; load(): void }> = [];
  const document = {
    title: "shell",
    documentElement: { style: { colorScheme: "" } },
    addEventListener: add,
    createElement: () => {
      const loads: Array<() => void> = [];
      const frame = {
        attributes: {} as Record<string, string>, srcdoc: "", style: { colorScheme: "" }, contentWindow: page,
        setAttribute(name: string, value: string) { this.attributes[name] = value; },
        addEventListener(_type: string, listener: () => void) { loads.push(listener); },
        load() { for (const listener of loads) listener(); },
      };
      return frame;
    },
    body: { appendChild: (frame: (typeof frames)[number]) => frames.push(frame) },
  };
  const self: Record<string, unknown> = {};
  const top = options.top ? self : parent;
  new Function("window", "parent", "location", "document", "addEventListener", APP_FRAME_SHELL_SCRIPT)(self, top, { origin: ORIGIN }, document, add);
  const fire = (type: string, event: unknown) => { for (const listener of listeners[type] ?? []) listener(event); };
  return {
    toParent, toPage, frames, document, parent, page,
    fromParent: (data: unknown, origin = ORIGIN) => fire("message", { source: parent, origin, data }),
    from: (source: unknown, data: unknown) => fire("message", { source, origin: "null", data }),
    violation: (effectiveDirective: string) => fire("securitypolicyviolation", { effectiveDirective }),
  };
}

describe("the shell a bot's page is framed in", () => {
  it("has a policy that only forbids frames to navigate, frames by others and escaping the sandbox", () => {
    // Security: the page's srcdoc inherits this policy, so a script, style or connect source here would cut off the
    // page's CDNs and an MCP app's domains.
    expect(APP_FRAME_SHELL_CSP).toBe("frame-src 'none'; frame-ancestors 'self'; sandbox allow-scripts allow-forms");
    expect(APP_FRAME_SHELL_PATH).toBe("/app-frame-shell");
    expect(APP_FRAME_SHELL_HTML).toContain(APP_FRAME_SHELL_SCRIPT);
    expect(APP_FRAME_SHELL_SCRIPT).not.toContain("</");
  });

  it("says it is ready and frames the page it is given once, with the bot page's sandbox and the document verbatim", () => {
    const shell = boot();
    expect(shell.toParent).toEqual([{ data: { dmzShell: "ready" }, origin: ORIGIN }]);
    shell.fromParent(shellLoad("<!DOCTYPE html>one", "dark"));
    shell.fromParent(shellLoad("<!DOCTYPE html>two"));
    expect(shell.frames).toHaveLength(1);
    expect(shell.frames[0]!.attributes).toEqual({ sandbox: "allow-scripts allow-forms", referrerpolicy: "no-referrer", title: "shell" });
    expect(shell.frames[0]!.srcdoc).toBe("<!DOCTYPE html>one");
    expect(shell.frames[0]!.style.colorScheme).toBe("dark");
    expect(shell.document.documentElement.style.colorScheme).toBe("dark");
    shell.frames[0]!.load();
    expect(shell.toParent.at(-1)!.data).toEqual({ dmzShell: "loaded" });
  });

  it("takes a document only from its parent on its own origin", () => {
    const shell = boot();
    shell.fromParent(shellLoad("<p>x"), "https://other.example.test");
    shell.from({}, shellLoad("<p>x"));
    expect(shell.frames).toHaveLength(0);
  });

  it("passes messages both ways and drops a shell message the page forges", () => {
    const shell = boot();
    shell.fromParent(shellLoad("<p>x"));
    shell.fromParent({ jsonrpc: "2.0", method: "ui/notifications/host-context-changed" });
    expect(shell.toPage).toEqual([{ data: { jsonrpc: "2.0", method: "ui/notifications/host-context-changed" }, origin: "*" }]);
    const before = shell.toParent.length;
    shell.from(shell.page, { jsonrpc: "2.0", id: 1, method: "ui/initialize" });
    shell.from(shell.page, { dmzShell: "blocked" });
    shell.from(shell.page, "text");
    shell.from({}, { jsonrpc: "2.0" });
    expect(shell.toParent.slice(before)).toEqual([
      { data: { jsonrpc: "2.0", id: 1, method: "ui/initialize" }, origin: ORIGIN },
      { data: "text", origin: ORIGIN },
    ]);
    expect(shell.frames).toHaveLength(1);
  });

  it("follows the theme without passing that message on", () => {
    const shell = boot();
    shell.fromParent(shellLoad("<p>x", "light"));
    shell.fromParent(shellTheme("dark"));
    expect(shell.frames[0]!.style.colorScheme).toBe("dark");
    expect(shell.document.documentElement.style.colorScheme).toBe("dark");
    expect(shell.toPage).toEqual([]);
  });

  it("reports only a blocked frame navigation", () => {
    const shell = boot();
    shell.violation("img-src");
    shell.violation("frame-src");
    expect(shell.toParent.map((sent) => sent.data)).toEqual([{ dmzShell: "ready" }, { dmzShell: "blocked" }]);
  });

  it("does nothing opened on its own", () => {
    const shell = boot({ top: true });
    shell.fromParent(shellLoad("<p>x"));
    expect(shell.toParent).toEqual([]);
    expect(shell.frames).toEqual([]);
  });

  it("reads the shell's reports and nothing else", () => {
    expect(["ready", "loaded", "blocked"].map((dmzShell) => shellReport({ dmzShell }))).toEqual(["ready", "loaded", "blocked"]);
    expect([null, "ready", {}, { dmzShell: "load" }, { jsonrpc: "2.0" }].map((data) => shellReport(data))).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(shellTheme("light")).toEqual({ dmzShell: "theme", theme: "light" });
    expect(shellLoad("<p>")).toEqual({ dmzShell: "load", srcdoc: "<p>" });
  });
});
