// What data_load may reach obeys the agents' internet access, at every hop (2026-12-23-06, Q746).
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AgentNetwork, AgentNetworkSource, DestinationEntry } from "../agent-network/policy.ts";
import { loadData, type DataContext, type LoadInput } from "../data/tools.ts";
import { DataFailure, type LoadFrom } from "../data/types.ts";
import { setReleaseSource, type InternalAddress } from "../internal-addresses.ts";
import { createLoadNetwork } from "./load-network.ts";

const servers: Server[] = [];
afterEach(() => {
  setReleaseSource(null);
  for (const server of servers.splice(0)) server.close();
});

/** `127.0.0.1` stands in for a public address, `127.0.0.2` for an internal one. */
const PUBLIC = { isBlocked: (address: string) => address !== "127.0.0.1" && address !== "93.184.216.34" };

async function fileServer(answer: (url: string) => { status: number; location?: string } = () => ({ status: 200 })) {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(request.url ?? "");
    const reply = answer(request.url ?? "");
    response.writeHead(reply.status, reply.location ? { location: reply.location } : {}).end("id\n1\n");
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { asked, port: (server.address() as AddressInfo).port };
}

function setup(policy: AgentNetwork, extra: { botAllow?: string[]; internal?: boolean; resolve?: (host: string) => Promise<Array<{ address: string; family: number }>>; source?: Partial<AgentNetworkSource> } = {}) {
  const reached: DestinationEntry[] = [];
  const denied: Array<DestinationEntry & { reason: string }> = [];
  const source: AgentNetworkSource = {
    policy: () => policy,
    botAllow: () => extra.botAllow,
    record: (entry) => reached.push(entry),
    denied: (entry) => denied.push(entry),
    ...extra.source,
  };
  const refused = vi.fn();
  const network = { ...createLoadNetwork({ source, bot: "ledger", person: "ana", internal: extra.internal ?? true, refused }), ...PUBLIC, ...(extra.resolve ? { resolve: extra.resolve } : {}) };
  return { network, reached, denied, refused };
}

/** A load whose download runs and whose attach is recorded; DuckDB itself is left out. */
function opening(network: object, attach: "fails" | "works" = "fails") {
  const statements: string[] = [];
  const downloads: string[] = [];
  const load = vi.fn(async (from: LoadFrom, _options: unknown, work: (loader: unknown) => Promise<unknown>) => {
    const folder = mkdtempSync(join(tmpdir(), "dmz-load-network-"));
    try {
      if (from.kind === "download") { await from.save(join(folder, "file.csv")); downloads.push("saved"); throw new Error("stop"); }
      return await work({ run: async (sql: string) => { statements.push(sql); if (sql.startsWith("ATTACH") && attach === "fails") throw new Error("stop"); return { rows: [] }; } });
    } finally { rmSync(folder, { recursive: true, force: true }); }
  });
  const ctx = { database: { listTables: async () => [], load }, signal: new AbortController().signal, connection: "bot", by: "bot", network } as unknown as DataContext;
  return { ctx, statements, downloads };
}

async function said(ctx: DataContext, input: LoadInput): Promise<string> {
  const error = await loadData(ctx, input).then(() => null, (thrown: unknown) => thrown);
  return error instanceof DataFailure ? error.error.message : "loaded";
}

const free: AgentNetwork = { mode: "free", destinations: [] };
const only = (...destinations: string[]): AgentNetwork => ({ mode: "allowlist", destinations });
const OUTSIDE = "outside the agents' allowed internet destinations";

describe("data_load under the agents' internet access", () => {
  it("refuses a destination outside the server's list, records it, and asks nothing of it", async () => {
    const { asked, port } = await fileServer();
    const { network, denied, refused, reached } = setup(only("example.com"));
    expect(await said(opening(network).ctx, { source: `http://127.0.0.1:${port}/a.csv` })).toContain(OUTSIDE);
    expect(asked).toEqual([]);
    expect(denied).toEqual([{ host: "127.0.0.1", port, bot: "ledger", person: "ana", reason: "outside-policy" }]);
    expect(refused).toHaveBeenCalledWith("outside-policy");
    expect(reached).toEqual([]);
  });

  it("lets a bot's own list narrow the Free mode", async () => {
    const { asked, port } = await fileServer();
    const { network, refused } = setup(free, { botAllow: ["example.com"] });
    expect(await said(opening(network).ctx, { source: `http://127.0.0.1:${port}/a.csv` })).toContain(OUTSIDE);
    expect(asked).toEqual([]);
    expect(refused).toHaveBeenCalledWith("outside-bot-list");
  });

  /** The list takes no loopback address, so a name stands for the local server. */
  const local = { resolve: async () => [{ address: "127.0.0.1", family: 4 }] };

  it("judges every redirect, and refuses one that leaves the list", async () => {
    const other = await fileServer();
    const { asked, port } = await fileServer(() => ({ status: 302, location: `http://other.example.org:${other.port}/b.csv` }));
    const { network } = setup(only("files.example.com"), local);
    const { ctx, downloads } = opening(network);
    expect(await said(ctx, { source: `http://files.example.com:${port}/a.csv` })).toContain(OUTSIDE);
    expect([asked, other.asked, downloads]).toEqual([["/a.csv"], [], []]);
  });

  it("still refuses a listed redirect to an internal address", async () => {
    const { asked, port } = await fileServer(() => ({ status: 302, location: "http://169.254.169.254/a.csv" }));
    const { network } = setup(only("files.example.com", "169.254.169.254"), local);
    const answer = await said(opening(network).ctx, { source: `http://files.example.com:${port}/a.csv` });
    expect(asked).toEqual(["/a.csv"]);
    expect(answer).toContain("public addresses only");
  });

  it("records, in Free mode, each hop's host and port and nothing else of the address", async () => {
    const other = await fileServer();
    const { port } = await fileServer(() => ({ status: 302, location: `http://127.0.0.1:${other.port}/private/b.csv?token=s3cret` }));
    const { network, reached } = setup(free);
    const { ctx, downloads } = opening(network);
    await said(ctx, { source: `http://bob:hunter2@127.0.0.1:${port}/reports/a.csv?key=k` });
    expect(downloads).toEqual(["saved"]);
    expect(reached).toEqual([{ host: "127.0.0.1", port, bot: "ledger", person: "ana" }, { host: "127.0.0.1", port: other.port, bot: "ledger", person: "ana" }]);
    expect(JSON.stringify(reached)).not.toMatch(/hunter2|s3cret|reports|private/);
  });

  it("says the same for a destination outside the list whether it exists or not", async () => {
    const { network } = setup(only("example.com"), { resolve: async (host) => (host === "real.example.net" ? [{ address: "93.184.216.34", family: 4 }] : []) });
    for (const scheme of ["http://%/a.csv", "postgres://bob@%/shop"]) {
      const real = await said(opening(network).ctx, { source: scheme.replace("%", "real.example.net") });
      const none = await said(opening(network).ctx, { source: scheme.replace("%", "none.example.net") });
      expect(real, scheme).toContain(OUTSIDE);
      expect(none, scheme).toBe(real);
    }
  });

  it("says a listed name cannot be found when it cannot", async () => {
    const { network } = setup(only("none.example.net"), { resolve: async () => [] });
    expect(await said(opening(network).ctx, { source: "http://none.example.net/a.csv" })).toContain("could not be found");
  });

  it.each<[string, AgentNetwork]>([["a listed", only("db.example.com:5432")], ["a Free-mode", free]])("opens a database on %s destination", async (_label, policy) => {
    const { network } = setup(policy, { resolve: async () => [{ address: "93.184.216.34", family: 4 }] });
    const { ctx, statements } = opening(network);
    await said(ctx, { source: "postgres://bob@db.example.com/shop" });
    expect(statements.at(-1)).toContain("ATTACH");
  });

  it("refuses a database outside the list, by its type's port, before anything is opened", async () => {
    const { network, refused } = setup(only("db.example.com:6000"), { resolve: async () => [{ address: "93.184.216.34", family: 4 }] });
    for (const source of ["postgres://bob@db.example.com/shop", "mysql://bob@db.example.com/shop"]) {
      const { ctx, statements } = opening(network);
      expect(await said(ctx, { source })).toContain(OUTSIDE);
      expect(statements).toEqual([]);
    }
    expect(refused).toHaveBeenCalledWith("outside-policy");
  });

  it("records a database once DuckDB has attached it", async () => {
    const { network, reached } = setup(free, { resolve: async () => [{ address: "93.184.216.34", family: 4 }] });
    await said(opening(network).ctx, { source: "postgres://bob:hunter2@db.example.com/shop" });
    expect(reached).toEqual([]);
    await said(opening(network, "works").ctx, { source: "postgres://bob:hunter2@db.example.com/shop", sheet: "public.orders" });
    expect(reached).toEqual([{ host: "db.example.com", port: 5432, bot: "ledger", person: "ana" }]);
  });

  const released: InternalAddress = { use: "data", scheme: "postgres", host: "10.0.0.5", port: 5432, addresses: ["10.0.0.5"] };

  it("needs no line in the server's list for an address released for data, and still obeys the bot's", async () => {
    setReleaseSource({ entries: () => [released], ownPort: () => false });
    const open = opening(setup(only("example.com")).network);
    await said(open.ctx, { source: "postgres://bob@10.0.0.5/shop" });
    expect(open.statements.at(-1)).toContain("ATTACH");
    const narrowed = opening(setup(free, { botAllow: ["example.com"] }).network);
    expect(await said(narrowed.ctx, { source: "postgres://bob@10.0.0.5/shop" })).toContain(OUTSIDE);
    expect(narrowed.statements).toEqual([]);
  });

  it("refuses everything when the policy cannot be read", async () => {
    const { asked, port } = await fileServer();
    const { network } = setup(free, { source: { policy: () => { throw new Error("unreadable"); } } });
    for (const source of [`http://127.0.0.1:${port}/a.csv`, "s3://bucket/a.csv"]) expect(await said(opening(network).ctx, { source }), source).toContain(OUTSIDE);
    expect(asked).toEqual([]);
  });

  it.each(["s3://bucket/a.csv", "gs://bucket/a.csv", "r2://bucket/a.csv", "az://account.blob.core.windows.net/box/a.csv", "az://box/a.csv", "hf://datasets/a/b/c.csv"])(
    "refuses %s while access is restricted, naming the https way", async (source) => {
      for (const [policy, botAllow] of [[only("s3.amazonaws.com", "storage.googleapis.com", "huggingface.co"), undefined], [free, ["example.com"]]] as const) {
        const { network, refused } = setup(policy, botAllow ? { botAllow: [...botAllow] } : {});
        const { ctx, statements } = opening(network);
        const answer = await said(ctx, { source, kind: "csv" });
        expect(answer).toContain("https://");
        expect(answer).toContain(OUTSIDE);
        expect(statements).toEqual([]);
        expect(refused).toHaveBeenCalled();
      }
    });

  it.each<[string, string]>([
    ["s3://bucket/a.csv", "s3.amazonaws.com"], ["gs://bucket/a.csv", "storage.googleapis.com"], ["r2://bucket/a.csv", "r2.cloudflarestorage.com"],
    ["az://account.blob.core.windows.net/box/a.csv", "account.blob.core.windows.net"], ["az://box/a.csv", "blob.core.windows.net"], ["hf://datasets/a/b/c.csv", "huggingface.co"],
  ])("loads %s in Free mode and records the provider's own domain", async (source, host) => {
    const { network, reached } = setup(free);
    const ctx = { database: { listTables: async () => [], load: async () => undefined }, sheet: {}, signal: new AbortController().signal, connection: "bot", by: "bot", network } as unknown as DataContext;
    await loadData(ctx, { source, kind: "csv" });
    expect(reached).toEqual([{ host, port: 443, bot: "ledger", person: "ana" }]);
  });
});
