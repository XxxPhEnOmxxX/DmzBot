// An answer that names bots is narrowed to its reader (memberBody). A file someone brings back later must not be: it
// would come back with less than it left with, its limits included (2026-12-28-02).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SERVER = join(import.meta.dirname, "../../server");
const sources = (readdirSync(SERVER, { recursive: true }) as string[]).map((file) => file.replaceAll("\\", "/"))
  .filter((file) => file.endsWith(".ts") && !/\.test\.ts$|(^|\/)testing\//.test(file)).sort()
  .map((file) => ({ file, text: readFileSync(join(SERVER, file), "utf8") }));

/** Every route file with a path that gives something to take away, and why nothing of it is narrowed on the way.
 * A new one is added here with its reason: an answer that carries a bot's setup goes through `asFile`. */
const GIVES: Record<string, string> = {
  "data/routes.ts": "a table's file, written outside json",
  "routes/browser-viewers.ts": "a file the browser saved, written outside json",
  "routes/chat-apps.ts": "a page's file, written outside json",
  "routes/share.ts": "a template: the answer is its card, and its folder leaves as a zip written outside json",
  "routes/teams.ts": "the team backup, through asFile",
  "routes/threads.ts": "a conversation, written outside json",
  "themes/routes.ts": "a theme, which names no bot",
};
const ROUTES = /^routes\/|(?:^|\/)routes\.ts$/;
const GIVING = /(?:\/|=== ")(?:export|download|backup)(?=["$)|?\\/])/;

/** The answers of a source, each `json(res, …)` whole. */
function answers(text: string): string[] {
  return [...text.matchAll(/\bjson\(\s*res,/g)].map(({ index }) => {
    let depth = 0, at = index;
    do { const char = text[at++]; if (char === "(") depth++; else if (char === ")") depth--; } while (at < text.length && (depth > 0 || text[at - 1] !== ")"));
    return text.slice(index, at);
  });
}
/** What makes a file one of our own readers takes back. */
const MAKES = /\bcreate(?:Team|Bot|Library|Workspace)\w*(?:Backup|Manifest|Export)\(/;
const NAMED = new RegExp(`\\b(?:const|let) (\\w+) = ${MAKES.source}`, "g");

describe("a file that is read back", () => {
  it("is never narrowed to its reader", () => {
    const made = sources.flatMap(({ file, text }) => {
      const names = [...text.matchAll(NAMED)].map((match) => new RegExp(`\\b\\d+,.*\\b${match[1]}\\b(?!\\.)`, "s"));
      return answers(text).filter((answer) => MAKES.test(answer) || names.some((name) => name.test(answer))).map((answer) => ({ file, answer }));
    });
    expect(made.map(({ file }) => file)).toContain("routes/teams.ts");
    for (const { file, answer } of made) expect(answer, `${file}: send it with asFile(…)`).toMatch(/^json\(\s*res,\s*\d+,\s*asFile\(/);
  });

  it("comes only from routes known to give one", () => {
    expect(sources.filter(({ file, text }) => ROUTES.test(file) && GIVING.test(text)).map(({ file }) => file)).toEqual(Object.keys(GIVES).sort());
  });

  it("passes the narrowing untouched where every answer is narrowed", () => {
    const hooks = sources.flatMap(({ text }) => text.match(/onJsonBody\(res, [^\n]*memberBody\([^\n]*/g) ?? []);
    expect(hooks).toHaveLength(1);
    expect(hooks[0]).toContain("isFile(body) ? body : memberBody(");
  });
});
