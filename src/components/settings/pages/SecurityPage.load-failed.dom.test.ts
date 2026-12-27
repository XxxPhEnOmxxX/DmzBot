// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/use-permission", () => ({ useCan: () => true, useServerGrants: () => false }));
const { SecurityPage } = await import("./SecurityPage");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
let failing = true;
const reads: string[] = [];
beforeEach(() => {
  failing = true;
  reads.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    reads.push(path);
    const body = failing ? { error: "boom" } : path === "/api/identity/smtp" ? { configured: false, settings: null } : { inviteDomain: "acme.example" };
    return new Response(JSON.stringify(body), { status: failing ? 500 : 200, headers: { "content-type": "application/json" } });
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

const settle = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
const alerts = () => [...host.querySelectorAll("[role='alert']")].map((one) => one.textContent);

it("says the sign-in rules and the mail server could not be loaded, and reads them again on Try again", async () => {
  await act(async () => root.render(createElement(SecurityPage)));
  await settle();
  expect(alerts().filter((text) => text?.includes("Couldn't load this."))).toHaveLength(2);
  failing = false;
  for (const button of [...host.querySelectorAll("button")].filter((one) => one.textContent === "Try again")) await act(async () => button.click());
  await settle();
  expect(alerts()).toEqual([]);
  expect(host.querySelector<HTMLInputElement>("input")?.value).toBe("acme.example");
  expect(host.querySelector("[data-mail-status]")).not.toBeNull();
});
