// @vitest-environment happy-dom
// Settings → Security → links between agents (2026-12-13-14, L5b): the installation's two settings, for who holds
// bots.manage.
import { createElement, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsLook } from "@/components/SettingsPrimitives";
import { setLocale } from "@/lib/i18n";
import { settle, typeInto } from "@/testing/identity-dom";
import { AgentLinkSettings } from "./AgentLinkSettings";

const calls = vi.hoisted(() => ({ made: [] as { method: string; path: string; body: unknown }[], fail: false }));
vi.mock("@/identity/use-identity", async (original) => {
  const state = () => ({ status: "server", me: { person: { id: "u1", email: "ada@acme.test", name: "Ada" }, permissions: ["bots.manage"] } });
  return { ...await original<typeof import("@/identity/use-identity")>(), useIdentity: () => { useState(null); return state(); }, currentIdentity: state };
});
vi.mock("@/state/api", async (original) => ({
  ...await original<typeof import("@/state/api")>(),
  api: async (path: string, init?: { method?: string; body?: string }) => {
    calls.made.push({ method: init?.method ?? "GET", path, body: init?.body ? JSON.parse(init.body) : undefined });
    if (init?.method && calls.fail) throw new Error("refused by the server");
    return { links: [], settings: { policy: "owners", rounds: 4 } };
  },
}));

let host: HTMLDivElement;
let root: Root;
const button = (name: string) => [...host.querySelectorAll("button")].find((one) => one.textContent?.trim() === name)!;
const puts = () => calls.made.filter((call) => call.method === "PUT");

beforeEach(async () => {
  setLocale("en"); calls.made.length = 0; calls.fail = false;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  flushSync(() => root.render(createElement(SettingsLook, null, createElement(AgentLinkSettings))));
  await settle();
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });

describe("the settings of the links between agents", () => {
  it("shows what holds now and saves who may combine links", async () => {
    expect(host.textContent).toContain("Links between agents");
    expect((host.querySelector("input") as HTMLInputElement).value).toBe("4");
    flushSync(() => button("Nobody").click());
    await settle();
    expect(puts()).toEqual([{ method: "PUT", path: "/api/agent-links/settings", body: { policy: "nobody" } }]);
  });

  it("saves the rounds, and refuses a number outside 1 to 100 before asking the server", async () => {
    const field = host.querySelector("input") as HTMLInputElement;
    for (const bad of ["0", "101", "x"]) {
      typeInto(field, bad);
      flushSync(() => button("Save").click());
      await settle();
    }
    expect(puts()).toEqual([]);
    expect(host.textContent).toContain("A number from 1 to 100.");
    typeInto(field, "9");
    flushSync(() => button("Save").click());
    await settle();
    expect(puts()).toEqual([{ method: "PUT", path: "/api/agent-links/settings", body: { rounds: 9 } }]);
  });

  it("says when the server refused", async () => {
    calls.fail = true;
    flushSync(() => button("Nobody").click());
    await settle();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("refused by the server");
  });
});
