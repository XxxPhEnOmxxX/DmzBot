// @vitest-environment happy-dom
// The tour's and the shared-workspace hint's primary action is the app's primary button, not white text on blue.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.mock("@/components/Avatar", () => ({ MascotAvatar: () => null }));
const { SharedWorkspaceHint } = await import("./SharedWorkspaceHint");
const { Spotlight } = await import("./Spotlight");

it.each([
  ["the shared-workspace hint", () => createElement(SharedWorkspaceHint, { replay: true, onClose: () => {} })],
  ["the tour card", () => createElement(Spotlight, { anchor: null, placement: "below", primary: { label: "Next", onClick: () => {} }, onDone: () => {}, children: "Step" })],
])("uses the primary button in %s", (_name, element) => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  flushSync(() => root.render(element()));
  const button = document.body.querySelector("button")!;
  expect([...button.classList]).toEqual(expect.arrayContaining(["ui-button", "ui-button-primary"]));
  expect(button.className).not.toMatch(/\btext-white\b|\bbg-accent\b/u);
  root.unmount();
  host.remove();
});
