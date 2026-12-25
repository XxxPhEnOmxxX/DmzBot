import { describe, expect, it } from "vitest";
import { shownPlace } from "@/lib/place";
import { worksOnChoices, worksOnSelected } from "./WorksOnGrid";

describe("the Works on cards in a browser", () => {
  it("offers no card for a computer of the person's own, nor for a Local VM", () => {
    expect(worksOnChoices().map(([mode]) => mode)).toEqual([null, "cloud", "browser", "off"]);
  });

  it("checks Auto for a bot with no setting and the named card otherwise", () => {
    expect(worksOnSelected(null, undefined)).toBe(true);
    expect(worksOnSelected("browser", "browser")).toBe(true);
    expect(worksOnSelected(null, "off")).toBe(false);
  });

  it.each([[true, "browser"], [false, "off"]] as const)("marks a bot saved on local or vm by its browser (%s)", (browser, card) => {
    for (const computer of ["local", "vm"] as const) {
      const shown = shownPlace(computer, { browser }, { features: { browser: true } });
      expect(worksOnChoices().filter(([mode]) => worksOnSelected(mode, shown)).map(([mode]) => mode)).toEqual([card]);
    }
  });
});
