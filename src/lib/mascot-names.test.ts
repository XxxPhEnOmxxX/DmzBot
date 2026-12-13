import { afterEach, expect, it } from "vitest";

import { en, locales } from "@/locales";
import { setLocale } from "./i18n";
import { MASCOT_COLOR_NAMES, type MascotColor } from "./mascot";
import { colorName } from "./mascot-names";

afterEach(() => {
  setLocale("en");
});

it("has an English and a Brazilian Portuguese name for every colour the pickers show", () => {
  for (const key of MASCOT_COLOR_NAMES.map((color) => `mascot.color.${color}`)) {
    expect(Object.hasOwn(en, key), key).toBe(true);
    expect(Object.hasOwn(locales["pt-br"]!, key), key).toBe(true);
  }
});

it("reads a colour's name in the app language, and an unknown one as it came", () => {
  expect(colorName("red")).toBe("red");
  setLocale("pt-br");
  expect(colorName("red")).toBe("vermelha");
  // SAFETY: a colour a newer server may name, which this build does not know.
  expect(colorName("mauve" as MascotColor)).toBe("mauve");
});
