// @vitest-environment happy-dom
// Server mode (2026-12-14-28): a bot's own list of internet destinations, which only narrows the server's policy. It is
// read from GET /api/bots/:id/network, which answers the list to who may change it and, to the bot's owner who may not,
// only that it is restricted; it saves at once by PATCH /api/bots/:id `networkAllow`, an emptied list going as null.
import { createElement, useState } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Bot } from "@/state/store";
import { setLocale } from "@/lib/i18n";
import { typeInto } from "@/testing/identity-dom";

const identity = vi.hoisted(() => ({ state: { status: "local" } as unknown }));
vi.mock("@/identity/use-identity", async (original) => ({ ...await original<typeof import("@/identity/use-identity")>(), useIdentity: () => { useState(null); return identity.state; }, currentIdentity: () => identity.state }));

const { BotNetworkAllow, useBotNetwork } = await import("./BotNetworkAllow");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const server = () => { identity.state = { status: "server", me: { person: { id: "u1", email: "ada@acme.test", name: "Ada" }, permissions: [] } }; };
const bot = { id: "payroll", name: "Payroll" } as unknown as Bot;

let host: HTMLDivElement, root: Root;
let calls: Array<{ path: string; method: string; body: unknown }>;
let stored: string[];
let read: { status: number; body: unknown } | null;
let refusal: { status: number; body: unknown } | null;

const settle = async () => { await act(async () => { for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0)); }); };
function Panel() {
  const network = useBotNetwork(bot.id);
  return network ? createElement(BotNetworkAllow, { bot, network }) : createElement("p", null, "nothing");
}
const draw = async () => { await act(async () => root.render(createElement(Panel))); await settle(); };
const field = () => host.querySelector<HTMLInputElement>("[data-bot-network-add] input")!;
const add = async (text: string) => { typeInto(field(), text); await act(async () => host.querySelector<HTMLFormElement>("[data-bot-network-add]")!.requestSubmit()); await settle(); };
const removeButton = (destination: string) => host.querySelector<HTMLButtonElement>(`button[aria-label='Remove ${destination}']`);
const saved = () => calls.filter((call) => call.method === "PATCH");

beforeEach(() => {
  setLocale("en"); server(); calls = []; stored = []; read = null; refusal = null;
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const method = init?.method ?? "GET", path = String(input), body = typeof init?.body === "string" ? JSON.parse(init.body) as { networkAllow?: string[] | null } : undefined;
    calls.push({ method, path, body });
    let status = 200, answer: unknown;
    if (method === "PATCH") {
      if (refusal) ({ status, body: answer } = refusal);
      else { stored = (body!.networkAllow ?? []).map((one) => one.toLowerCase()); answer = { bot: {} }; }
    } else ({ status, body: answer } = read ?? { status: 200, body: { networkAllow: stored } });
    return new Response(JSON.stringify(answer), { status, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => { act(() => root.unmount()); host.remove(); identity.state = { status: "local" }; vi.unstubAllGlobals(); });

describe("who sees the bot's destinations", () => {
  it("asks nothing and shows nothing in the local mode", async () => {
    identity.state = { status: "local" };
    await draw();
    expect(host.textContent).toBe("nothing");
    expect(calls).toEqual([]);
  });

  it("shows nothing to who the server refuses", async () => {
    read = { status: 403, body: { error: "no" } };
    await draw();
    expect(host.textContent).toBe("nothing");
  });

  it("tells an owner who may not change it that it is restricted, without the list", async () => {
    read = { status: 200, body: { restricted: true } };
    await draw();
    expect(host.textContent).toContain("This bot's internet access is restricted.");
    expect(field()).toBeNull();
  });

  it("says nothing to that owner of a bot with no list", async () => {
    read = { status: 200, body: { restricted: false } };
    await draw();
    expect(host.textContent).toBe("nothing");
  });
});

describe("the bot's destinations", () => {
  it("says it only narrows the server's policy, and that without a list the server's applies", async () => {
    await draw();
    expect(calls[0]).toMatchObject({ method: "GET", path: "/api/bots/payroll/network" });
    expect(host.textContent).toContain("Only narrows the server's policy.");
    expect(host.textContent).toContain("No list: the server's policy applies.");
  });

  it("lists the bot's destinations, each read whole", async () => {
    stored = ["api.example.test", "*.cdn.example.test"];
    await draw();
    expect(host.querySelector("[data-bot-network-destinations] ul")?.getAttribute("aria-label")).toBe("Payroll's destinations");
    expect(removeButton("*.cdn.example.test")).not.toBeNull();
  });

  it("adds a destination at once and shows it as the server saved it", async () => {
    await draw();
    await add(" API.example.test ");
    expect(saved()).toEqual([{ path: "/api/bots/payroll", method: "PATCH", body: { networkAllow: ["API.example.test"] } }]);
    expect(field().value).toBe("");
    expect(host.querySelector("[data-bot-network-destinations]")?.textContent).toContain("api.example.test");
    expect(host.querySelector("[data-bot-network-status]")?.textContent).toBe("Saved");
  });

  it("takes the list away with null when its last destination goes, and never sends []", async () => {
    stored = ["api.example.test"];
    await draw();
    await act(async () => removeButton("api.example.test")!.click());
    await settle();
    expect(saved()[0]?.body).toEqual({ networkAllow: null });
    expect(host.textContent).toContain("No list: the server's policy applies.");
    expect(document.activeElement).toBe(field());
  });

  it("does not send a destination already on the list", async () => {
    stored = ["api.example.test"];
    await draw();
    await add("API.example.test");
    expect(saved()).toEqual([]);
    expect(host.textContent).toContain("already on the list");
  });

  it("shows the server's refusal and keeps the list as it was", async () => {
    stored = ["api.example.test"];
    refusal = { status: 400, body: { error: "x", errorKey: "serverError.agents.invalidDestination", errorParams: { destination: "10.0.0.1" } } };
    await draw();
    await add("10.0.0.1");
    expect(host.textContent).toContain("10.0.0.1 is not a public internet destination");
    expect(field().value).toBe("10.0.0.1");
    expect(host.querySelector("[data-bot-network-destinations]")?.textContent).not.toContain("10.0.0.1");
  });

  it("gives its controls 44 px on a narrow screen", async () => {
    stored = ["api.example.test"];
    await draw();
    expect(removeButton("api.example.test")?.classList.contains("max-sm:min-h-11")).toBe(true);
    expect(host.querySelector("[data-bot-network-add] button[type=submit]")?.classList.contains("max-sm:min-h-11")).toBe(true);
  });

  it("speaks Portuguese", async () => {
    setLocale("pt-br");
    await draw();
    expect(host.textContent).toContain("Só restringe a política do servidor.");
  });
});
