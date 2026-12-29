// The registry of changes: one file per change (docs/changes/registro/<id>.md), so that two pull requests never edit the
// same lines, and the table of docs/changes/README.md for the changes from before it (ADR 0019). A change's file wins
// over its row. docs/changes/pull-requests.md says how each is written.
//
//   node scripts/changes.mjs           the changes that are open or in progress, as a table
//   node scripts/changes.mjs --all     every change
//   node scripts/changes.mjs <id>      one change
//   node scripts/changes.mjs --check   what is wrong with the registry, the roadmap and the ledgers (exit code 1)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const TRACKS = ["correção", "ajuste", "feature", "remoção"];
export const STATES = ["aberta", "em andamento", "entregue", "verificada", "descartada"];
export const TABLE = "docs/changes/README.md";
export const CHANGES = "docs/changes/registro";
const OLD_DECISIONS = "docs/changes/decisions.md";
const DECISIONS = "docs/changes/decisions";
/** From this day on, a change and a decision have a file of their own; the table and decisions.md take none. */
export const OWN_FILE_FROM = "2026-12-22";

/** From this id on, the ledger of a feature or a removal opens with the fields of docs/contexts/_templates/ledger.md (ADR 0039). */
export const LEDGER_FIELDS_FROM = "2026-12-29";
const LEDGER_FIELDS = ["Responsável", "Base", "Autorização", "Progresso", "Evidência", "Bloqueios", "Próxima ação"];
const ROADMAP = "ROADMAP.md";
const CONTEXTS = "docs/contexts/README.md";
const CONTEXT_STATES = ["planned", "active", "blocked", "complete"];

const ID = /^\d{4}-\d{2}-\d{2}-\d{2}$/;
const cellsOf = (line) => line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim());

/** @typedef {{ id: string, track: string, context: string, summary: string, state: string, record: string }} Change */

/** The changes in the table of docs/changes/README.md. @param {string} text @returns {Change[]} */
export function tableChanges(text) {
  return text.split(/\r?\n/).filter((line) => line.startsWith("|")).map(cellsOf).filter(([id]) => ID.test(id ?? ""))
    .map(([id, track = "", context = "", summary = "", state = "", record = ""]) => ({ id, track, context, summary, state, record }));
}

/** A change from its own file: the title's id, the fields of its table and the first paragraph after it.
 * @param {string} text @returns {Change} */
export function parseChange(text) {
  const lines = text.split(/\r?\n/);
  const fields = new Map();
  let at = lines.findIndex((line) => line.startsWith("|"));
  if (at === -1) at = lines.length;
  for (; lines[at]?.startsWith("|"); at += 1) {
    const [name, value = ""] = cellsOf(lines[at]);
    fields.set(name, value);
  }
  const paragraph = [];
  for (const line of lines.slice(at)) {
    if (line.trim() && !line.startsWith("#")) paragraph.push(line.trim());
    else if (paragraph.length || line.startsWith("#")) break;
  }
  const field = (name) => fields.get(name) ?? "";
  return {
    id: /^# (\S+)/.exec(lines[0] ?? "")?.[1] ?? "", track: field("Trilha"), context: field("Contexto"), state: field("Estado"),
    record: field("Registro"), summary: paragraph.join(" "),
  };
}

const markdownIn = (root, folder) =>
  (existsSync(join(root, folder)) ? readdirSync(join(root, folder)).sort().map((name) => `${folder}/${name}`) : []);

/** Every change, by id. @param {string} root @returns {Change[]} */
export function listChanges(root) {
  const changes = new Map(tableChanges(readFileSync(join(root, TABLE), "utf8")).map((change) => [change.id, change]));
  for (const file of markdownIn(root, CHANGES)) {
    const change = parseChange(readFileSync(join(root, file), "utf8"));
    changes.set(change.id, change);
  }
  return [...changes.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

const tableOf = (changes) => [
  "| Id | Trilha | Contexto | Resumo | Estado | Registro |",
  "| -- | ------ | -------- | ------ | ------ | -------- |",
  ...changes.map(({ id, track, context, summary, state, record }) => `| ${[id, track, context, summary, state, record].join(" | ")} |`),
].join("\n");

/** @param {Change[]} changes */
export const openTable = (changes) => tableOf(changes.filter(({ state }) => state === "aberta" || state === "em andamento"));

/** The anchors GitHub gives a Markdown file: its `id`s and its headings. */
function anchorsOf(text) {
  const anchors = new Set([...text.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  for (const [, heading] of text.matchAll(/^#{1,6} (.+)$/gm)) {
    const slug = heading.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "").replaceAll(" ", "-");
    let name = slug;
    for (let n = 1; anchors.has(name); n += 1) name = `${slug}-${n}`;
    anchors.add(name);
  }
  return anchors;
}

function brokenLinks(root, file, text) {
  const problems = [];
  for (const [, link] of text.replace(/`[^`\n]*`/g, "").matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^[a-z][a-z\d+.-]*:/i.test(link)) continue;
    const [path, anchor] = link.split("#");
    const target = path ? resolve(root, dirname(file), decodeURIComponent(path)) : join(root, file);
    if (!existsSync(target)) problems.push(`${file}: o link ${link} não existe`);
    else if (anchor && target.endsWith(".md") && !anchorsOf(readFileSync(target, "utf8")).has(decodeURIComponent(anchor))) {
      problems.push(`${file}: ${relative(root, target)} não tem a âncora #${anchor}`);
    }
  }
  return problems;
}

const textOf = (root, file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : "");

/** The ledger a change must have, or links anyway. @param {string} root @param {string} file @param {Change} change */
function ledgerProblems(root, file, { id, track, state, record }) {
  const required = state === "em andamento" && (track === "feature" || track === "remoção");
  if (id < LEDGER_FIELDS_FROM || !(required || record.includes("ledger.md"))) return [];
  const path = new RegExp(`\\(\\.\\./\\.\\./\\.\\./(\\.superpowers/sdd/${id}-[a-z0-9-]+/ledger\\.md)\\)`).exec(record)?.[1];
  if (!path) return [`${file}: o Registro não tem o link do ledger da mudança (.superpowers/sdd/${id}-<slug>/ledger.md)`];
  if (!existsSync(join(root, path))) return []; // brokenLinks already says so
  const text = textOf(root, path);
  const problems = [];
  if (!new RegExp(`^Mudança: +${id}\\s*$`, "m").test(text)) problems.push(`${path}: falta a linha "Mudança: ${id}"`);
  for (const name of LEDGER_FIELDS) {
    if (!new RegExp(`^${name}: +\\S`, "m").test(text)) problems.push(`${path}: falta o campo ${name}`);
  }
  return problems;
}

/** @param {string} root */
function tableProblems(root) {
  const problems = [];
  const seen = new Set();
  const text = readFileSync(join(root, TABLE), "utf8");
  for (const [id = ""] of text.split(/\r?\n/).filter((line) => line.startsWith("|")).map(cellsOf)) {
    if (id && id !== "Id" && !/^:?-+:?$/.test(id) && !ID.test(id)) problems.push(`${TABLE}: o id ${id} não é AAAA-MM-DD-NN`);
  }
  for (const { id, track, state } of tableChanges(text)) {
    if (seen.has(id)) problems.push(`${TABLE}: a ${id} tem mais de uma linha`);
    seen.add(id);
    if (!TRACKS.includes(track)) problems.push(`${TABLE}: ${id}: Trilha desconhecida: ${track || "vazia"}`);
    if (!STATES.includes(state)) problems.push(`${TABLE}: ${id}: Estado desconhecido: ${state || "vazio"}`);
    if (id >= OWN_FILE_FROM) problems.push(`${TABLE}: a ${id} vai para ${CHANGES}/${id}.md, não para a tabela`);
  }
  return problems;
}

/** @param {string} root */
function roadmapProblems(root) {
  const text = textOf(root, ROADMAP);
  if (!text.trim()) return [`${ROADMAP}: não existe ou está vazio`];
  const problems = [];
  let active = 0;
  for (const [order = "", context, state, charter = ""] of text.split(/\r?\n/).filter((line) => line.startsWith("|")).map(cellsOf)) {
    if (!/^\d+$/.test(order)) continue;
    if (!CONTEXT_STATES.includes(state)) problems.push(`${ROADMAP}: ${context}: Estado desconhecido: ${state || "vazio"}`);
    if (state === "active") active += 1;
    if (!charter.includes("context.md")) continue;
    const path = /\((docs\/contexts\/[a-z0-9-]+\/context\.md)\)/.exec(charter)?.[1];
    if (!path || !textOf(root, path)) problems.push(`${ROADMAP}: ${context}: o charter não existe ou está vazio`);
  }
  if (active > 1) problems.push(`${ROADMAP}: há ${active} contextos active; pode haver um`);
  return problems;
}

/** What is wrong with the registry, the roadmap and the ledgers at `root`, one line each. @param {string} root @returns {string[]} */
export function registryProblems(root) {
  const problems = [];
  for (const file of markdownIn(root, CHANGES)) {
    const id = basename(file, ".md");
    if (!ID.test(id) || !file.endsWith(".md")) {
      problems.push(`${file}: o nome não é <id-da-mudança>.md`);
      continue;
    }
    const text = readFileSync(join(root, file), "utf8");
    const change = parseChange(text);
    if (change.id !== id) problems.push(`${file}: o título não começa com ${id}`);
    if (!TRACKS.includes(change.track)) problems.push(`${file}: Trilha desconhecida: ${change.track || "vazia"}`);
    if (!STATES.includes(change.state)) problems.push(`${file}: Estado desconhecido: ${change.state || "vazio"}`);
    if (!change.context) problems.push(`${file}: falta o Contexto`);
    if (!change.summary) problems.push(`${file}: falta o resumo depois da tabela`);
    if (["entregue", "verificada"].includes(change.state) && !change.record) problems.push(`${file}: uma mudança ${change.state} precisa do Registro`);
    problems.push(...brokenLinks(root, file, text), ...ledgerProblems(root, file, change));
  }
  for (const file of markdownIn(root, DECISIONS)) {
    if (!/^\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md$/.test(basename(file))) problems.push(`${file}: o nome não é <AAAA-MM-DD>-<slug>.md`);
    else problems.push(...brokenLinks(root, file, readFileSync(join(root, file), "utf8")));
  }
  problems.push(...tableProblems(root), ...roadmapProblems(root));
  if (!textOf(root, CONTEXTS).trim()) problems.push(`${CONTEXTS}: não existe ou está vazio`);
  for (const [, date] of readFileSync(join(root, OLD_DECISIONS), "utf8").matchAll(/^## (\d{4}-\d{2}-\d{2})/gm)) {
    if (date >= OWN_FILE_FROM) problems.push(`${OLD_DECISIONS}: a decisão de ${date} vai para o arquivo da mudança ou para ${DECISIONS}/`);
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [option, ...rest] = process.argv.slice(2);
  if (rest.length || (option && option !== "--all" && option !== "--check" && !ID.test(option))) throw new Error("Uso: changes.mjs [--all | --check | <id>]");
  const root = fileURLToPath(new URL("..", import.meta.url));
  if (option === "--check") {
    const problems = registryProblems(root);
    if (problems.length) {
      console.error(problems.join("\n"));
      process.exitCode = 1;
    } else console.log("Registro, roadmap e ledgers conferidos.");
  } else {
    const changes = listChanges(root);
    console.log(option ? tableOf(option === "--all" ? changes : changes.filter(({ id }) => id === option)) : openTable(changes));
  }
}
