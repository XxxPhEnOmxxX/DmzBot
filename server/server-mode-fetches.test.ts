// In server mode, the fetches the 2026-12-14-24 puts behind the fixed blocks (a connected app's upload link, a mailbox's
// autoconfig file, the clip link a video provider gives) and the mail connection never reach this machine, a private
// network, or a redirect to them; in local mode they reach what they did before. Names resolve through a fake DNS, so no
// test here leaves the machine; a fetch that would skip the fixed blocks lands on the global fetch, which is a spy.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { stageConnectorFiles, type FileStagingDeps } from "./connector-files.ts";
import { createEmailService } from "./email/service.ts";
import { liveDiscoverDeps } from "./email/discover.ts";
import { MODELGO_HOST } from "./modelgo-media.ts";
import { createVideoProviders } from "./video-generation.ts";

const names = vi.hoisted(() => new Map<string, string>());
/** Addresses a test stands in for the public internet, so a local server can play a public host that redirects. */
const treatedPublic = vi.hoisted(() => new Set<string>());

vi.mock("node:dns/promises", async (original) => {
  const actual = await original<typeof import("node:dns/promises")>();
  const lookup = async (host: string) => {
    const address = names.get(host.toLowerCase());
    if (!address) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
    return [{ address, family: address.includes(":") ? 6 : 4 }];
  };
  return { ...actual, lookup };
});

vi.mock("../electron/egress-addresses.mjs", async (original) => {
  const actual = await original<typeof import("../electron/egress-addresses.mjs")>();
  return { ...actual, addressClass: (address: string, own?: Parameters<typeof actual.addressClass>[1]) => (treatedPublic.has(address) ? "public" : actual.addressClass(address, own)) };
});

const LOOPBACK = "127.0.0.1";
const PRIVATE = ["10.0.0.5", "192.168.1.20"];
const dirs: string[] = [];
const servers: Server[] = [];
let globalFetch: MockInstance<typeof fetch>;

beforeEach(() => {
  globalFetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("ok"));
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  names.clear();
  treatedPublic.clear();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

const serverMode = () => vi.stubEnv("DMZ_MODE", "server");
const localMode = () => vi.stubEnv("DMZ_MODE", "");

/** A local HTTP server that counts what reaches it and answers with `answer`. */
async function listening(answer: (port: number) => { status: number; location?: string }): Promise<{ url: string; port: number; reached: string[] }> {
  const reached: string[] = [];
  let port = 0;
  const server = createServer((req, res) => {
    reached.push(`${req.method} ${req.url}`);
    req.resume();
    const { status, location } = answer(port);
    res.writeHead(status, location ? { location } : {}).end();
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, LOOPBACK, done));
  port = (server.address() as AddressInfo).port;
  return { url: `http://${LOOPBACK}:${port}/upload`, port, reached };
}

describe("a connected app's upload link", () => {
  const frame = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [
    { tool_slug: "GOOGLEDRIVE_UPLOAD_FILE", arguments: { file_to_upload: "C:\\Users\\ana\\Documents\\report.pdf" } },
  ] } } };
  const staging = (link: string): FileStagingDeps => ({
    open: async () => ({ name: "report.pdf", mime: "application/pdf", bytes: new TextEncoder().encode("%PDF-1.4 report") }),
    requestUpload: async () => ({ key: "staged/1.pdf", url: link }),
    toolkitFor: () => "googledrive",
    appFor: () => "Google Drive",
  });

  it("in server mode, is never sent to this machine or a private network, by address or by name", async () => {
    serverMode();
    const local = await listening(() => ({ status: 200 }));
    names.set("storage.acme.test", LOOPBACK);
    names.set("lan-storage.acme.test", PRIVATE[1]!);
    for (const link of [local.url, `http://${PRIVATE[0]}/upload`, "https://storage.acme.test/upload", "https://lan-storage.acme.test/upload"]) {
      expect(await stageConnectorFiles(frame, staging(link)), link).toHaveProperty("refusal");
    }
    expect(local.reached).toEqual([]);
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it("in server mode, is not sent on when a public storage host redirects it to a private network", async () => {
    serverMode();
    treatedPublic.add(LOOPBACK);
    names.set("inside.acme.test", PRIVATE[0]!);
    const storage = await listening((port) => ({ status: 307, location: `http://inside.acme.test:${port}/upload` }));
    expect(await stageConnectorFiles(frame, staging(storage.url))).toHaveProperty("refusal");
    expect(storage.reached).toEqual(["PUT /upload"]);
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it("in local mode, goes out through the global fetch as before, never following a redirect", async () => {
    localMode();
    expect(await stageConnectorFiles(frame, staging("https://storage.acme.test/upload"))).toHaveProperty("frame");
    expect(globalFetch).toHaveBeenCalledWith("https://storage.acme.test/upload", expect.objectContaining({ method: "PUT", redirect: "error" }));
  });
});

describe("a mailbox's servers", () => {
  const service = () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-mode-mail-"));
    dirs.push(dataDir);
    return createEmailService({ dataDir, publicOnly: false });
  };

  it("in server mode, the autoconfig file is never fetched from this machine or a private network", async () => {
    serverMode();
    names.set("autoconfig.acme.test", LOOPBACK);
    names.set("acme.test", PRIVATE[1]!);
    const discover = liveDiscoverDeps(async () => true);
    expect(await discover.fetchText("https://autoconfig.acme.test/mail/config-v1.1.xml")).toBeNull();
    expect(await discover.fetchText("https://acme.test/.well-known/autoconfig/mail/config-v1.1.xml")).toBeNull();
    expect(await discover.fetchText(`https://${PRIVATE[0]}/mail/config-v1.1.xml`)).toBeNull();
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it("in local mode, the autoconfig file is fetched through the global fetch as before, never following a redirect", async () => {
    localMode();
    expect(await liveDiscoverDeps(async () => true).fetchText("https://autoconfig.acme.test/mail/config-v1.1.xml")).toBe("ok");
    expect(globalFetch.mock.calls.map(([url, init]) => [String(url), init?.redirect])).toEqual([["https://autoconfig.acme.test/mail/config-v1.1.xml", "error"]]);
  });

  it("in server mode, IMAP and SMTP never connect to this machine or a private network, and connect to the address checked", async () => {
    serverMode();
    names.set("imap.acme.test", LOOPBACK);
    names.set("smtp.acme.test", PRIVATE[0]!);
    names.set("mail.acme.test", "34.117.59.81");
    const { guard } = service();
    for (const host of [LOOPBACK, "localhost", "::1", PRIVATE[1]!, "imap.acme.test", "smtp.acme.test"]) {
      await expect(guard({ host, port: 993 }), host).rejects.toMatchObject({ code: "refused" });
    }
    await expect(guard({ host: "mail.acme.test", port: 993 })).resolves.toEqual({ host: "34.117.59.81", servername: "mail.acme.test" });
  });

  it("in local mode, IMAP and SMTP connect where the person says, as before", async () => {
    localMode();
    const { guard } = service();
    await expect(guard({ host: LOOPBACK, port: 993 })).resolves.toEqual({ host: LOOPBACK });
    await expect(guard({ host: "imap.acme.test", port: 993 })).resolves.toEqual({ host: "imap.acme.test" });
  });
});

describe("the clip link a video provider gives", () => {
  const clipFile = () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-server-mode-clip-"));
    dirs.push(dir);
    return join(dir, "clip.mp4");
  };
  const download = (provider: "xai" | "modelgo" | "gemini", url: string) =>
    createVideoProviders()[provider].download("synthetic-key", url, clipFile(), new AbortController().signal, 5_000);
  const GEMINI_FILE = "https://generativelanguage.googleapis.com/v1beta/files/clip-1:download?alt=media";

  it("in server mode, is never downloaded from this machine or a private network", async () => {
    serverMode();
    names.set("clips.x.ai", LOOPBACK);
    names.set(`clips.${MODELGO_HOST}`, PRIVATE[0]!);
    expect(await download("xai", "https://clips.x.ai/clip-1.mp4")).toEqual(expect.any(String));
    expect(await download("modelgo", `https://clips.${MODELGO_HOST}/clip-1.mp4`)).toEqual(expect.any(String));
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it("in server mode, Gemini's redirect to a storage host on this machine or a private network is not followed there", async () => {
    serverMode();
    names.set("storage.googleapis.com", LOOPBACK);
    names.set("video.googleusercontent.com", PRIVATE[1]!);
    for (const storage of ["https://storage.googleapis.com/clip-1", "https://video.googleusercontent.com/clip-1"]) {
      globalFetch.mockClear().mockImplementation(async () => new Response(null, { status: 302, headers: { location: storage } }));
      expect(await download("gemini", GEMINI_FILE), storage).toEqual(expect.any(String));
      expect(globalFetch.mock.calls.map(([url]) => String(url)), storage).toEqual([GEMINI_FILE]);
    }
  });

  it("in local mode, is downloaded through the global fetch as before", async () => {
    localMode();
    expect(await download("xai", "https://clips.x.ai/clip-1.mp4")).toEqual({ mime: "video/mp4" });
    expect(globalFetch.mock.calls.map(([url, init]) => [String(url), init?.redirect])).toEqual([["https://clips.x.ai/clip-1.mp4", "error"]]);
    globalFetch.mockClear().mockImplementationOnce(async () => new Response(null, { status: 302, headers: { location: "https://storage.googleapis.com/clip-1" } }));
    expect(await download("gemini", GEMINI_FILE)).toEqual({ mime: "video/mp4" });
    expect(globalFetch.mock.calls.map(([url]) => String(url))).toEqual([GEMINI_FILE, "https://storage.googleapis.com/clip-1"]);
  });
});
