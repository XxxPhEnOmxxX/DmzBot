// The browser a bot's subjects share (server/browser/audience.ts, `--entry-`): the sign-in is common, and each subject's
// turn sees only the tabs and downloads it opened, until the turn ends (Q557).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import type { Backend } from "./backends.ts";
import { CdpBrowser } from "./cdp/browser.ts";
import { BrowserService } from "./service.ts";
import { FakeBackend, FakeChrome } from "./testing/fake-chrome.ts";

const open: Array<{ service: BrowserService; dataDir: string }> = [];
afterEach(async () => {
  for (const { service, dataDir } of open.splice(0)) { try { await service.closeAll(); } finally { await removeTempDir(dataDir); } }
});

const KEY = "bot:scout--entry-0123456789abcdef";
const SHARED = { key: KEY, session: "bot-scout--entry-0123456789abcdef" };
type Turn = { threadId: string; generation: string };
const ONE: Turn = { threadId: "s-1", generation: "g-1" }, TWO: Turn = { threadId: "s-2", generation: "g-1" };
type Result = { content: Array<{ text?: string }>; isError?: boolean };

function setup({ startUrls, notice }: { startUrls?: string[]; notice?: () => string | null } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-subject-tabs-"));
  const chromes: FakeChrome[] = [], opened: Array<{ fresh?: boolean }> = [];
  const backend: Backend = {
    kind: "local", caps: new FakeBackend().caps,
    async open(request) {
      opened.push(request);
      const chrome = new FakeChrome({ documents: (url) => ({ title: `Title of ${url}`, text: `Text of ${url}`, elements: [] }), ...(startUrls ? { startUrls } : {}) });
      chromes.push(chrome);
      const browser = await CdpBrowser.connect(chrome, { downloadDir: request.downloadDir });
      return { browser, pid: null, version: "153.0.0.0", exited: new Promise<void>((resolve) => chrome.onClose(() => resolve())), close: () => browser.close() };
    },
  };
  const service = new BrowserService({ dataDir, backend: () => backend, maxRunning: 1, idleMs: () => 60_000, ...(notice ? { egressNotice: notice } : {}) });
  open.push({ service, dataDir });
  const call = async (turn: Turn | null, name: string, args: Record<string, unknown> = {}) => {
    const ctx = turn ? { ...turn, botId: "scout", botName: "Scout", turnId: () => null, record: false } : undefined;
    const result = await service.agentRpc(SHARED, "tools/call", { name: `agent_browser_${name}`, arguments: args }, undefined, "scout", ctx) as Result;
    return { error: result.isError === true, text: result.content.map((part) => part.text ?? "").join("\n") };
  };
  const status = async (turn: Turn) => JSON.parse((await call(turn, "status")).text.split("\n")[0]!) as { url: string | null; tabs: Array<{ tab: string; url: string }>; downloads: Array<{ fileName: string; path: string }> };
  const profile = () => service.profile(SHARED);
  /** A download the tab in `turn`'s front starts; it finishes unless `partial`. */
  const download = async (turn: Turn, name: string, partial = false) => {
    const tab = profile().tabs.get((await status(turn)).tabs.at(-1)!.tab)!, root = profile().run!.browser.connection.root;
    writeFileSync(join(profile().downloadDir, name), "sardine");
    root.emit("Browser.downloadWillBegin", { guid: name, suggestedFilename: name, frameId: tab.page.frames.mainFrameId, url: "https://one.example/file" });
    if (!partial) root.emit("Browser.downloadProgress", { guid: name, state: "completed", receivedBytes: 7 });
    return profile().run!.browser.downloads!.list().find((candidate) => candidate.guid === name)!;
  };
  return { service, call, status, profile, download, chromes, opened };
}

describe("a browser the subjects of a bot share", () => {
  it("lists for each subject its own tabs only, with its own in front", async () => {
    const { call, status } = setup();
    await call(ONE, "open", { url: "https://one.example/a" });
    expect((await status(TWO)).tabs).toEqual([]);
    await call(TWO, "open", { url: "https://two.example/b" });
    expect(await status(ONE)).toMatchObject({ url: "https://one.example/a", tabs: [{ url: "https://one.example/a" }] });
    expect(await status(TWO)).toMatchObject({ url: "https://two.example/b", tabs: [{ url: "https://two.example/b" }] });
  });

  it("opens a page beside another subject's, never over it", async () => {
    const { call, profile } = setup();
    await call(ONE, "open", { url: "https://one.example/a" });
    await call(TWO, "open", { url: "https://two.example/b" });
    expect(profile().tabs.list().map((tab) => tab.page.url())).toEqual(expect.arrayContaining(["https://one.example/a", "https://two.example/b"]));
  });

  it.each([
    ["status", {}], ["snapshot", {}], ["read", {}], ["screenshot", {}], ["open", { url: "https://two.example/" }], ["navigate", { action: "back" }], ["click", { x: 1, y: 1 }],
    ["type", { text: "x" }], ["press", { key: "Enter" }], ["scroll", {}], ["wait", { ms: 1 }], ["eval", { expression: "document.title" }], ["dialog", { accept: true }],
    ["tabs", { action: "switch" }], ["tabs", { action: "close" }], ["close", {}],
  ] as const)("answers %s on another subject's tab as on one that never existed", async (name, args) => {
    const { call, status, profile } = setup();
    await call(ONE, "open", { url: "https://one.example/a" });
    const { tab } = (await status(ONE)).tabs[0]!;
    const refused = await call(TWO, name, { ...args, tab });
    expect(refused).toEqual({ error: true, text: expect.stringContaining(`There is no tab ${tab}.`) });
    expect(refused.text).not.toContain("one.example");
    expect(profile().tabs.get(tab)?.page.url()).toBe("https://one.example/a");
  });

  it("closes a subject's own tabs when it closes the browser, not another's", async () => {
    const { call, status } = setup();
    await call(ONE, "open", { url: "https://one.example/a" });
    await call(TWO, "open", { url: "https://two.example/b" });
    expect((await call(TWO, "close")).error).toBe(false);
    expect((await status(TWO)).tabs).toEqual([]);
    expect((await status(ONE)).tabs).toMatchObject([{ url: "https://one.example/a" }]);
  });

  it("shows a download only to the subject whose tab started it", async () => {
    const { service, call, status, download } = setup();
    await call(ONE, "open", { url: "https://one.example/a" });
    await call(TWO, "open", { url: "https://two.example/b" });
    const file = await download(ONE, "one.txt");
    expect((await status(ONE)).downloads.map((entry) => entry.fileName)).toEqual(["one.txt"]);
    expect((await status(TWO)).downloads).toEqual([]);
    expect(service.download(SHARED.session, file.id), "and to no one from outside a turn").toBeUndefined();
  });

  it("closes the turn's tabs and deletes its downloads when it ends, and leaves another subject's", async () => {
    const { service, call, status, download, profile } = setup();
    await call(ONE, "open", { url: "https://one.example/a" });
    const file = await download(ONE, "one.txt");
    await call(TWO, "open", { url: "https://two.example/b" });
    const kept = await download(TWO, "two.txt");
    await service.endTurn(ONE);
    expect(await status(ONE)).toMatchObject({ url: null, tabs: [], downloads: [] });
    expect(existsSync(file.path!)).toBe(false);
    expect(profile().tabs.list().map((tab) => tab.page.url())).not.toContain("https://one.example/a");
    expect((await status(TWO)).tabs).toMatchObject([{ url: "https://two.example/b" }]);
    expect(existsSync(kept.path!)).toBe(true);
  });

  it("cancels a download still running when the turn ends, and keeps no part of it", async () => {
    const { service, call, download, profile, chromes } = setup();
    await call(ONE, "open", { url: "https://one.example/a" });
    await download(ONE, "slow.bin", true);
    await service.endTurn(ONE);
    expect(chromes[0]!.sent).toContainEqual(expect.objectContaining({ method: "Browser.cancelDownload", params: { guid: "slow.bin" } }));
    expect(readdirSync(profile().downloadDir)).toEqual([]);
  });

  it("hides the turn's tabs at once when it ends, before Chrome has closed them", async () => {
    const { service, call, status, chromes } = setup();
    await call(ONE, "open", { url: "https://one.example/a" });
    chromes[0]!.hang = (method) => method === "Target.closeTarget";
    void service.endTurn(ONE).catch(() => undefined);
    expect((await status(ONE)).tabs).toEqual([]);
  });

  it("closes a tab the page of an ended turn opens late", async () => {
    const { service, call, status, profile, chromes } = setup();
    await call(ONE, "open", { url: "https://one.example/a" });
    const opener = [...chromes[0]!.pages.values()].find((page) => page.url === "https://one.example/a")!;
    chromes[0]!.hang = (method) => method === "Target.closeTarget";
    void service.endTurn(ONE).catch(() => undefined);
    chromes[0]!.hang = () => false;
    chromes[0]!.popup(opener, "https://one.example/late");
    await vi.waitFor(() => expect(profile().tabs.list().map((tab) => tab.page.url())).not.toContain("https://one.example/late"));
    expect((await status(TWO)).tabs).toEqual([]);
  });

  it("gives a popup to the subject whose page opened it", async () => {
    const { call, status, chromes } = setup();
    await call(ONE, "open", { url: "https://one.example/a" });
    await call(TWO, "open", { url: "https://two.example/b" });
    chromes[0]!.popup([...chromes[0]!.pages.values()].find((page) => page.url === "https://one.example/a")!, "https://one.example/popup");
    await vi.waitFor(async () => expect((await status(ONE)).tabs.map((tab) => tab.url)).toContain("https://one.example/popup"));
    expect((await status(TWO)).tabs.map((tab) => tab.url)).toEqual(["https://two.example/b"]);
  });

  it("starts on a blank tab, never on the pages of the last session, and names none of them", async () => {
    const { service, call, opened } = setup({ startUrls: ["https://one.example/left-open"] });
    await call(ONE, "open", { url: "https://one.example/a" });
    await service.closeUnused(SHARED.session);
    const again = await call(TWO, "open", { url: "https://two.example/b" });
    expect(opened.map((request) => request.fresh)).toEqual([true, true]);
    expect(again.text).not.toContain("one.example");
  });

  it("keeps the sign-ins: ending a turn does not close Chrome, and the subjects run in one", async () => {
    const { service, call, chromes } = setup();
    await call(ONE, "open", { url: "https://one.example/a" });
    await service.endTurn(ONE);
    await call(TWO, "open", { url: "https://two.example/b" });
    expect(chromes).toHaveLength(1);
    expect(chromes[0]!.sent.map((entry) => entry.method)).not.toContain("Target.createBrowserContext");
  });

  it("leaves a new turn of the same conversation alone when the one before it ends late", async () => {
    const { service, call, status } = setup();
    const next = { ...ONE, generation: "g-2" };
    await call(ONE, "open", { url: "https://one.example/a" });
    await call(next, "open", { url: "https://one.example/b" });
    await service.endTurn(ONE);
    expect((await status(next)).tabs).toMatchObject([{ url: "https://one.example/b" }]);
  });

  it("names a host the network gate refused only to a turn that has the browser alone", async () => {
    let line: string | null = null;
    const { call } = setup({ notice: () => { const said = line; line = null; return said; } });
    await call(ONE, "open", { url: "https://one.example/a" });
    line = "The page tried to reach alone.example.";
    expect((await call(ONE, "snapshot")).text).toContain("alone.example");
    await call(TWO, "open", { url: "https://two.example/b" });
    line = "The page tried to reach either.example.";
    expect((await call(TWO, "snapshot")).text).not.toContain("either.example");
  });

  it("fills a saved login on the tab of the turn that asked, though another's is in front", async () => {
    const { service, call } = setup();
    await call(ONE, "open", { url: "https://one.example/a" });
    await call(TWO, "open", { url: "https://two.example/b" });
    const deps = service.loginDeps(SHARED);
    const read = () => deps.engine(["get", "url"]);
    const ctx = { ...ONE, botId: "scout", botName: "Scout", turnId: () => null, record: false };
    let seen: unknown;
    await service.withSecretInput(SHARED, async () => { seen = await read(); return { ok: true, text: "" }; }, ctx);
    expect(seen).toEqual({ url: "https://one.example/a" });
    expect(await read(), "outside a sign-in it reads no one's page").toBeNull();
  });

  it("pictures no page from outside a turn", async () => {
    const { service, call } = setup();
    await call(ONE, "open", { url: "https://one.example/a" });
    await expect(service.previewFrame(SHARED.session)).rejects.toThrow();
    expect(service.pageUrl(SHARED.session)).toBeNull();
  });

  it("refuses a call that names no turn", async () => {
    const { call } = setup();
    await expect(call(null, "status")).rejects.toThrow(/which conversation/);
  });
});

it("deletes at start the downloads a stop left in a subjects' browser, and no other browser's", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-subject-tabs-"));
  const options = { dataDir, backend: () => new FakeBackend(), maxRunning: 1, idleMs: () => 60_000 };
  const before = new BrowserService(options);
  const file = (target: { key: string; session: string }) => join(before.profile(target).downloadDir, "id", "a.txt");
  const files = [file(SHARED), file({ key: "bot:scout", session: "bot-scout" })];
  for (const path of files) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, "sardine"); }
  open.push({ service: new BrowserService(options), dataDir });
  expect(files.map((path) => existsSync(path))).toEqual([false, true]);
});

it("starts no Chrome and opens no tab for a turn that never used the browser", async () => {
  const { service, call, opened, chromes } = setup();
  await service.endTurn(ONE);
  expect(opened).toEqual([]);
  await call(TWO, "open", { url: "https://two.example/b" });
  const sent = chromes[0]!.sent.length;
  await service.endTurn(ONE);
  expect(chromes[0]!.sent).toHaveLength(sent);
});

it("changes nothing for a browser that is not the subjects'", async () => {
  const { service, chromes, opened } = setup();
  const target = { key: "bot:scout", session: "bot-scout" };
  const status = async (turn?: Turn) => {
    const ctx = turn && { ...turn, botId: "scout", botName: "Scout", turnId: () => null, record: false };
    const result = await service.agentRpc(target, "tools/call", { name: "agent_browser_status", arguments: {} }, undefined, "scout", ctx) as Result;
    return JSON.parse(result.content[0]!.text!.split("\n")[0]!) as { url: string; tabs: unknown[]; downloads: Array<{ fileName: string }> };
  };
  await service.agentRpc(target, "tools/call", { name: "agent_browser_open", arguments: { url: "https://one.example/a" } });
  const run = service.profile(target).run!, root = run.browser.connection.root;
  writeFileSync(join(service.profile(target).downloadDir, "g"), "sardine");
  root.emit("Browser.downloadWillBegin", { guid: "g", suggestedFilename: "one.txt" });
  root.emit("Browser.downloadProgress", { guid: "g", state: "completed", receivedBytes: 7 });
  const file = run.browser.downloads!.list()[0]!, sent = chromes[0]!.sent.length;
  await service.endTurn(ONE);
  expect(chromes[0]!.sent, "the end of a turn tells its Chrome nothing").toHaveLength(sent);
  expect(opened.map((request) => request.fresh)).toEqual([false]);
  for (const turn of [undefined, ONE, TWO]) expect(await status(turn)).toMatchObject({ url: "https://one.example/a", tabs: [{}], downloads: [{ fileName: "one.txt" }] });
  expect(service.download(target.session, file.id)?.path).toBe(file.path);
  expect(service.pageUrl(target.session)).toBe("https://one.example/a");
});
