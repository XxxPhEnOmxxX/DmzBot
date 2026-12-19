// @vitest-environment happy-dom
// In the browser against a server whose config says cloudHome: the sidebar names the Cloud and whose it is, in each
// of the places the indicator is drawn (rail, inline, pill, default), with no bridge and no button.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { DesktopWorkspaceSwitcher } from "./DesktopWorkspaceSwitcher";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root | null = null;
beforeEach(() => { setLocale("en"); delete (window as { ogb?: unknown }).ogb; host = document.createElement("div"); document.body.append(host); });
afterEach(async () => { await act(async () => root?.unmount()); root = null; host.remove(); });
const mount = async (props: Parameters<typeof DesktopWorkspaceSwitcher>[0]) => {
  root = createRoot(host);
  await act(async () => { root!.render(createElement(DesktopWorkspaceSwitcher, props)); });
  await act(async () => { await Promise.resolve(); });
};
const indicator = () => host.querySelector("[data-cloud-home-indicator]");

it.each([
  ["default", {}],
  ["compact", { compact: true }],
  ["inline", { inline: true }],
  ["pill", { inline: true, pill: true }],
])("the %s indicator names the place and its owner, with nothing to switch", async (_name, shape) => {
  await mount({ cloudHome: true, place: "Acme Labs", owner: "ada@example.test", ...shape });
  const found = indicator()!;
  expect(found).toBeTruthy();
  expect(found.textContent).toContain("Acme Labs");
  expect(host.textContent).toContain("ada@example.test’s Cloud");
  expect(host.querySelector("button")).toBeNull();
});

it("the rail indicator is one cloud mark labelled with the place and its owner", async () => {
  await mount({ cloudHome: true, rail: true, place: "Acme Labs", owner: "ada@example.test" });
  expect(indicator()!.getAttribute("aria-label")).toBe("Acme Labs · ada@example.test’s Cloud");
  expect(host.querySelector("button")).toBeNull();
});

it("a server that is not a Cloud home draws nothing", async () => {
  await mount({ place: "Acme Labs", owner: "ada@example.test" });
  expect(host.innerHTML).toBe("");
});
