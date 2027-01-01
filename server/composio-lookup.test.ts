// Spec 2026-12-27-97, section 2 and U2: which tools only look something up, against a loopback catalogue.
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { AppConfig } from "./config.ts";

const cfg = (apiKey: string) => ({ composio: { apiKey } }) as AppConfig;
const tool = (slug: string, ...tags: string[]) => ({ slug, name: slug.toLowerCase(), tags });

let server: Server, down = false;
const asked: string[] = [];
vi.mock("./composio.ts", () => ({ connectedServiceSlugs: async () => ["googlesheets"] }));
const { isLookupCall, isLookupTool, listLookupTools } = await import("./composio-lookup.ts");

beforeAll(async () => {
  server = createServer((req, res) => {
    asked.push(req.url!);
    if (down) { res.statusCode = 503; return res.end("{}"); }
    const second = req.url!.includes("cursor=next");
    res.end(JSON.stringify(second
      ? { items: [tool("GOOGLESHEETS_BATCH_GET", "readOnlyHint")] }
      : { items: [tool("GOOGLESHEETS_VALUES_UPDATE", "updateHint"), tool("GOOGLESHEETS_GET_AND_CLEAR", "readOnlyHint", "destructiveHint")], next_cursor: "next" }));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  vi.stubEnv("DMZ_COMPOSIO_API", `http://127.0.0.1:${(server.address() as { port: number }).port}`);
});
afterAll(() => { vi.unstubAllEnvs(); server.close(); });

describe("what only looks something up", () => {
  it("takes the catalogue's mark or a name that says so, and never a tool that runs anything or destroys", () => {
    expect(isLookupTool("GOOGLESHEETS_BATCH_GET", ["readOnlyHint"])).toBe(true);
    expect(isLookupTool("GOOGLESHEETS_BATCH_GET")).toBe(false);
    expect(isLookupTool("GMAIL_FETCH_EMAILS")).toBe(true);
    expect(isLookupTool("GOOGLESHEETS_GET_AND_CLEAR", ["readOnlyHint", "destructiveHint"])).toBe(false);
    expect(isLookupTool("COMPOSIO_PROXY_EXECUTE", ["readOnlyHint"])).toBe(false);
  });

  it("never takes a tool that writes for a lookup because its name starts with a read", () => {
    for (const slug of ["GOOGLESHEETS_FIND_REPLACE", "SLACK_FIND_OR_CREATE_CHANNEL", "HUBSPOT_GET_OR_CREATE_CONTACT", "NOTION_SEARCH_AND_UPDATE_PAGE"]) {
      expect(isLookupTool(slug), slug).toBe(false);
      expect(isLookupTool(slug, ["openWorldHint"]), slug).toBe(false);
    }
    expect(isLookupTool("GOOGLESHEETS_LOOKUP_ROW", ["updateHint"])).toBe(false);
    expect(isLookupTool("GITHUB_LIST_UPDATE_REQUESTS", ["readOnlyHint"])).toBe(true);
  });

  it("reads an app's catalogue by the app alone, every page, once while it is fresh", async () => {
    asked.length = 0;
    expect(await listLookupTools(cfg("ak_one"))).toEqual({ tools: { googlesheets: [{ slug: "GOOGLESHEETS_BATCH_GET", name: "googlesheets_batch_get" }] }, complete: true });
    expect(await isLookupCall(cfg("ak_one"), "GOOGLESHEETS_BATCH_GET")).toBe(true);
    expect(await isLookupCall(cfg("ak_one"), "GOOGLESHEETS_VALUES_UPDATE")).toBe(false);
    expect(asked).toEqual(["/tools?toolkit_slug=googlesheets&limit=1000", "/tools?toolkit_slug=googlesheets&limit=1000&cursor=next"]);
  });

  it("keeps a catalogue that did not answer for half a minute, going by the name meanwhile", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      down = true;
      asked.length = 0;
      expect(await isLookupCall(cfg("ak_three"), "GOOGLESHEETS_SEARCH_SPREADSHEETS")).toBe(true);
      down = false;
      vi.advanceTimersByTime(29_000);
      expect(await isLookupCall(cfg("ak_three"), "GOOGLESHEETS_BATCH_GET")).toBe(false);
      expect(await listLookupTools(cfg("ak_three"))).toEqual({ tools: {}, complete: false });
      expect(asked).toHaveLength(1);
      vi.advanceTimersByTime(2_000);
      expect(await isLookupCall(cfg("ak_three"), "GOOGLESHEETS_BATCH_GET")).toBe(true);
    } finally { down = false; vi.useRealTimers(); }
  });

  it("goes by the name alone when the catalogue does not answer, and says the list is not whole", async () => {
    down = true;
    try {
      expect(await listLookupTools(cfg("ak_two"))).toEqual({ tools: {}, complete: false });
      expect(await isLookupCall(cfg("ak_two"), "GOOGLESHEETS_BATCH_GET")).toBe(false);
      expect(await isLookupCall(cfg("ak_two"), "GOOGLESHEETS_SEARCH_SPREADSHEETS")).toBe(true);
      expect(await isLookupCall(cfg("ak_two"), "GOOGLESHEETS_FIND_REPLACE")).toBe(false);
    } finally { down = false; }
  });
});
