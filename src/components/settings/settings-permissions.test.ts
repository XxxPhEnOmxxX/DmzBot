import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ADMINISTRATIVE_PERMISSIONS, type Permission } from "../../../shared/identity/permissions";
import { setLocale, t } from "@/lib/i18n";
import { ADVANCED_PAGES, deniedByPermission, fullContext, resolveSettingsTarget, searchSettings, SETTINGS_INDEX, visiblePages, type SettingsContext, type SettingsPageId } from "./settings-index";
import { SETTINGS_PAGE_IDS } from "./settings-pages";

beforeEach(() => setLocale("en"));

/** A server-mode person who holds exactly these permissions. */
const person = (held: Permission[], over: Partial<SettingsContext> = {}): SettingsContext => fullContext({
  desktop: false, here: false, environments: false, storage: true,
  can: (permission) => held.includes(permission), ...over,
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

  it.each(["security.manage", "agents.network", "server.manage"] as const)("shows Security to who holds %s, in Simple too", (permission) => {
    expect(ids(person([permission], { advanced: false }))).toContain("security");
    expect(deniedByPermission("security", person([permission]))).toBe(false);
  });

  it("keeps Security from who holds neither", () => {
    const neither = person(ADMINISTRATIVE_PERMISSIONS.filter((p) => p !== "security.manage" && p !== "agents.network" && p !== "server.manage"));
    expect(ids(neither)).not.toContain("security");
    expect(deniedByPermission("security", neither)).toBe(true);
  });

  it("finds the released internal addresses only for who may change them", () => {
    const found = (held: Permission[]) => searchSettings("internal addresses", person(held), (entry) => t(entry.labelKey), (page) => t(page.labelKey)).map((hit) => hit.entry.id);
    expect(found(["agents.network"])).toContain("addresses");
    expect(found(["security.manage"])).not.toContain("addresses");
  });

  it("counts a permission the profile gained, not the scope", () => {
    expect(ids(person(["audit.view"]))).toContain("audit");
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
});

describe("the Devices page, in server mode", () => {
  it("is not there for connectors.manage alone: a server never has the office network", () => {
    expect(ids(person(["connectors.manage"]))).not.toContain("devices");
  });
  it.each(["devices", "phone", "companion", "remote"] as const)("answers the %s link with no access", (link) => {
    expect(resolveSettingsTarget(link, person([]))).toEqual({ page: "overview", missing: "devices" });
  });
});

describe("a search row follows the permission of what it opens", () => {
  const ROWS: [string, Permission[]][] = [
    ["domain", ["server.manage"]], ["new-bots", ["server.manage"]], ["early", ["server.manage"]],
    ["parallel", ["server.manage"]], ["group-turns", ["server.manage"]], ["remote-teammates", ["connectors.manage"]],
    ["teammate-skills", ["bots.manage", "server.manage"]],
    ["limits", ["server.manage"]], ["limits", ["connectors.manage"]], ["limits", ["providers.manage"]],
  ];
  const lists = (id: string, held: Permission[]) => {
    const entry = SETTINGS_INDEX.find((each) => each.id === id)!;
    return searchSettings(t(entry.labelKey), person(held), (each) => t(each.labelKey), (page) => t(page.labelKey))
      .some((hit) => hit.entry.id === id);
  };

  it.each(ROWS)("lists %s for who holds %s", (id, held) => {
    expect(lists(id, held)).toBe(true);
  });

  it.each([...new Set(ROWS.map(([id]) => id))])("keeps %s from a person with no permission", (id) => {
    expect(lists(id, [])).toBe(false);
  });
});

describe("the capability profiles, in the search", () => {
  afterEach(() => { vi.doUnmock("../../../shared/capability-profiles.ts"); vi.resetModules(); });
  const found = async (measured: string | undefined, held: Permission[]) => {
    vi.resetModules();
    vi.doMock("../../../shared/capability-profiles.ts", () => ({ CAPABILITY_PROFILES: { support: { label: "Customer support", off: [], measured } } }));
    const index = await import("./settings-index");
    return index.searchSettings("capability profile", person(held), (entry) => t(entry.labelKey), (page) => t(page.labelKey))
      .some((hit) => hit.entry.id === "capability-profiles");
  };

  it("appear for who holds bots.manage once one is measured, and lead nobody to an empty section before", async () => {
    expect(await found("docs/changes/decisions/x.md", ["bots.manage"])).toBe(true);
    expect(await found("docs/changes/decisions/x.md", [])).toBe(false);
    expect(await found(undefined, ["bots.manage"])).toBe(false);
  });
});

describe("a person who cannot change a setting is not sent to its page by a word", () => {
  const where = (query: string, held: Permission[]) => searchSettings(query, person(held), (entry) => t(entry.labelKey), (page) => t(page.labelKey))
    .map((hit) => hit.entry.id);

  it.each(["address", "domain", "limits", "new bots", "effort", "defaults"])("finds nothing for “%s” with no permission", (query) => {
    expect(where(query, [])).toEqual([]);
  });

  it.each([
    ["address", "domain"], ["domain", "domain"], ["limits", "limits"], ["new bots", "new-bots"], ["effort", "new-bots"], ["defaults", "new-bots"],
  ])("finds the row for “%s” for who holds server.manage", (query, row) => {
    expect(where(query, ["server.manage"])).toContain(row);
  });
});

describe("the Skills section follows server.manage, as the library's routes do", () => {
  const where = (query: string, held: Permission[]) => searchSettings(query, person(held, { skills: true }), (entry) => t(entry.labelKey), (page) => t(page.labelKey))
    .map((hit) => hit.entry.id);

  it.each(["skills", "library"])("finds nothing for “%s” with no permission", (query) => {
    expect(where(query, [])).not.toContain("skills");
  });

  it.each(["skills", "library"])("finds the section for “%s” for who holds server.manage", (query) => {
    expect(where(query, ["server.manage"])).toContain("skills");
  });

  it("sends the old Skills link to the page, with no section, for who cannot use it", () => {
    expect(resolveSettingsTarget("skills", person([], { skills: true }))).toEqual({ page: "bots" });
    expect(resolveSettingsTarget("skills", person(["server.manage"], { skills: true }))).toEqual({ page: "bots", anchor: "skills" });
  });
});

describe("the sidebar picture follows server.manage, as the route that changes it does", () => {
  const where = (query: string, held: Permission[]) => searchSettings(query, person(held), (entry) => t(entry.labelKey), (page) => t(page.labelKey))
    .map((hit) => hit.entry.id);

  it.each(["wallpaper", "background", "sidebar picture", "banner"])("finds nothing for “%s” with no permission", (query) => {
    expect(where(query, [])).not.toContain("sidebar-picture");
  });

  it.each(["wallpaper", "background", "sidebar picture", "banner"])("finds the row for “%s” for who holds server.manage", (query) => {
    expect(where(query, ["server.manage"])).toContain("sidebar-picture");
  });
});

describe("a person with no organization is not sent to Your account by its words", () => {
  const where = (query: string, over: Partial<SettingsContext> = {}) => searchSettings(query, person([], over), (entry) => t(entry.labelKey), (page) => t(page.labelKey))
    .map((hit) => hit.entry.id);

  it.each(["dmzbot cloud", "organization"])("finds nothing for “%s” where there is no organization", (query) => {
    expect(where(query)).toEqual([]);
  });

  it("finds the Organization row, by its own name, where the place has one", () => {
    expect(where("organization", { organization: true })).toContain("organization");
  });
});
