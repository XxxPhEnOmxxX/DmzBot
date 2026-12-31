// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { UserLineNote } from "./RichMessageRow";
import type { Message } from "@/state/store";

it("names what was selected on the map under the person's line", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"), root = createRoot(host);
  const message = { id: "m", role: "user", kind: "text", at: 1, text: "isso", studioNodes: [{ id: "unit:pay", kind: "unit", name: "Contas a pagar" }, { id: "bot:a", kind: "bot", name: "Auditor" }] } as Message;
  await act(async () => root.render(createElement(UserLineNote, { message })));
  expect(host.querySelector("[data-studio-note]")?.textContent).toBe("About Contas a pagar and Auditor");
  expect(host.querySelector("[data-studio-note] bdi")?.classList).not.toContain("truncate");
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
