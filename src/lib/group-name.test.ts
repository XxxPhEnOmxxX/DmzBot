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
    expect(groupDisplayName({ name: "Everyone", defaultKind: "department" })).toBe("Everyone");
    expect(groupDisplayName({ name: "Sales" })).toBe("Sales");
  });
});

describe("groupDisplayBulletin", () => {
  const departmentEnglish =
    "Default team group for the Server department. Start a new thread for each project, request, or discussion.";
  const teamEnglish = "Default all-team coordination group. Use threads here to coordinate across departments and keep everyone aligned.";

  it("localizes the default department and all-team bulletins, keeping any lines added under them", () => {
    setLocale("pt-br");
    expect(groupDisplayBulletin({ bulletin: departmentEnglish })).toBe(
      "Grupo padrão da equipe Server. Comece uma nova conversa para cada projeto, pedido ou discussão.",
    );
    expect(groupDisplayBulletin({ bulletin: `${teamEnglish}\nShip on Fridays.` })).toBe(
      "Grupo padrão de todas as equipes. Use as conversas daqui para coordenar entre departamentos e manter todos alinhados.\nShip on Fridays.",
    );
  });

  it("shows an edited or cleared bulletin of a default group as written", () => {
    setLocale("pt-br");
    expect(groupDisplayBulletin({ bulletin: "Our own launch instructions." })).toBe("Our own launch instructions.");
    expect(groupDisplayBulletin({ bulletin: `Read this first.\n${departmentEnglish}` })).toBe(`Read this first.\n${departmentEnglish}`);
    expect(groupDisplayBulletin({ bulletin: "" })).toBe("");
  });

  it("words the default in English the app's way: departments, not teams", () => {
    expect(groupDisplayBulletin({ bulletin: departmentEnglish })).toBe(
      "Default group for the Server department. Start a new thread for each project, request, or discussion.",
    );
    expect(groupDisplayBulletin({ bulletin: teamEnglish })).toBe(
      "Default group for all departments. Use threads here to coordinate across departments and keep everyone aligned.",
    );
  });
});
