// Finds a place in the tree of the Studio by name (2026-12-27-86).
import { FAMILY, isStructure, type StudioTree } from "./tree";

/** Without case or accents, on either side. */
export const plain = (text: string) => text.toLowerCase().normalize("NFKD").replace(/\p{Diacritic}/gu, "").trim().split(/\s+/).join(" ");

/** How far a name is from what was asked, both plain: 0 is the same, null has not every word of it. */
export function farFrom(name: string, asked: string): number | null {
  const words = asked.split(" ");
  if (!words.every((word) => name.includes(word))) return null;
  return name === asked ? 0 : name.startsWith(asked) ? 1 : words.every((word) => ` ${name}`.includes(` ${word}`)) ? 2 : 3;
}

/** The places whose name has every word of `text`, the closest match first. */
export function findNodes(tree: StudioTree, text: string): string[] {
  const asked = plain(text);
  if (!asked) return [];
  const found: { key: string; far: number; held: number }[] = [];
  for (const { key, kind, name } of tree.nodes.values()) {
    // The name of a family is a code the screen puts in words.
    if (kind === FAMILY) continue;
    const far = farFrom(plain(name), asked);
    if (far === null) continue;
    found.push({ key, far, held: isStructure(kind) ? 0 : 1 });
  }
  return found.sort((a, b) => a.far - b.far || a.held - b.held).map(({ key }) => key);
}

/** The branches to open for a place to be drawn, from the company down. */
export function branchTo(tree: StudioTree, key: string): string[] {
  const branch: string[] = [];
  for (let at = tree.nodes.get(key)?.parent ?? null; at !== null; at = tree.nodes.get(at)!.parent) branch.unshift(at);
  return branch;
}
