import { describe, expect, it } from "vitest";

import { narrowBackLabel } from "./narrow-back";

const pick = (width: number, title: string) => narrowBackLabel({ width, full: "Settings", short: "Back", title });

describe("the narrow Settings header's back label", () => {
  it("keeps the full label while the centred title has the room the header gives it", () => {
    expect(pick(390, "Spending")).toBe("Settings");
    expect(pick(390, "Vault")).toBe("Settings");
    expect(pick(768, "Desktops & browser")).toBe("Settings");
  });

  it("shortens the label before the title is cut: Desktops & browser at 390 px", () => {
    expect(pick(390, "Desktops & browser")).toBe("Back");
  });

  it("keeps only the chevron when even the short label leaves the title cut", () => {
    expect(pick(320, "Desktops & browser")).toBeNull();
  });

  it("gives way to a longer word for Settings: Você e seus bots at 390 px", () => {
    const back = (width: number, title: string) => narrowBackLabel({ width, full: "Configurações", short: "Voltar", title });
    expect(back(390, "Você e seus bots")).toBe("Voltar");
    expect([back(390, "Cofre"), back(430, "Você e seus bots")], "where both fit").toEqual(["Configurações", "Configurações"]);
  });

  it("never gives the title less than the header's own limit for the label it picked", () => {
    for (const title of ["Overview", "AI", "You and your bots", "Desktops & browser", "Import & export", "Your account"]) {
      for (const width of [320, 360, 390, 430, 600, 767]) {
        const label = pick(width, title);
        const room = width - (label === "Settings" ? 224 : label === "Back" ? 160 : 96);
        if (label !== null) expect(title.length * 10, `${title} at ${width}`).toBeLessThanOrEqual(room);
      }
    }
  });
});
