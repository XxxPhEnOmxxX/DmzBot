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
  ["people", "people.manage"], ["profiles", "profiles.manage"], ["audit", "audit.view"],
  ["ai", "providers.manage"], ["usage", "usage.manage"], ["storage", "server.manage"],
  ["data", "server.manage"], ["features", "server.manage"], ["devices", "server.manage"], ["desktops", "bots.trust"],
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

  it.each(["security.manage", "agents.network"] as const)("shows Security to who holds %s, in Simple too", (permission) => {
    expect(ids(person([permission], { advanced: false }))).toContain("security");
    expect(deniedByPermission("security", person([permission]))).toBe(false);
  });

  it("keeps Security from who holds neither", () => {
    const neither = person(ADMINISTRATIVE_PERMISSIONS.filter((p) => p !== "security.manage" && p !== "agents.network"));
    expect(ids(neither)).not.toContain("security");
    expect(deniedByPermission("security", neither)).toBe(true);
  });

  it("finds the released internal addresses only for who may change them", () => {
    const found = (held: Permission[]) => searchSettings("internal addresses", person(held), (entry) => t(entry.labelKey), (page) => t(page.labelKey)).map((hit) => hit.entry.id);
    expect(found(["agents.network"])).toContain("addresses");
    expect(found(["security.manage"])).not.toContain("addresses");
  });

  it("counts a permission the profile gained, not the scope", () => {
    expect(ids(person(["audit.view"], { admin: false }))).toContain("audit");
  });
});

describe("Import & export, in server mode", () => {
  it("is there for every person, with what brings their own AI apps in", () => {
    expect(ids(person([]))).toContain("transfer");
    expect(resolveSettingsTarget("import", person([]))).toEqual({ page: "transfer", anchor: "bring-in" });
    expect(resolveSettingsTarget("transfer", person([]))).toEqual({ page: "transfer" });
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

describe("a link to a page the person cannot use", () => {
  it("opens the Overview and says which page was missing", () => {
    expect(resolveSettingsTarget("audit", person([]))).toEqual({ page: "overview", missing: "audit" });
    expect(resolveSettingsTarget("profiles", person(["people.manage"]))).toEqual({ page: "overview", missing: "profiles" });
  });
  it("opens the page for who may", () => {
    expect(resolveSettingsTarget("audit", person(["audit.view"]))).toEqual({ page: "audit" });
  });
});

describe("a missing page is called no access only when a permission is what is missing", () => {
  it.each(PAGE_BY_PERMISSION)("%s without %s", (page, permission) => {
    expect(deniedByPermission(page, person([]))).toBe(true);
    expect(deniedByPermission(page, person([permission]))).toBe(false);
  });
  it("not for a page this place simply does not have", () => {
    expect(deniedByPermission("installations", person([]))).toBe(false);
    expect(deniedByPermission("app", person([]))).toBe(false);
    expect(deniedByPermission("storage", person(["server.manage"], { storage: false }))).toBe(false);
  });
  it("never in the local mode", () => {
    expect(deniedByPermission("audit", fullContext())).toBe(false);
    expect(deniedByPermission("ai", fullContext({ admin: false }))).toBe(false);
  });
});

describe("the Devices page, in server mode", () => {
  it("is not there for connectors.manage alone: a server never has the office network", () => {
    expect(ids(person(["connectors.manage"]))).not.toContain("devices");
  });
  it.each(["devices", "phone", "companion", "remote"] as const)("answers the %s link with no access", (link) => {
    expect(resolveSettingsTarget(link, person([]))).toEqual({ page: "overview", missing: "devices" });
  });
  it("stays on every place of the local mode, admin or not", () => {
    expect(ids(fullContext({ admin: false }))).toContain("devices");
    expect(ids(fullContext({ client: true }))).not.toContain("devices");
  });
});

describe("the local mode", () => {
  it("shows the same pages as before, by the old admin rule", () => {
    expect(ids(fullContext())).toEqual(["overview", "devices", "ai", "bots", "desktops", "vault", "usage", "transfer", "data", "features", "account", "app", "general", "appearance", "privacy"]);
    expect(ids(fullContext({ can: () => false }))).toContain("ai");
  });
  it("never shows Profiles or Audit", () => {
    expect(ids(fullContext({ desktop: false, here: false, admin: true }))).not.toEqual(expect.arrayContaining(["profiles"]));
    expect(ids(fullContext({ desktop: false, here: false, admin: true }))).not.toContain("audit");
  });
});
