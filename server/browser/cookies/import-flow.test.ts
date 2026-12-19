import { describe, expect, it } from "vitest";

import { CdpBrowser } from "../cdp/browser.ts";
import { FakeChrome } from "../testing/fake-chrome.ts";
import { cdpCookie, cdpSink } from "./sinks.ts";

const LATER = Math.floor(Date.now() / 1000) + 86_400 * 30;

describe("writing into a launched Chrome", () => {
  it("sends CDP cookie params, retries a refused batch one by one, and counts what Chrome refused", async () => {
    const sent: Array<Record<string, unknown>> = [];
    const sink = cdpSink(async (_method, params) => {
      const cookies = params.cookies as Array<Record<string, unknown>>;
      sent.push(params);
      if (cookies.some((cookie) => cookie.name === "bad")) throw new Error("Invalid cookie fields");
    });
    const base = { path: "/", secure: true, httpOnly: false, sameSite: "lax" as const };
    const result = await sink.write([
      { ...base, url: "https://a.test/", name: "good", value: "1", domain: ".a.test", expirationDate: LATER },
      { ...base, url: "https://a.test/", name: "bad", value: "2" },
    ]);
    expect(result).toEqual({ written: 1, refused: 1 });
    expect(sent).toHaveLength(3);
    expect(cdpCookie({ ...base, url: "https://a.test/x", name: "h", value: "v", sameSite: "unspecified" })).toEqual({ name: "h", value: "v", url: "https://a.test/x", path: "/", secure: true, httpOnly: false });
    expect(cdpCookie({ ...base, url: "https://a.test/", name: "d", value: "v", domain: ".a.test", sameSite: "no_restriction", expirationDate: 5 })).toEqual({ name: "d", value: "v", domain: ".a.test", path: "/", secure: true, httpOnly: false, sameSite: "None", expires: 5 });
  });
});

describe("the launched Chrome's driver", () => {
  it("lets a browser-level Storage.setCookies through its method guard", async () => {
    const chrome = new FakeChrome();
    const browser = await CdpBrowser.connect(chrome, { headless: true, downloadDir: null, permissions: false, viewport: null });
    const sink = cdpSink((method, params) => browser.connection.root.send(method, params));
    expect(await sink.write([{ url: "https://a.test/", name: "n", value: "v", domain: ".a.test", path: "/", secure: true, httpOnly: true, sameSite: "lax", expirationDate: LATER }])).toEqual({ written: 1, refused: 0 });
    expect(chrome.sent.filter((sent) => sent.method === "Storage.setCookies").map((sent) => sent.sessionId)).toEqual([null]);
    browser.disconnect();
  });
});
