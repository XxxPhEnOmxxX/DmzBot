// @vitest-environment happy-dom
// The app is a web page: the AI program runs on the server, not on the computer of whoever reads this.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import en from "@/locales/en.json";
import ptBr from "@/locales/pt-br.json";

vi.mock("@/state/store-select", () => ({
  useStoreSelector: (select: (state: unknown) => unknown) => select({ instances: [] }),
  useStoreDispatch: () => () => {},
  useStoreActions: () => ({ refreshInstances: async () => {} }),
}));
const { NoEngines } = await import("./NoEngines");

it("says the AI program is installed on the server", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  flushSync(() => root.render(createElement(NoEngines)));
  expect(host.textContent).toContain("installed on the server");
  expect(host.textContent).not.toContain("this computer");
  expect(en["noEngines.intro"]).toContain("installed on the server");
  expect(ptBr["noEngines.intro"]).toContain("instalado no servidor");
  root.unmount();
});
