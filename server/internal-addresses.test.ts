import { BlockList } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import {
  ADDRESS_USES, addressText, checkInternalAddress, internalAddressSchema, parseInternalAddress, released, releases, setReleaseSource,
  type AddressTarget, type AddressUse, type InternalAddress,
} from "./internal-addresses.ts";

const own = new BlockList();
own.addAddress("203.0.113.10");
const noDmzPort = () => false;
const answers = (map: Record<string, string[]>) => async (host: string) => (map[host] ?? []).map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
const check = (text: string, map: Record<string, string[]> = {}, ownPort: (port: number) => boolean = noDmzPort) =>
  checkInternalAddress("apps", text, { resolve: answers(map), ownPort, own });

describe("an exact internal address", () => {
  it("is a scheme, a host and a port, nothing more", () => {
    expect(parseInternalAddress("https://Postiz.Empresa.local.:4007/")).toEqual({ scheme: "https", host: "postiz.empresa.local", port: 4007 });
    expect(parseInternalAddress("http://[fd00::5]:5000")).toEqual({ scheme: "http", host: "fd00::5", port: 5000 });
    expect(parseInternalAddress("https://intranet")).toEqual({ scheme: "https", host: "intranet", port: 443 });
    expect(addressText({ scheme: "http", host: "fd00::5", port: 5000 })).toBe("http://[fd00::5]:5000");
    for (const text of ["postiz:4007", "ftp://10.0.0.5", "http://10.0.0.0/24", "http://*.empresa.local:80", "http://u:p@10.0.0.5:80", "http://10.0.0.5:80/api", "http://10.0.0.5:80?x=1", "http://10.0.0.5:0", ""]) {
      expect(parseInternalAddress(text), text).toBeNull();
    }
  });

  it("is saved with every address it resolves to", async () => {
    expect(await check("https://postiz.local:4007", { "postiz.local": ["10.0.0.5", "fd00::5"] })).toEqual({
      ok: true,
      entry: { use: "apps", scheme: "https", host: "postiz.local", port: 4007, addresses: ["10.0.0.5", "fd00::5"] },
    });
    expect(await check("http://127.0.0.1:4007")).toMatchObject({ ok: true });
    // this machine's own public address
    expect(await check("https://203.0.113.10:4007")).toMatchObject({ ok: true });
    expect(await check("https://nowhere.local:4007")).toEqual({ ok: false, reason: "unresolved" });
  });

  it.each([
    ["cloud metadata", "169.254.169.254"], ["AWS IPv6 metadata", "fd00:ec2::254"], ["Alibaba metadata", "100.100.100.200"],
    ["link-local", "169.254.3.4"], ["link-local IPv6", "fe80::1"], ["reserved", "0.0.0.0"], ["benchmarking", "198.18.0.1"],
    ["multicast", "224.0.0.1"], ["Fly's private network", "fdaa::3"], ["mapped metadata", "::ffff:169.254.169.254"],
  ])("is never %s", async (_name, address) => {
    expect(await check("https://name.local:4007", { "name.local": ["10.0.0.5", address] })).toEqual({ ok: false, reason: "never" });
  });

  it.each([2375, 2376, 5432, 3306, 6379, 27017, 9200, 2019])("is never port %i", async (port) => {
    expect(await check(`https://10.0.0.5:${port}`)).toEqual({ ok: false, reason: "port" });
  });

  it("is never one of DmzBot's own ports", async () => {
    expect(await check("http://127.0.0.1:8799", {}, (port) => port === 8799)).toEqual({ ok: false, reason: "dmz" });
  });
});

describe("what a saved address releases", () => {
  const entry: InternalAddress = { use: "apps", scheme: "https", host: "postiz.local", port: 4007, addresses: ["10.0.0.5"] };
  const target: AddressTarget = { scheme: "https", host: "postiz.local", port: 4007 };
  const open = (to = target, addresses = ["10.0.0.5"], entries: InternalAddress[] = [entry], use: "apps" | "browser" = "apps", ownPort = noDmzPort) =>
    releases(entries, use, to, addresses, ownPort, own);

  it("is that exact scheme, host and port, while every address is one saved", () => {
    expect(open()).toBe(true);
    expect(open({ ...target, host: "POSTIZ.local." })).toBe(true);
    expect(open({ ...target, port: 4008 })).toBe(false);
    expect(open({ ...target, host: "other.local" })).toBe(false);
    expect(open({ ...target, scheme: "http" })).toBe(false);
    expect(open(target, ["10.0.0.6"])).toBe(false);
    expect(open(target, ["10.0.0.5", "10.0.0.6"])).toBe(false);
    expect(open(target, [])).toBe(false);
  });

  it("is only for its own list", () => {
    expect(open(target, ["10.0.0.5"], [entry], "browser")).toBe(false);
    expect(open(target, ["10.0.0.5"], [{ ...entry, use: "browser" }])).toBe(false);
  });

  it("matches host and port alone where the scheme isn't seen (the browser's gate)", () => {
    expect(releases([{ ...entry, use: "browser" }], "browser", { host: "postiz.local", port: 4007 }, ["10.0.0.5"], noDmzPort, own)).toBe(true);
  });

  it("checks again what is never released, even for a saved entry", () => {
    expect(open(target, ["10.0.0.5"], [entry], "apps", () => true)).toBe(false);
    const metadata = { ...entry, addresses: ["169.254.169.254"] };
    expect(open(target, ["169.254.169.254"], [metadata])).toBe(false);
    const database = { ...entry, port: 5432 };
    expect(open({ ...target, port: 5432 }, ["10.0.0.5"], [database])).toBe(false);
  });

  it("treats a mapped address as the address it carries", () => {
    expect(open(target, ["::ffff:10.0.0.5"])).toBe(true);
  });
});

describe("the server's lists", () => {
  afterEach(() => setReleaseSource(null));

  it("release nothing until the server sets them, and are read at each connection", () => {
    const target = { scheme: "http" as const, host: "10.0.0.5", port: 4007 };
    expect(released("apps", target, ["10.0.0.5"])).toBe(false);
    let entries: InternalAddress[] = [];
    setReleaseSource({ entries: () => entries, ownPort: noDmzPort });
    expect(released("apps", target, ["10.0.0.5"])).toBe(false);
    entries = [{ use: "apps", ...target, addresses: ["10.0.0.5"] }];
    expect(released("apps", target, ["10.0.0.5"])).toBe(true);
    entries = [];
    expect(released("apps", target, ["10.0.0.5"])).toBe(false);
  });

  it("are a closed shape in config.json", () => {
    expect(internalAddressSchema.safeParse({ use: "apps", scheme: "https", host: "a", port: 1, addresses: ["10.0.0.5"] }).success).toBe(true);
    expect(internalAddressSchema.safeParse({ use: "apps", scheme: "https", host: "a", port: 1, addresses: ["10.0.0.5"], extra: 1 }).success).toBe(false);
  });
});

describe("the data list", () => {
  const data = (text: string, map: Record<string, string[]> = {}, ownPort: (port: number) => boolean = noDmzPort) =>
    checkInternalAddress("data", text, { resolve: answers(map), ownPort, own });

  it("takes database addresses, with each database's own port when none is written", async () => {
    expect(await data("postgres://DB.local.", { "db.local": ["10.0.0.5"] })).toEqual({
      ok: true,
      entry: { use: "data", scheme: "postgres", host: "db.local", port: 5432, addresses: ["10.0.0.5"] },
    });
    expect(await data("PostgreSQL://10.0.0.5:6000/")).toMatchObject({ ok: true, entry: { scheme: "postgres", port: 6000 } });
    expect(await data("mysql://[fd00::5]")).toMatchObject({ ok: true, entry: { scheme: "mysql", host: "fd00::5", port: 3306 } });
    expect(await data("mysql://10.0.0.5:80")).toMatchObject({ ok: true, entry: { port: 80 } });
    expect(await data("http://10.0.0.5")).toMatchObject({ ok: true, entry: { scheme: "http", port: 80 } });
    expect(addressText({ scheme: "mysql", host: "fd00::5", port: 3306 })).toBe("mysql://[fd00::5]:3306");
    for (const text of ["redis://10.0.0.5", "s3://bucket", "postgres://10.0.0.0/24", "postgres://10.0.0.5:0", "postgres://10.0.0.5:70000", "postgres://10.0.0.5/sales", "postgres://"]) {
      expect(await data(text), text).toEqual({ ok: false, reason: "invalid" });
    }
  });

  it("never holds a user or a password", async () => {
    for (const text of ["postgres://ana:s3cret@10.0.0.5:5432", "mysql://ana@10.0.0.5", "http://ana:s3cret@10.0.0.5"]) {
      expect(await data(text), text).toEqual({ ok: false, reason: "invalid" });
    }
  });

  it.each([5432, 3306, 6379, 27017, 9200])("is the one list that opens database port %i", async (port) => {
    expect(await data(`http://10.0.0.5:${port}`)).toMatchObject({ ok: true });
    for (const use of ["apps", "browser"] as const) {
      expect(await checkInternalAddress(use, `http://10.0.0.5:${port}`, { resolve: answers({}), ownPort: noDmzPort, own }), use).toEqual({ ok: false, reason: "port" });
    }
  });

  it("keeps everything else shut: Docker, Caddy, DmzBot's own ports and cloud metadata", async () => {
    for (const port of [2375, 2376, 2019]) expect(await data(`http://10.0.0.5:${port}`), String(port)).toEqual({ ok: false, reason: "port" });
    expect(await data("postgres://127.0.0.1:8799", {}, (port) => port === 8799)).toEqual({ ok: false, reason: "dmz" });
    expect(await data("postgres://db.local", { "db.local": ["169.254.169.254"] })).toEqual({ ok: false, reason: "never" });
  });

  it("is the only one a database scheme belongs to", async () => {
    for (const use of ["apps", "browser"] as const) {
      expect(await checkInternalAddress(use, "postgres://10.0.0.5:6000", { resolve: answers({}), ownPort: noDmzPort, own }), use).toEqual({ ok: false, reason: "invalid" });
    }
  });

  it("releases for data alone, and no other list releases for it", () => {
    const entry: InternalAddress = { use: "data", scheme: "postgres", host: "db.local", port: 5432, addresses: ["10.0.0.5"] };
    const target: AddressTarget = { scheme: "postgres", host: "db.local", port: 5432 };
    const open = (use: AddressUse, entries: InternalAddress[] = [entry], to = target) => releases(entries, use, to, ["10.0.0.5"], noDmzPort, own);
    expect(open("data")).toBe(true);
    expect(open("data", [entry], { ...target, scheme: "mysql" })).toBe(false);
    expect(open("browser")).toBe(false);
    expect(open("browser", [entry], { host: "db.local", port: 5432 })).toBe(false);
    expect(open("apps")).toBe(false);
    expect(open("data", [{ ...entry, use: "browser" }])).toBe(false);
    // An entry written by hand into another list opens nothing: not its port, not its scheme.
    expect(open("browser", [{ ...entry, use: "browser" }], { host: "db.local", port: 5432 })).toBe(false);
    expect(open("browser", [{ ...entry, use: "browser", port: 6000 }], { host: "db.local", port: 6000 })).toBe(false);
    expect(internalAddressSchema.safeParse(entry).success).toBe(true);
  });
});

describe.each(["mcp", "poll", "provider"] as const)("the %s list", (use) => {
  const saved = (text: string, map: Record<string, string[]> = {}, ownPort: (port: number) => boolean = noDmzPort) =>
    checkInternalAddress(use, text, { resolve: answers(map), ownPort, own });

  it("takes an exact http or https address", async () => {
    expect(await saved("http://erp.local:8090", { "erp.local": ["10.0.0.5"] })).toEqual({
      ok: true,
      entry: { use, scheme: "http", host: "erp.local", port: 8090, addresses: ["10.0.0.5"] },
    });
    expect(await saved("https://10.0.0.5")).toMatchObject({ ok: true, entry: { use, port: 443 } });
    expect(await saved("postgres://10.0.0.5:6000")).toEqual({ ok: false, reason: "invalid" });
  });

  it("keeps databases, Docker, Caddy, DmzBot's ports and cloud metadata shut", async () => {
    for (const port of [5432, 3306, 6379, 27017, 9200, 2375, 2376, 2019]) expect(await saved(`http://10.0.0.5:${port}`), String(port)).toEqual({ ok: false, reason: "port" });
    expect(await saved("http://127.0.0.1:8799", {}, (port) => port === 8799)).toEqual({ ok: false, reason: "dmz" });
    expect(await saved("http://erp.local", { "erp.local": ["169.254.169.254"] })).toEqual({ ok: false, reason: "never" });
  });

  it("releases that host and port for itself alone, while the name still resolves to what was saved", () => {
    const entry: InternalAddress = { use, scheme: "http", host: "erp.local", port: 8090, addresses: ["10.0.0.5"] };
    const target: AddressTarget = { scheme: "http", host: "erp.local", port: 8090 };
    const open = (asked: AddressUse, addresses = ["10.0.0.5"], to = target) => releases([entry], asked, to, addresses, noDmzPort, own);
    expect(open(use)).toBe(true);
    expect(open(use, ["10.0.0.6"])).toBe(false);
    expect(open(use, ["10.0.0.5"], { ...target, port: 8091 })).toBe(false);
    expect(open(use, ["10.0.0.5"], { ...target, host: "other.local" })).toBe(false);
    for (const other of ADDRESS_USES.filter((name) => name !== use)) expect(open(other), other).toBe(false);
  });
});
