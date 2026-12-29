// A switch that is off has to be seen (WCAG 1.4.11): its outline against the surface behind it, and its knob against
// its own track, in both skins, on a wide screen and on a phone. Read from the stylesheet, as it is what renders.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../styles.css"), "utf8");
const OFF = String.raw`:where\(\[data-switch\]\[aria-checked="false"\]\)`;
const declarations = (body: string) => Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name!, value!.trim()]));
const blocksOf = (skin: string) => [...css.matchAll(new RegExp(`\\[data-skin="${skin}"\\]\\)?\\s*\\{([^}]*)\\}`, "g"))].map(([, body]) => declarations(body!)).filter((block) => block["--color-control"]);
const theme = declarations(css.match(/@theme\s*\{([^}]*)\}/)![1]!);

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const over = (top: number[], alpha: number, under: number[]) => top.map((value, at) => value * alpha + under[at]! * (1 - alpha));
const luminance = (color: number[]) => {
  const [r, g, b] = color.map((value) => value / 255).map((s) => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
/** How much ink the outline is, as the stylesheet says for a switch of that skin. */
const strength = (skin: string) => {
  const of = (selector: string) => css.match(new RegExp(`${selector}\\s*\\{\\s*--switch-outline:\\s*color-mix\\(in srgb, var\\(--color-ink\\) (\\d+)%, transparent\\);`))?.[1];
  const found = (skin === "midnight" ? of(String.raw`:where\(\[data-skin="midnight"\] \[data-switch\]\)`) : undefined) ?? of(String.raw`:where\(\[data-switch\]\)`);
  return Number(found) / 100;
};

const variants = ["midnight", "daylight"].flatMap((skin) => {
  const [wide, phone] = blocksOf(skin);
  return [{ name: skin, skin, tokens: { ...theme, ...wide } }, ...(phone ? [{ name: `${skin} (phone)`, skin, tokens: { ...theme, ...wide, ...phone } }] : [])];
});

describe("a switch that is off", () => {
  it("has its outline and knob painted everywhere, not only in Settings", () => {
    expect(css).toMatch(new RegExp(`${OFF}\\s*\\{\\s*box-shadow: inset 0 0 0 1px var\\(--switch-outline\\);`));
    expect(css).toMatch(new RegExp(`${OFF} > span\\s*\\{\\s*background: var\\(--color-ink-secondary\\);`));
  });

  it("is measured in the phone's own tokens too", () => {
    expect(variants.map(({ name }) => name)).toContain("midnight (phone)");
  });

  for (const { name, skin, tokens } of variants) {
    it(`clears 3:1 in ${name}`, () => {
      const hex = (token: string) => channels(tokens[token]!);
      const track = hex("--color-control"), ink = hex("--color-ink"), soft = tokens["--color-ink-secondary"]!;
      const knob = over(channels(soft), soft.length === 9 ? parseInt(soft.slice(7), 16) / 255 : 1, track);
      expect(ratio(knob, track), "knob on track").toBeGreaterThanOrEqual(3);
      for (const surface of ["--color-menu", "--color-app", "--color-card", "--color-panel"]) {
        expect(ratio(over(ink, strength(skin), track), hex(surface)), `outline on ${surface}`).toBeGreaterThanOrEqual(3);
      }
    });
  }
});
