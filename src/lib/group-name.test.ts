import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "./i18n";
import { groupDisplayBulletin, groupDisplayName } from "./group-name";

afterEach(() => {
  setLocale("en");
});

describe("groupDisplayName", () => {
  it("localizes the default Everyone team group and collision-adjusted defaults in non-English locales", () => {
    setLocale("pt-br");
    expect(groupDisplayName({ name: "Everyone", defaultKind: "team" })).toBe("Todos");
    expect(groupDisplayName({ name: "Everyone Group", defaultKind: "team" })).toBe("Todos");
    expect(groupDisplayName({ name: "Everyone 2", defaultKind: "team" })).toBe("Todos 2");
  });

  it("keeps a custom name when someone renamed the default team group", () => {
    setLocale("pt-br");
    expect(groupDisplayName({ name: "All Hands", defaultKind: "team" })).toBe("All Hands");
  });

  it("leaves department and regular group names untouched", () => {
    setLocale("pt-br");
    expect(groupDisplayName({ name: "Everyone", defaultKind: "unit" })).toBe("Everyone");
    expect(groupDisplayName({ name: "Sales" })).toBe("Sales");
  });
});

describe("groupDisplayBulletin", () => {
  const teamEnglish = "Default all-team coordination group. Use threads here to coordinate and keep everyone aligned.";

  it("localizes the all-team bulletin, keeping any lines added under it", () => {
    expect(groupDisplayBulletin({ bulletin: teamEnglish })).toBe("Default group for everyone. Use threads here to coordinate and keep everyone aligned.");
    setLocale("pt-br");
    expect(groupDisplayBulletin({ bulletin: `${teamEnglish}\nShip on Fridays.` })).toBe("Grupo padrão de todos. Use as conversas daqui para coordenar e manter todos alinhados.\nShip on Fridays.");
  });

  it("shows an edited or cleared bulletin of a default group as written", () => {
    setLocale("pt-br");
    expect(groupDisplayBulletin({ bulletin: "Our own launch instructions." })).toBe("Our own launch instructions.");
    expect(groupDisplayBulletin({ bulletin: `Read this first.\n${teamEnglish}` })).toBe(`Read this first.\n${teamEnglish}`);
    expect(groupDisplayBulletin({ bulletin: "" })).toBe("");
  });
});
