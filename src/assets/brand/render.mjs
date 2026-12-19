// Draws the web app's icons (the PWA ones in public/) from the MegaDmz marks in this folder. The marks are the brand
// manual's own vectors (edition 1.0, page 4), cut out unchanged; nothing here redraws them. Run `node src/assets/brand/render.mjs` after changing a mark.
import { readFileSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

const here = (name) => new URL(name, import.meta.url);
const root = (name) => new URL(`../../../${name}`, import.meta.url);

const NAVY = "#102533";
const TILE = 1024;
// The tile of the manual's avatar artwork: the reverse symbol over navy, 728 of 1024 wide, centred.
const SYMBOL_WIDTH = 728;
const TILE_RADIUS = 230.4;

function mark(file) {
  const svg = readFileSync(here(file), "utf8");
  const [, , , width, height] = svg.match(/viewBox="(\S+) (\S+) (\S+) (\S+)"/).map(Number);
  const paths = svg.match(/<path [^>]+\/>/g).join("");
  return { width, height, paths };
}

/** The symbol fitted into a square of `size`, `width` wide and centred, over an optional ground. */
function composed(file, size, width, { ground, radius = 0 } = {}) {
  const symbol = mark(file);
  const scale = width / symbol.width;
  const x = (size - width) / 2;
  const y = (size - symbol.height * scale) / 2;
  const plate = ground ? `<rect width="${size}" height="${size}" rx="${radius}" fill="${ground}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="DmzBot">`
    + `${plate}<g transform="translate(${+x.toFixed(3)} ${+y.toFixed(3)}) scale(${+scale.toFixed(6)})">${symbol.paths}</g></svg>\n`;
}

function png(svg, width) {
  return new Resvg(svg, { fitTo: { mode: "width", value: width }, font: { loadSystemFonts: false } }).render().asPng();
}

const appTile = composed("megadmz-simbolo-reverso.svg", TILE, SYMBOL_WIDTH, { ground: NAVY, radius: TILE_RADIUS });
const squareTile = composed("megadmz-simbolo-reverso.svg", TILE, SYMBOL_WIDTH, { ground: NAVY });
writeFileSync(root("public/app-icon.svg"), appTile);

const at = new Map([192, 512].map((size) => [size, png(appTile, size)]));
writeFileSync(root("public/app-icon-192.png"), at.get(192));
writeFileSync(root("public/app-icon-512.png"), at.get(512));
// iOS rounds the corners itself and fills transparency with black, so the touch icon is the square tile.
writeFileSync(root("public/apple-touch-icon.png"), png(squareTile, 180));

console.log("brand icons written");
