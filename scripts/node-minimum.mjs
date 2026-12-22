// The oldest Node this project runs on: package.json's engines.node, always written ">=MAJOR.MINOR.PATCH".
import { readFileSync } from "node:fs";

/** @returns {string} */
export function minimumNode() {
  const { engines } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const minimum = /^>=(\d+\.\d+\.\d+)$/.exec(engines.node)?.[1];
  if (!minimum) throw new Error(`package.json engines.node must read ">=MAJOR.MINOR.PATCH", not ${JSON.stringify(engines.node)}`);
  return minimum;
}

/** Whether `version` is `minimum` or newer (both "major.minor.patch").
 * @param {string} version @param {string} minimum */
export function nodeAtLeast(version, minimum) {
  const have = version.split(".").map(Number), need = minimum.split(".").map(Number);
  for (const part of [0, 1, 2]) if (have[part] !== need[part]) return have[part] > need[part];
  return true;
}
