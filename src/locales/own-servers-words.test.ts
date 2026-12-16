import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

/** Settings → Devices and the rail's ＋ name what they hold since the Cloud left (2026-12-09-10): the person's own servers. */
const LOCALES_DIR = "src/locales";
const catalogs = readdirSync(LOCALES_DIR).filter((file) => file.endsWith(".json") && file !== "source-hashes.json");
const catalog = (file: string): Record<string, string> => JSON.parse(readFileSync(join(LOCALES_DIR, file), "utf8"));

const SERVERS_GROUP = [
  "devicesPage.group.servers", "devicesPage.empty.servers", "devicesPage.addGroup.cloudOrServer",
  "devicesPage.map.serversOne", "devicesPage.map.serversMany", "devicesPage.map.servers", "rail.add",
];

it("the servers group on Devices and the rail's ＋ no longer offer a Cloud, in every catalog", () => {
  expect(catalogs).toEqual(expect.arrayContaining(["en.json", "pt-br.json"]));
  const cloud = catalogs.flatMap((file) => {
    const texts = catalog(file);
    return SERVERS_GROUP.filter((key) => typeof texts[key] !== "string" || /\bclouds?\b/i.test(texts[key])).map((key) => `${file} ${key}: ${texts[key]}`);
  });
  expect(cloud).toEqual([]);
});
