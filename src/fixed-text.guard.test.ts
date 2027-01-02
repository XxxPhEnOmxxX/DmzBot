// What a person reads on a screen comes from the language packs (2026-12-27-76). This reads the JSX of `src/` and fails on
// English words written straight into an element, an accessible name, a tooltip or a placeholder. A const, a helper's return
// value and text built outside JSX are not seen. ALLOWED holds what is the same in every language: commands and product names.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "@typescript/typescript6";
import { expect, it } from "vitest";

const ROOT = new URL("../", import.meta.url);
const SHOWN = new Set(["aria-label", "title", "placeholder", "alt", "label"]);
const WORDS = /[A-Za-z]{2,}[,.:;!?'’)]*\s+[(“"]?[A-Za-z]{2,}/;
const ALLOWED = new Set([
  "pnpm dev:server", "claude auth login", "claude setup-token", "opencode auth login", "offline_access api://my-app/mcp.read",
  "Gemini 3.8 Flash-Lite TTS", "Gemini 3.8 Flash TTS", "push, workflow_run", "X-Event: value",
]);

function fixedText(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const report = (node: ts.Node, words: string) => {
    const shown = words.replace(/\s+/g, " ").trim();
    if (WORDS.test(shown) && !ALLOWED.has(shown)) found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${shown}`);
  };
  const value = (node: ts.Expression | undefined): void => {
    if (!node) return;
    if (ts.isStringLiteralLike(node)) report(node, node.text);
    else if (ts.isTemplateExpression(node)) report(node, node.head.text + node.templateSpans.map((span) => `0${span.literal.text}`).join(""));
    else if (ts.isParenthesizedExpression(node)) value(node.expression);
    else if (ts.isConditionalExpression(node)) { value(node.whenTrue); value(node.whenFalse); }
    else if (ts.isBinaryExpression(node)) { value(node.left); value(node.right); }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) report(node, node.text);
    else if (ts.isJsxExpression(node) && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) value(node.expression);
    else if (ts.isJsxAttribute(node) && SHOWN.has(node.name.getText(source)) && node.initializer) {
      if (ts.isStringLiteral(node.initializer)) value(node.initializer);
      else if (ts.isJsxExpression(node.initializer)) value(node.initializer.expression);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

it("sees fixed text in an element, a condition and an attribute, and nothing in a class or a catalog key", () => {
  const sample = `const a = <p className="flex items-center" title="Open the page">{t("a.b")} Save it {busy ? "Please wait" : t("c")}<input placeholder={x || "Type your name"} /></p>;`;
  expect(fixedText("a.tsx", sample).map((line) => line.split(": ")[1])).toEqual(["Open the page", "Save it", "Please wait", "Type your name"]);
});

it("no screen writes English words outside the language packs", () => {
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "src/*.tsx"], { cwd: ROOT, encoding: "utf8" }).split("\n")
    .filter((file) => file && !/\.test\.|preview|\/testing\//.test(file));
  expect(files.flatMap((file) => fixedText(file, readFileSync(new URL(file, ROOT), "utf8")))).toEqual([]);
});
