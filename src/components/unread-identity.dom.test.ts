// @vitest-environment happy-dom
// Until /api/identity/me answers, nobody is known to hold anything: what takes a permission stays out.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetIdentity } from "@/identity/use-identity";
import { useMayMoveBots } from "./bot-sections";
import { useSettingsContext } from "./settings/settings-context";
import { pageById, type SettingsContext, type SettingsPageId } from "./settings/settings-index";

vi.mock("@/state/store-select", () => ({ useStoreSelector: () => undefined }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;

beforeEach(() => { forgetIdentity(); vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {}))); });
afterEach(() => { act(() => root?.unmount()); vi.unstubAllGlobals(); });

function read<T>(hook: () => T): T {
  let value: T;
  function Probe() { value = hook(); return null; }
  root = createRoot(document.createElement("div"));
  act(() => root!.render(createElement(Probe)));
  return value!;
}

describe("before /me answers", () => {
  it("moves no bot", () => { expect(read(useMayMoveBots)).toBe(false); });

  it("lists no Settings page that takes a permission", () => {
    const context: SettingsContext = read(useSettingsContext);
    const shown = (id: SettingsPageId) => pageById(id).when({ ...context, advanced: true });
    for (const id of ["devices", "ai", "desktops", "usage", "storage", "data", "features", "people", "security", "profiles", "audit"] as const) {
      expect(shown(id), id).toBe(false);
    }
    for (const id of ["overview", "bots", "vault", "transfer", "account", "app", "appearance"] as const) expect(shown(id), id).toBe(true);
  });
});
