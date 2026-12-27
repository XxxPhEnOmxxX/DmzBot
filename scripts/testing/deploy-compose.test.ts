import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const COMPOSE = readFileSync(join(import.meta.dirname, "..", "..", "deploy", "docker-compose.yml"), "utf8");
/** A service's own lines, up to the next service or top-level key. */
const service = (name: string) => new RegExp(`^  ${name}:\\n((?:    .*\\n|\\s*\\n)+)`, "m").exec(COMPOSE)?.[1] ?? "";

describe("deploy/docker-compose.yml", () => {
  it.each(["dmz", "caddy"])("rotates the %s container's log", (name) => {
    expect(service(name)).toMatch(/^ {4}logging:\n {6}driver: json-file\n {6}options:\n {8}max-size: "10m"\n {8}max-file: "5"\n/m);
  });
});
