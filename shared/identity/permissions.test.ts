import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  ADMINISTRATIVE_PERMISSIONS,
  EVERYDAY_PERMISSIONS,
  PERMISSIONS,
  PERMISSION_GROUPS,
  TOKEN_PERMISSIONS,
  effectivePermissions,
  holdsAll,
  isAdministrative,
  permissionSchema,
  type Permission,
} from "./permissions.ts";

const catalog = (file: string) => JSON.parse(readFileSync(new URL(`../../src/locales/${file}`, import.meta.url), "utf8")) as Record<string, string>;

describe("permission catalog", () => {
  it("has 18 unique identifiers, 11 administrative and 7 everyday", () => {
    expect(ADMINISTRATIVE_PERMISSIONS).toHaveLength(11);
    expect(EVERYDAY_PERMISSIONS).toHaveLength(7);
    expect(PERMISSIONS).toHaveLength(18);
    expect(new Set(PERMISSIONS).size).toBe(18);
    expect(permissionSchema.safeParse("content.share").success, "only who manages bots gives access to one").toBe(false);
    expect(permissionSchema.safeParse("people.manage").success).toBe(true);
    expect(permissionSchema.safeParse("nope").success).toBe(false);
  });

  it("groups every permission exactly once", () => {
    expect(PERMISSION_GROUPS.map((g) => g.id)).toEqual(["people", "server", "bots", "everyday"]);
    const all = PERMISSION_GROUPS.flatMap((g) => g.permissions);
    expect([...all].sort()).toEqual([...PERMISSIONS].sort());
  });

  it("keeps administrative permissions out of tokens, and tokens.create too", () => {
    for (const p of TOKEN_PERMISSIONS) expect(isAdministrative(p)).toBe(false);
    expect(TOKEN_PERMISSIONS).not.toContain("tokens.create");
    expect(TOKEN_PERMISSIONS).toHaveLength(6);
  });

  it("holdsAll answers for a whole set", () => {
    expect(holdsAll(new Set<Permission>(["people.manage"]), ["people.manage"])).toBe(true);
    expect(holdsAll(new Set<Permission>(["people.manage"]), ["people.manage", "audit.view"])).toBe(false);
    expect(holdsAll(new Set<Permission>(), [])).toBe(true);
  });

  it("takes away what waits for per-person connections when bots.manage is missing, and leaves a member their own bots", () => {
    const held = new Set<Permission>(PERMISSIONS);
    expect(effectivePermissions(held).size).toBe(18);
    held.delete("bots.manage");
    const effective = effectivePermissions(held);
    for (const p of ["connections.own", "webhooks.create"] as const) expect(effective.has(p)).toBe(false);
    for (const p of ["bots.create", "rooms.create"] as const) expect(effective.has(p)).toBe(true);
    expect(effective.size).toBe(15);
  });

  it("names and explains every permission and group in both catalogs", () => {
    for (const file of ["en.json", "pt-br.json"]) {
      const words = catalog(file);
      for (const p of PERMISSIONS) {
        expect(words[`permission.${p}.name`], `${file} ${p} name`).toBeTruthy();
        expect(words[`permission.${p}.help`], `${file} ${p} help`).toBeTruthy();
      }
      for (const g of PERMISSION_GROUPS) expect(words[`permission.group.${g.id}`], `${file} ${g.id}`).toBeTruthy();
    }
  });
});
