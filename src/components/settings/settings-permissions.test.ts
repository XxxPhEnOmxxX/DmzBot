import { beforeEach, describe, expect, it } from "vitest";

import { ADMINISTRATIVE_PERMISSIONS, type Permission } from "../../../shared/identity/permissions";
import { setLocale, t } from "@/lib/i18n";
import { ADVANCED_PAGES, deniedByPermission, fullContext, resolveSettingsTarget, searchSettings, visiblePages, type SettingsContext, type SettingsPageId } from "./settings-index";
import { SETTINGS_PAGE_IDS } from "./settings-pages";

beforeEach(() => setLocale("en"));

/** A server-mode person who holds exactly these permissions; `admin` is the old scope, which only the full set gives. */
const person = (held: Permission[], over: Partial<SettingsContext> = {}): SettingsContext => fullContext({
  desktop: false, here: false, environments: false, identity: true, storage: true,
  admin: ADMINISTRATIVE_PERMISSIONS.every((p) => held.includes(p)), can: (permission) => held.includes(permission), ...over,
});
const ids = (ctx: SettingsContext): SettingsPageId[] => visiblePages(ctx).map((page) => page.id);

const PAGE_BY_PERMISSION: [SettingsPageId, Permission][] = [
  ["people", "people.manage"], ["profiles", "profiles.manage"], ["security", "security.manage"], ["audit", "audit.view"],
  ["ai", "providers.manage"], ["usage", "usage.manage"], ["storage", "server.manage"],
  ["data", "server.manage"], ["features", "server.manage"], ["devices", "server.manage"], ["desktops", "bots.trust"], ["vault", "connectors.manage"],
];

describe("the pages by permission, in server mode", () => {
  it("knows the Profiles and Audit pages", () => {
    expect(SETTINGS_PAGE_IDS).toEqual(expect.arrayContaining(["profiles", "audit"]));
  });

  it.each(PAGE_BY_PERMISSION)("shows %s to who holds %s, and to nobody else", (page, permission) => {
    const other = ADMINISTRATIVE_PERMISSIONS.filter((p) => p !== permission);
    expect(ids(person([permission]))).toContain(page);
    expect(ids(person(other))).not.toContain(page);
    expect(ids(person([]))).not.toContain(page);
  });

  it.each(PAGE_BY_PERMISSION.filter(([page]) => !ADVANCED_PAGES.includes(page)))("shows %s in Simple too", (page, permission) => {
    expect(ids(person([permission], { advanced: false }))).toContain(page);
  });

  it.each(PAGE_BY_PERMISSION.filter(([page]) => ADVANCED_PAGES.includes(page)))("leaves %s to Advanced", (page, permission) => {
    expect(ids(person([permission], { advanced: false }))).not.toContain(page);
    expect(ids(person([permission], { advanced: true }))).toContain(page);
  });

  it("shows a person with no permission the pages everyone has, and no page of administration", () => {
    const shown = ids(person([]));
    for (const page of ["overview", "account", "app", "appearance"] as const) expect(shown).toContain(page);
    for (const [page] of PAGE_BY_PERMISSION) expect(shown).not.toContain(page);
  });

  it("counts a permission the profile gained, not the scope", () => {
    expect(ids(person(["audit.view"], { admin: false }))).toContain("audit");
  });
});

describe("Import & export, in server mode", () => {
  it("is there for every person, with what brings their own AI apps in", () => {
    expect(ids(person([]))).toContain("transfer");
    expect(resolveSettingsTarget("import", person([]))).toEqual({ page: "transfer", anchor: "bring-in" });
  });
  // Backups are the infrastructure's there.
  it("sends the backups link to the Overview, and not as a missing permission", () => {
    expect(resolveSettingsTarget("backups", person([...ADMINISTRATIVE_PERMISSIONS]))).toEqual({ page: "overview", missing: "transfer" });
    expect(deniedByPermission("transfer", person([]))).toBe(false);
  });
});

describe("a search in server mode", () => {
  const found = (query: string) => searchSettings(query, person([...ADMINISTRATIVE_PERMISSIONS]), (entry) => t(entry.labelKey), (page) => t(page.labelKey))
    .filter((hit) => hit.entry.page === "transfer").map((hit) => hit.entry.id);
  it.each(["backup", "restore"])("finds no Import & export under “%s”", (query) => {
    expect(found(query)).toEqual([]);
  });
  it("finds no backup or export row, only the page by its name", () => {
    expect(found("export")).toEqual(["page:transfer"]);
    expect(found("import")).toEqual(expect.arrayContaining(["page:transfer", "ai-apps", "bring-in"]));
    expect(found("import")).not.toContain("backup-import");
  });
});
