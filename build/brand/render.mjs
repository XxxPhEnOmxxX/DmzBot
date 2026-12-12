// Draws every app icon from the MegaDmz marks in this folder. The marks are the brand manual's own vectors (edition 1.0,
// page 4), cut out unchanged; nothing here redraws them. Run `node build/brand/render.mjs` after changing a mark.
import { readFileSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

const here = (name) => new URL(name, import.meta.url);
const root = (name) => new URL(`../../${name}`, import.meta.url);

const NAVY = "#102533";
const TILE = 1024;
// The tile of the manual's avatar artwork: the reverse symbol over navy, 728 of 1024 wide, centred.
const SYMBOL_WIDTH = 728;
const MAC_RADIUS = 230.4;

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

function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(([size, data], index) => {
    const at = 6 + 16 * index;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map(([, data]) => data)]);
}

function icns(entries) {
  const chunks = entries.map(([type, data]) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, "latin1");
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  });
  const head = Buffer.alloc(8);
  head.write("icns", 0, "latin1");
  head.writeUInt32BE(8 + chunks.reduce((sum, chunk) => sum + chunk.length, 0), 4);
  return Buffer.concat([head, ...chunks]);
}

const appTile = composed("megadmz-simbolo-reverso.svg", TILE, SYMBOL_WIDTH, { ground: NAVY, radius: MAC_RADIUS });
const squareTile = composed("megadmz-simbolo-reverso.svg", TILE, SYMBOL_WIDTH, { ground: NAVY });
writeFileSync(root("build/icon.svg"), appTile);
writeFileSync(root("public/app-icon.svg"), appTile);

const at = new Map([16, 32, 48, 64, 128, 180, 192, 256, 512, 1024].map((size) => [size, png(appTile, size)]));
writeFileSync(root("build/icon-1024.png"), at.get(1024));
writeFileSync(root("electron/resources/app-icon.png"), at.get(1024));
writeFileSync(root("public/app-icon-192.png"), at.get(192));
writeFileSync(root("public/app-icon-512.png"), at.get(512));
// iOS rounds the corners itself and fills transparency with black, so the touch icon is the square tile.
writeFileSync(root("public/apple-touch-icon.png"), png(squareTile, 180));

for (const size of [16, 32, 64, 128, 256, 512]) {
  writeFileSync(root(`build/icon.iconset/icon_${size}x${size}.png`), at.get(size));
  writeFileSync(root(`build/icon.iconset/icon_${size}x${size}@2x.png`), at.get(size * 2));
}
writeFileSync(root("build/icon.ico"), ico([256, 128, 64, 48, 32, 16].map((size) => [size, at.get(size)])));
writeFileSync(root("build/icon.icns"), icns([
  ["icp4", at.get(16)], ["icp5", at.get(32)], ["icp6", at.get(64)], ["ic07", at.get(128)], ["ic08", at.get(256)],
  ["ic09", at.get(512)], ["ic10", at.get(1024)], ["ic11", at.get(32)], ["ic12", at.get(64)], ["ic13", at.get(256)],
  ["ic14", at.get(512)],
]));

// The tray: the symbol in one ink, 18 points wide with its @2x. macOS reads only the template's alpha and tints it.
for (const [name, file] of [["trayTemplate", "megadmz-simbolo-marinho.svg"], ["tray-navy", "megadmz-simbolo-marinho.svg"],
  ["tray-white", "megadmz-simbolo-branco.svg"]]) {
  const tray = composed(file, 18, 18);
  writeFileSync(root(`electron/resources/${name}.png`), png(tray, 18));
  writeFileSync(root(`electron/resources/${name}@2x.png`), png(tray, 36));
}
console.log("brand icons written");
