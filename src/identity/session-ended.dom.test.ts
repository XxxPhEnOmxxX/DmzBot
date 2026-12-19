// @vitest-environment happy-dom
// A session that ends while the app is open leads to the server's sign-in, never to the retired pairing page.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/lib/session-ended", async (actual) => ({ ...await actual<typeof import("@/lib/session-ended")>(), useSessionEnded: () => true }));

// Loading the whole app takes longer than one test is allowed, so it is done at collection.
const { default: App } = await import("../App");

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("reloads into sign-in when the session ends with the app open, and never offers a pairing code", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response("{}", { status: 401 })));
  const reload = vi.spyOn(location, "reload").mockImplementation(() => {});
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  flushSync(() => root.render(createElement(App)));
  await new Promise((done) => setTimeout(done, 0));
  expect(host.querySelector("input"), "the pairing page asks for a code").toBeNull();
  expect(reload).toHaveBeenCalledOnce();
  flushSync(() => root.unmount());
});
