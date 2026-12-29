import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LEDGER_FIELDS_FROM, listChanges, openTable, parseChange, registryProblems, TRACKS } from "./changes.mjs";

const HEAD = "| Id | Trilha | Contexto | Resumo | Estado | Registro |\n| -- | -- | -- | -- | -- | -- |\n";
const row = (id: string, state = "aberta") => `| ${id} | ajuste | plataforma | Um \\| resumo. | ${state} | [PR](https://example.com) |\n`;
const change = (id: string, over: Record<string, string> = {}, body = "Faz uma coisa.\n") => {
  const fields: Record<string, string> = { Trilha: "ajuste", Contexto: "plataforma", Estado: "aberta", Registro: "", ...over };
  return `# ${id} — título\n\n| Campo | Valor |\n| --- | --- |\n${Object.entries(fields).map(([name, value]) => `| ${name} | ${value} |\n`).join("")}\n${body}`;
};

const LEDGER = ["Responsável", "Base", "Autorização", "Progresso", "Evidência", "Bloqueios", "Próxima ação"];
const ledger = (id: string, without = "") =>
  `# Execução\n\nMudança: ${id}\n${LEDGER.filter((name) => name !== without).map((name) => `${name}: um fato\n`).join("")}`;
const area = (state = "complete", link = "[context.md](docs/contexts/contas/context.md)", order = 1) => `| ${order} | Contas | ${state} | ${link} |\n`;
const roadmap = (rows: string) => `# Roadmap\n\n| Ordem | Contexto | Estado | Charter |\n| --- | --- | --- | --- |\n${rows}`;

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
  put("docs/contexts/README.md", "# Contextos\n");
  put("docs/contexts/contas/context.md", "# Contas\n");
  put("ROADMAP.md", roadmap(area()));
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

  describe("the structure the development framework asks for", () => {
    const NEW = "2026-12-29-01";
    const OLD = "2026-12-28-99";
    const path = (id: string) => `.superpowers/sdd/${id}-obra/ledger.md`;
    const linked = (id: string, over: Record<string, string> = {}) =>
      own(id, change(id, { Trilha: "feature", Estado: "em andamento", Registro: `[ledger](../../../${path(id)})`, ...over }));

    it.each(["feature", "remoção"])("accepts a %s in progress with its whole ledger", (track) => {
      put(path(NEW), ledger(NEW));
      linked(NEW, { Trilha: track });
      expect(registryProblems(root)).toEqual([]);
    });

    it.each(["feature", "remoção"])("refuses a %s in progress with no link to its ledger", (track) => {
      own(NEW, change(NEW, { Trilha: track, Estado: "em andamento" }));
      expect(registryProblems(root)).toEqual([expect.stringMatching(/2026-12-29-01\.md.*ledger/)]);
    });

    it("does not take the ledger of another change", () => {
      put(path("2026-12-29-02"), ledger("2026-12-29-02"));
      linked(NEW, { Registro: `[ledger](../../../${path("2026-12-29-02")})` });
      expect(registryProblems(root)).toEqual([expect.stringMatching(/2026-12-29-01\.md.*ledger/)]);
    });

    it.each([["empty", ""], ["blank", "\n"]])("refuses an %s ledger", (_case, text) => {
      put(path(NEW), text);
      linked(NEW);
      expect(registryProblems(root).join("\n")).toMatch(/ledger\.md.*Mudança/);
    });

    it("refuses a ledger that names another change", () => {
      put(path(NEW), ledger("2026-12-29-02"));
      linked(NEW);
      expect(registryProblems(root)).toEqual([expect.stringMatching(/ledger\.md.*Mudança/)]);
    });

    it.each(LEDGER)("refuses a ledger without %s", (name) => {
      put(path(NEW), ledger(NEW, name));
      linked(NEW);
      expect(registryProblems(root)).toEqual([expect.stringContaining(name)]);
    });

    it("refuses a ledger field with nothing in it", () => {
      put(path(NEW), ledger(NEW).replace("Bloqueios: um fato", "Bloqueios:   "));
      linked(NEW);
      expect(registryProblems(root)).toEqual([expect.stringContaining("Bloqueios")]);
    });

    it("checks the ledger a change links even when its track or state does not require one", () => {
      put(path(NEW), ledger(NEW, "Base"));
      linked(NEW, { Trilha: "ajuste", Estado: "entregue" });
      expect(registryProblems(root)).toEqual([expect.stringContaining("Base")]);
    });

    it("asks nothing of the ledger of a change opened before the adoption", () => {
      expect(LEDGER_FIELDS_FROM).toBe("2026-12-29");
      put(path(OLD), "# Ledger antigo\n");
      linked(OLD);
      own("2026-12-28-98", change("2026-12-28-98", { Trilha: "feature", Estado: "em andamento" }));
      expect(registryProblems(root)).toEqual([]);
    });

    it("asks no ledger of a correction, an adjustment or a feature not in progress", () => {
      own(NEW, change(NEW, { Estado: "em andamento" }));
      own("2026-12-29-02", change("2026-12-29-02", { Trilha: "feature" }));
      expect(registryProblems(root)).toEqual([]);
    });

    it.each([
      ["a repeated id", row("2026-12-20-01") + row("2026-12-20-01"), /2026-12-20-01.*mais de uma/],
      ["a row with no valid id", row("20-12-01"), /20-12-01/],
      ["an unknown track", row("2026-12-20-01").replace("ajuste", "obra"), /2026-12-20-01.*Trilha/],
      ["an unknown state", row("2026-12-20-01", "quase"), /2026-12-20-01.*Estado/],
    ])("refuses %s in the old table", (_case, rows, problem) => {
      put("docs/changes/README.md", HEAD + rows);
      expect(registryProblems(root)).toEqual([expect.stringMatching(problem)]);
    });

    it.each([
      ["an unknown state", roadmap(area("pronto")), /ROADMAP\.md.*Contas.*pronto/],
      ["a missing charter", roadmap(area("complete", "[context.md](docs/contexts/nada/context.md)")), /ROADMAP\.md.*Contas.*charter/],
      ["a charter outside the contexts", roadmap(area("complete", "[context.md](docs/context.md)")), /ROADMAP\.md.*Contas.*charter/],
      ["two active contexts", roadmap(area("active") + area("active", undefined, 2)), /ROADMAP\.md.*active/],
      ["nothing in it", "\n \n", /ROADMAP\.md.*vazio/],
    ])("refuses a roadmap with %s", (_case, text, problem) => {
      put("ROADMAP.md", text);
      expect(registryProblems(root)).toEqual([expect.stringMatching(problem)]);
    });

    it("accepts a context that says why it has no charter yet", () => {
      put("ROADMAP.md", roadmap(area("planned", "nasce na primeira mudança")));
      expect(registryProblems(root)).toEqual([]);
    });

    it("refuses an empty charter", () => {
      put("docs/contexts/contas/context.md", "");
      expect(registryProblems(root)).toEqual([expect.stringMatching(/ROADMAP\.md.*Contas.*charter/)]);
    });

    it.each(["ROADMAP.md", "docs/contexts/README.md"])("refuses a project without %s", (file) => {
      rmSync(join(root, file));
      expect(registryProblems(root)).toEqual([expect.stringContaining(file)]);
    });
  });

  it.runIf(process.platform !== "win32")("runs from the framework's own command, whatever the current folder", () => {
    const run = spawnSync("bash", [fileURLToPath(new URL("../.harness/check-context.sh", import.meta.url))], { cwd: root, encoding: "utf8" });
    expect({ status: run.status, stdout: run.stdout, stderr: run.stderr }).toEqual({ status: 0, stdout: "Registro, roadmap e ledgers conferidos.\n", stderr: "" });
  });

  it("is sound in this repository", () => {
    expect(TRACKS).toEqual(["correção", "ajuste", "feature", "remoção"]);
    expect(registryProblems(fileURLToPath(new URL("..", import.meta.url)))).toEqual([]);
  });
});
