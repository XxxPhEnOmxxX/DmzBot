// @vitest-environment happy-dom
// The Email card in Apps on a server, where the mailboxes are each person's own.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EmailStatus } from "../../shared/email";
import { setLocale } from "@/lib/i18n";
import { settle } from "@/testing/identity-dom";

const f = vi.hoisted(() => ({ status: null as unknown }));
vi.mock("@/state/store", () => ({ api: vi.fn(async () => f.status) }));
const { EmailCard } = await import("./EmailCard");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const open = async (status: EmailStatus) => {
  f.status = status;
  await act(async () => { root.render(createElement(EmailCard)); await settle(); });
};
const connect = () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Connect");

beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("the Email card", () => {
  it("says why nothing connects, instead of going away", async () => {
    await open({ state: "unavailable", accounts: [], own: true, reason: "English", reasonKey: "serverError.connections.unavailable" });
    expect(host.textContent).toContain("Personal connections need the bot sandbox");
    expect(connect()).toBeUndefined();
  });

  it("says a mailbox there is the person's alone", async () => {
    await open({ state: "signed-out", accounts: [], own: true });
    expect(host.textContent).toContain("Only you can use it");
    expect(connect()).toBeDefined();
    expect(host.textContent).not.toContain("saved before");
  });

  it("tells who manages connectors that one saved before belongs to nobody", async () => {
    await open({ state: "signed-out", accounts: [], own: true, legacy: true });
    expect(host.textContent).toContain("A mailbox saved before each person had their own is still on this server");
    expect(host.textContent).toContain("Nothing was deleted");
  });

  it("says neither on the person's own computer", async () => {
    await open({ state: "signed-out", accounts: [] });
    expect(host.textContent).not.toContain("Only you can use it");
  });
});
