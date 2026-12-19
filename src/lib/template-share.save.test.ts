// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";

const relay = vi.hoisted(() => ({ serverFetch: vi.fn() }));
vi.mock("./relay-server", () => ({ serverFetch: relay.serverFetch }));

import { saveTemplateFolder } from "./template-share";

afterEach(() => { vi.restoreAllMocks(); relay.serverFetch.mockReset(); });

it("downloads the template as a .zip in a browser, and has no folder path to report", async () => {
  relay.serverFetch.mockResolvedValue({ ok: true, blob: async () => new Blob(["zip"]) });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:template", revokeObjectURL: () => {} }));
  const clicked: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this.download); });
  expect(await saveTemplateFolder({ id: "t1", name: "My: template!" })).toBeNull();
  expect(relay.serverFetch).toHaveBeenCalledWith("/api/share/t1/download");
  expect(clicked).toEqual(["My template.zip"]);
  vi.unstubAllGlobals();
});
