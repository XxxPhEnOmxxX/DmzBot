// @vitest-environment happy-dom
// Settings → Import & export in server mode (2026-12-17-17): a person picks a .zip, sees what it holds, and brings in
// what they tick into their own bots.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import type { SetupUploadPreview } from "../../shared/setup-import";
import { ServerAppsImport } from "./ServerAppsImport";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root | null = null;
beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); });
afterEach(async () => { await act(async () => root?.unmount()); root = null; host.remove(); });

const found: SetupUploadPreview = {
  skills: [{ name: "tidy", source: "claudeCode", warnings: [], files: 1 }, { name: "risky", source: "codex", warnings: ["x"], files: 0 }],
  secret: ["leaky"], filesLeftOut: 0, bots: [{ id: "b1", name: "Ada" }, { id: "b2", name: "Ari" }],
  tools: [{ name: "web", source: "claudeCode", kind: "remote", status: "new", values: ["Authorization"] },
    { name: "mail", source: "claudeCode", kind: "command", status: "new", values: [], blocked: "trust" }],
};
const box = (name: string) => [...host.querySelectorAll("label")].find((label) => label.textContent?.includes(name))!.querySelector("input")!;
const button = (text: string) => [...host.querySelectorAll("button")].find((one) => one.textContent === text)!;

async function pick(client: Parameters<typeof ServerAppsImport>[0]["client"]) {
  root = createRoot(host);
  await act(async () => { root!.render(createElement(ServerAppsImport, { client })); });
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [new File(["PK"], "claude.zip")] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  await vi.waitFor(() => expect(client!.preview).toHaveBeenCalled());
  await act(async () => {});
}

it("lists what the archive holds, with every own bot ticked, and brings in only what stays ticked", async () => {
  const client = { preview: vi.fn(async () => found), apply: vi.fn(async () => ({ skills: { added: ["tidy"], present: [], skipped: [], filesLeftOut: 0, review: [] } })) };
  await pick(client);
  expect(host.textContent).toContain("leaky");
  expect(host.textContent).toContain("Authorization");
  expect([box("tidy").checked, box("Ada").checked, box("Ari").checked, box("web").checked]).toEqual([true, true, true, true]);
  expect([box("mail").disabled, box("mail").checked]).toEqual([true, false]);
  await act(async () => { box("risky").click(); box("Ari").click(); });
  await act(async () => { button("Bring them in").click(); });
  expect(client.apply).toHaveBeenCalledWith(expect.any(String), { skills: ["tidy"], botIds: ["b1"], tools: ["web"] });
  expect(host.textContent).toContain("Added 1 skill.");
});

it("says why the server refused the file", async () => {
  await pick({ preview: vi.fn(async () => { throw new Error("That .zip is too large."); }), apply: vi.fn() });
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("That .zip is too large.");
});
