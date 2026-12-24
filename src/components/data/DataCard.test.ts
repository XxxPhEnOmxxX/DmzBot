// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { ExportMenu, useExportMenu } from "./DataCard";

function Harness() {
  const exporter = useExportMenu("pepper", "thread-1", { cardId: "c_1" }, { current: null });
  return createElement("div", null,
    createElement(ExportMenu, { formats: ["csv", "xlsx"], busy: exporter.busy, onExport: (format) => void exporter.exportAs(format) }),
    exporter.notice && createElement("span", { role: exporter.notice.kind }, exporter.notice.text));
}

let host: HTMLDivElement;
let root: Root;
let downloads: Array<{ name: string; blob: Blob }>;
const fetched = vi.fn<typeof fetch>();
const choose = (label: string) => flushSync(() => [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === label)!.click());

beforeEach(() => {
  setLocale("en");
  downloads = [];
  fetched.mockReset();
  vi.stubGlobal("fetch", fetched);
  let pending: Blob;
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => { pending = blob as Blob; return "blob:export"; });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { downloads.push({ name: this.download, blob: pending }); });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  flushSync(() => root.render(createElement(Harness)));
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("exporting a result", () => {
  it("downloads the file the server answers, under the name it gave", async () => {
    fetched.mockResolvedValue(new Response("region,total\n", { headers: { "content-type": "text/csv", "content-disposition": 'attachment; filename="totals.csv"' } }));
    choose("CSV");
    await vi.waitFor(() => expect(host.querySelector('[role="status"]')?.textContent).toBe("Downloaded totals.csv"));
    expect(downloads).toHaveLength(1);
    expect(downloads[0]!.name).toBe("totals.csv");
    expect(await downloads[0]!.blob.text()).toBe("region,total\n");
    const [path, init] = fetched.mock.calls[0]!;
    expect(path).toBe("/api/bots/pepper/data/export?thread=thread-1");
    expect(init).toMatchObject({ method: "POST", body: JSON.stringify({ cardId: "c_1", format: "csv" }) });
    expect(new Headers(init!.headers).get("content-type")).toBe("application/json");
  });

  it("shows why it failed, in the person's language when the server names the sentence, and downloads nothing", async () => {
    fetched.mockResolvedValue(Response.json({ error: { code: "engine_busy", message: "busy" }, errorKey: "serverError.data.busy" }, { status: 503 }));
    setLocale("pt-br");
    choose("CSV");
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')).not.toBeNull());
    expect(host.querySelector('[role="alert"]')!.textContent).not.toContain("busy");
    fetched.mockResolvedValue(Response.json({ error: { code: "sql_error", message: "The export could not be written." } }, { status: 422 }));
    choose("CSV");
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')!.textContent).toContain("The export could not be written."));
    expect(downloads).toEqual([]);
  });

  it("does not take a success without a file name for a file", async () => {
    fetched.mockResolvedValue(Response.json({}));
    choose("CSV");
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')).not.toBeNull());
    expect(downloads).toEqual([]);
  });
});
