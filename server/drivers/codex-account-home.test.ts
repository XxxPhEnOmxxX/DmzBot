import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { chatgptAccountDirectory, chatgptAccountSignsInByDevice } from "./codex-account-home.ts";

const plan = { authMode: "chatgpt-plan" };

it("a ChatGPT plan account signs in with a device code on a server of the person's own, and in the browser in the desktop app", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-plan-home-"));
  const on = (install: "other" | "docker" | "source", env: NodeJS.ProcessEnv = {}) =>
    chatgptAccountSignsInByDevice(plan, env, "chatgpt-plan", { dataDir, install: () => install });
  // A VPS or another computer set up with Docker or run from a built server has no browser that can finish the sign-in.
  for (const install of ["other", "docker"] as const) expect(on(install), install).toBe(true);
  // The desktop app's own server and a source checkout keep the browser sign-in.
  expect(on("source")).toBe(false);
  // A server account that already holds a browser sign-in keeps it.
  mkdirSync(chatgptAccountDirectory("chatgpt-plan", dataDir), { recursive: true });
  writeFileSync(join(chatgptAccountDirectory("chatgpt-plan", dataDir), "credentials.json"), "{}");
  expect(on("other")).toBe(false);
  // Only ChatGPT plan accounts are concerned.
  expect(chatgptAccountSignsInByDevice({}, {}, "codex", { dataDir, install: () => "other" })).toBe(false);
});
