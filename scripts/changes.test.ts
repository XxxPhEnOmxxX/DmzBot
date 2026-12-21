import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listChanges, openTable, parseChange, registryProblems, TRACKS } from "./changes.mjs";

const HEAD = "| Id | Trilha | Contexto | Resumo | Estado | Registro |\n| -- | -- | -- | -- | -- | -- |\n";
const row = (id: string, state = "aberta") => `| ${id} | ajuste | plataforma | Um \\| resumo. | ${state} | [PR](https://example.com) |\n`;
const change = (id: string, over: Record<string, string> = {}, body = "Faz uma coisa.\n") => {
  const fields: Record<string, string> = { Trilha: "ajuste", Contexto: "plataforma", Estado: "aberta", Registro: "", ...over };
  return `# ${id} — título\n\n| Campo | Valor |\n| --- | --- |\n${Object.entries(fields).map(([name, value]) => `| ${name} | ${value} |\n`).join("")}\n${body}`;
};

let root: string;
const put = (path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const own = (id: string, text = change(id)) => put(`docs/changes/registro/${id}.md`, text);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "changes-"));
  put("docs/changes/README.md", HEAD + row("2026-12-20-01") + row("2026-12-20-02", "verificada"));
  put("docs/changes/decisions.md", "# Decisões\n\n<a id=\"plano\"></a>\n\n## 2026-12-21 — Um plano\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("the registry of changes", () => {
  it("reads a change's file", () => {
    expect(parseChange(change("2026-12-22-01", { Estado: "entregue", Registro: "[PR](x)" }))).toEqual({
      id: "2026-12-22-01", track: "ajuste", context: "plataforma", state: "entregue", record: "[PR](x)", summary: "Faz uma coisa.",
    });
  });

  it("joins the table and the files, and a file wins over its row", () => {
    own("2026-12-22-01");
    own("2026-12-20-01", change("2026-12-20-01", { Estado: "entregue", Registro: "[PR](https://example.com)" }));
    expect(listChanges(root).map(({ id, state }) => [id, state])).toEqual([
      ["2026-12-20-01", "entregue"], ["2026-12-20-02", "verificada"], ["2026-12-22-01", "aberta"],
    ]);
  });

  it("lists what is open, with the same columns as the table", () => {
    own("2026-12-22-01", change("2026-12-22-01", { Estado: "em andamento" }));
    const table = openTable(listChanges(root));
    expect(table.split("\n").slice(2)).toEqual([
      "| 2026-12-20-01 | ajuste | plataforma | Um \\| resumo. | aberta | [PR](https://example.com) |",
      "| 2026-12-22-01 | ajuste | plataforma | Faz uma coisa. | em andamento |  |",
    ]);
  });

  it("accepts a sound registry, its links and its anchors", () => {
    own("2026-12-22-01", change("2026-12-22-01", { Registro: "[plano](#plano-curto) · [antes](../decisions.md#plano)" }, "Resumo.\n\n## Plano curto\n"));
    put("docs/changes/decisions/2026-12-22-ordem.md", "# Ordem\n\n[mudança](../registro/2026-12-22-01.md#plano-curto) [site](https://example.com/#x)\n");
    expect(registryProblems(root)).toEqual([]);
  });

  it.each([
    ["a name that is no id", () => put("docs/changes/registro/limpeza.md", change("2026-12-22-01")), /limpeza\.md.*nome/],
    ["a title of another change", () => own("2026-12-22-01", change("2026-12-22-02")), /título/],
    ["an unknown state", () => own("2026-12-22-01", change("2026-12-22-01", { Estado: "quase" })), /Estado/],
    ["an unknown track", () => own("2026-12-22-01", change("2026-12-22-01", { Trilha: "obra" })), /Trilha/],
    ["no context", () => own("2026-12-22-01", change("2026-12-22-01", { Contexto: "" })), /Contexto/],
    ["no summary", () => own("2026-12-22-01", change("2026-12-22-01", {}, "")), /resumo/],
    ["a delivered change with no record", () => own("2026-12-22-01", change("2026-12-22-01", { Estado: "entregue" })), /Registro/],
    ["a link to a missing file", () => own("2026-12-22-01", change("2026-12-22-01", { Registro: "[x](../nada.md)" })), /nada\.md/],
    ["a link to a missing anchor", () => own("2026-12-22-01", change("2026-12-22-01", { Registro: "[x](../decisions.md#outro)" })), /#outro/],
    ["a decision with no date", () => put("docs/changes/decisions/ordem.md", "# Ordem\n"), /ordem\.md.*nome/],
    ["a new row in the old table", () => put("docs/changes/README.md", HEAD + row("2026-12-22-01")), /README\.md.*2026-12-22-01/],
    ["a new entry in the old decisions", () => put("docs/changes/decisions.md", "## 2026-12-22 — Ordem\n"), /decisions\.md.*2026-12-22/],
  ])("refuses %s", (_case, arrange, problem) => {
    arrange();
    expect(registryProblems(root).join("\n")).toMatch(problem);
  });

  it("still takes a change and a decision from before the cut-off the old way", () => {
    put("docs/changes/README.md", HEAD + row("2026-12-21-99", "entregue"));
    put("docs/changes/decisions.md", "## 2026-12-21 — Outra\n");
    expect(registryProblems(root)).toEqual([]);
  });

  it("is sound in this repository", () => {
    expect(TRACKS).toEqual(["correção", "ajuste", "feature", "remoção"]);
    expect(registryProblems(fileURLToPath(new URL("..", import.meta.url)))).toEqual([]);
  });
});
