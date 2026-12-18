// Every `/api/...` path the server's own code names, as one example path each, for the route-permission ratchet
// (scripts/testing/route-permission-ratchet.test.ts). A string literal gives its path; a regex literal is opened into
// the paths it accepts. Syntax this reader does not know throws, so nothing slips by unread.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MAX_VARIANTS = 256;

/** Strings that name a path of another service (or are not a route at all), with why. A server file may mention them. */
export const NOT_SERVER_ROUTES: Readonly<Record<string, string>> = {
  "/api/auth": "a prefix the identity gate tests with startsWith",
  "/api/presence": "a prefix the client tests with startsWith",
  "/api/accounts/authorize": "OpenAI's sign-in address, checked before the app opens it",
  "/api/repo/status": "the DWeb proxy's own API, which the driver calls",
  "/api/show": "Ollama's API",
  "/api/tags": "Ollama's API",
  "/api/version": "Ollama's API",
  "/api/v1": "a provider's API (key checks, model lists) and the fake computer of the Cloud tests",
  "/api/v1/key": "a provider's API: the key check",
  "/api/v1/models": "a provider's API: the model list",
  "/api/v1/sandboxes": "the fake computer of the Cloud tests",
  "/api/x/status": "the X connector's own API, which the connector calls",
};

/** Routes served under a prefix whose last part is a token the page holds: the prefix constant is the only mention. */
const PREFIX_ROUTES: Readonly<Record<string, string>> = {
  "/api/page-files/x/x": "server/page-files.ts",
  "/api/owner-page-files/x/x": "server/pages/owner-links.ts",
  "/api/published-pages/x/": "server/pages/owner-links.ts",
  "/api/local-app-files/x/x": "server/local-apps/service.ts",
};

type Node =
  | { kind: "text"; value: string }
  | { kind: "any"; sample: string }
  | { kind: "group"; branches: Node[][] }
  | { kind: "repeat"; node: Node; min: number; max: number };

const classSample = (body: string, source: string): string => {
  if (body.startsWith("^")) return "x";
  if (/^(?:\\d|0-9)+$/.test(body)) return "1";
  if (/^(?:a-f0-9|0-9a-f|a-fA-F0-9)$/.test(body)) return "a";
  if (/^[\w\\.\-/%:a-zA-Z0-9_]*$/.test(body) || body.includes("\\w")) return "x";
  throw new Error(`character class [${body}] in ${source}`);
};

function parseRegex(source: string): Node[] {
  let i = 0;
  const sequence = (): Node[][] => {
    const branches: Node[][] = [[]];
    while (i < source.length) {
      const char = source[i]!;
      if (char === ")") break;
      if (char === "|") { i += 1; branches.push([]); continue; }
      const current = branches[branches.length - 1]!;
      let node: Node | null = null;
      if (char === "^" || char === "$") { i += 1; continue; }
      if (char === "\\") {
        const next = source[i + 1]!;
        i += 2;
        if (next === "d") node = { kind: "any", sample: "1" };
        else if (next === "w" || next === "S") node = { kind: "any", sample: "x" };
        else if (/[A-Za-z0-9]/.test(next)) throw new Error(`escape \\${next} in ${source}`);
        else node = { kind: "text", value: next };
      } else if (char === "[") {
        const end = source.indexOf("]", source[i + 1] === "^" ? i + 2 : i + 1);
        if (end < 0) throw new Error(`unclosed class in ${source}`);
        node = { kind: "any", sample: classSample(source.slice(i + 1, end), source) };
        i = end + 1;
      } else if (char === "(") {
        i += 1;
        if (source.startsWith("?:", i)) i += 2;
        else if (source.startsWith("?<", i) && source[i + 2] !== "=" && source[i + 2] !== "!") i = source.indexOf(">", i) + 1;
        else if (source.startsWith("?!", i) || source.startsWith("?=", i)) {
          // A lookahead takes no characters of its own: skip it, whole.
          i += 2;
          sequence();
          i += 1;
          continue;
        } else if (source[i] === "?") throw new Error(`group kind (?${source[i + 1]} in ${source}`);
        const inner = sequence();
        if (source[i] !== ")") throw new Error(`unclosed group in ${source}`);
        i += 1;
        node = { kind: "group", branches: inner };
      } else if (char === ".") {
        node = { kind: "any", sample: "x" };
        i += 1;
      } else if ("?*+{".includes(char)) {
        throw new Error(`a quantifier with nothing before it in ${source}`);
      } else {
        node = { kind: "text", value: char };
        i += 1;
      }
      // A quantifier right after.
      const q = source[i];
      if (q === "?" || q === "*") { i += 1; node = { kind: "repeat", node, min: 0, max: 1 }; }
      else if (q === "+") { i += 1; node = { kind: "repeat", node, min: 1, max: 1 }; }
      else if (q === "{") {
        const close = source.indexOf("}", i);
        const match = /^\{(\d+)(?:,(\d*))?\}$/.exec(source.slice(i, close + 1));
        if (!match) throw new Error(`quantifier ${source.slice(i, close + 1)} in ${source}`);
        i = close + 1;
        node = { kind: "repeat", node, min: Number(match[1]), max: Number(match[1]) };
      }
      if (source[i] === "?") i += 1; // lazy
      current.push(node);
    }
    return branches;
  };
  const branches = sequence();
  if (i < source.length) throw new Error(`stray ) in ${source}`);
  return [{ kind: "group", branches }];
}

function expand(nodes: Node[]): string[] {
  let results = [""];
  for (const node of nodes) {
    let options: string[];
    if (node.kind === "text") options = [node.value];
    else if (node.kind === "any") options = [node.sample];
    else if (node.kind === "group") options = node.branches.flatMap((branch) => expand(branch));
    else {
      const inner = expand([node.node]);
      options = node.min === 0 ? ["", ...inner] : inner.map((one) => one.repeat(node.min));
    }
    results = results.flatMap((head) => options.map((tail) => head + tail));
    if (results.length > MAX_VARIANTS) throw new Error("a regex that opens into more than 256 paths");
  }
  return results;
}

/** The example paths one regex source accepts (for the gate lists in request-auth.ts, which the ratchet also reads). */
export const openRegex = (source: string): string[] => expand(parseRegex(source)).flatMap(cleanup);

/** A path ending in a slash is a prefix (`(?:\/|$)` opens into it and into the path without the slash, which stays). */
const cleanup = (path: string): string[] => (path.startsWith("/api/") && !path.endsWith("/") ? [path] : []);

/** Comments out of the way: a line comment starts at `//` after a space or at the line's start, so `https://` survives. */
const withoutComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[ \t;,{}()])\/\/[^\n]*/g, "$1");

/** The regex literals of a file that open with `\/api\/`, as their source. */
function regexSources(text: string, file: string): string[] {
  const found: string[] = [];
  let at = 0;
  for (;;) {
    const hit = text.indexOf("\\/api", at);
    if (hit < 0) return found;
    at = hit + 5;
    let start = hit;
    if (text[start - 1] === "^") start -= 1;
    if (text[start - 1] !== "/") {
      // Not the opening of a regex literal: a regex that begins another way. Say so rather than guess.
      if (/[\w.]/.test(text[start - 1] ?? "")) continue; // the middle of an identifier
      throw new Error(`${file}: a regex that does not open with /api: ...${text.slice(Math.max(0, hit - 30), hit + 30).replace(/\s+/g, " ")}`);
    }
    // Walk to the closing slash.
    let i = hit;
    let inClass = false;
    for (; i < text.length; i += 1) {
      const char = text[i]!;
      if (char === "\\") { i += 1; continue; }
      if (char === "\n") throw new Error(`${file}: a regex that runs past its line near ${text.slice(hit, hit + 40)}`);
      if (inClass) { if (char === "]") inClass = false; continue; }
      if (char === "[") { inClass = true; continue; }
      if (char === "/") break;
    }
    found.push(text.slice(start, i));
    at = i + 1;
  }
}

/** The string-literal paths of a file: `"/api/x/${y}"` becomes `/api/x/x`. */
function literalPaths(text: string): string[] {
  const found: string[] = [];
  for (const [, raw] of text.matchAll(/["'`](\/api\/(?:\$\{[^}]*\}|[^"'`\s?#$\\])*)/g)) {
    // A path that ends in a slash is a prefix a test of `startsWith` names, not a route.
    if (raw!.endsWith("/")) continue;
    found.push(raw!.replace(/\$\{[^}]*\}/g, "x"));
  }
  return found;
}

const SKIP_DIRS = /^(?:testing|node_modules)(?:[\\/]|$)/;

export function serverApiRoutes(): { path: string; from: string }[] {
  const server = join(ROOT, "server");
  const seen = new Map<string, string>();
  for (const file of readdirSync(server, { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file) || SKIP_DIRS.test(file)) continue;
    const name = relative(ROOT, join(server, file)).replace(/\\/g, "/");
    // The tables and the gate speak of routes; they are not routes.
    if (/^server\/identity\/(?:route-(?:permissions|gate|match)|internal-route-permissions)\.ts$/.test(name)) continue;
    const text = withoutComments(readFileSync(join(server, file), "utf8"));
    for (const source of regexSources(text, name)) {
      for (const path of expand(parseRegex(source)).flatMap(cleanup)) if (!seen.has(path)) seen.set(path, name);
    }
    for (const path of literalPaths(text)) {
      for (const one of cleanup(path)) if (!seen.has(one)) seen.set(one, name);
    }
  }
  for (const [path, from] of Object.entries(PREFIX_ROUTES)) seen.set(path, from);
  return [...seen].filter(([path]) => !(path in NOT_SERVER_ROUTES)).map(([path, from]) => ({ path, from })).sort((a, b) => a.path.localeCompare(b.path));
}
