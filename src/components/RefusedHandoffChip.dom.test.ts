// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

vi.mock("@/state/store-select", () => ({ useStoreSelector: () => undefined }));
const { RefusedHandoffChip } = await import("./RefusedHandoffChip");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("says why a hand-off was refused: shared apart or the rule between groups", async () => {
  setLocale("en");
  const hint = async (reason?: "rules") => {
    const host = document.createElement("div"), root = createRoot(host);
    await act(async () => root.render(createElement(RefusedHandoffChip, { message: { handoffRefused: { botId: "f", name: "Finder", ...(reason ? { reason } : {}) } } as never })));
    const title = host.querySelector("[data-handoff-refused]")?.getAttribute("title");
    await act(async () => root.unmount());
    return title;
  };
  expect(await hint()).toBe("Finder is shared with different people, so nothing was sent.");
  expect(await hint("rules")).toBe("The rule between groups keeps this bot from handing work to Finder, so nothing was sent.");
});
