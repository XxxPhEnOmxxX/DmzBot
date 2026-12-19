// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";

import { GROK_BUILD_PRICING_URL, PaidPlanNotice } from "./PaidPlanNotice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it("deixa o navegador abrir a página de planos num link comum", () => {
  act(() => root.render(createElement(PaidPlanNotice, { method: "login" })));
  const link = host.querySelector("a") as HTMLAnchorElement;
  expect(link.getAttribute("href")).toBe(GROK_BUILD_PRICING_URL);
  expect(link.target).toBe("_blank");
  expect(link.rel).toBe("noopener noreferrer");
  const click = new MouseEvent("click", { bubbles: true, cancelable: true });
  act(() => { link.dispatchEvent(click); });
  expect(click.defaultPrevented).toBe(false);
});
