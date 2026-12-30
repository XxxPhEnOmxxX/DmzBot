// Dev-only: made-up demands and lines of work for the preview's work views (&look=demands|operation).
const DAY = Date.UTC(2026, 11, 29, 12);
const owner = { id: "b0", name: "Conciliador" };
const row = (id: string, status: string, title: string, more: object = {}) =>
  ({ view: "all", id, label: "", status, owner, version: 1, title, need: "", owes: "bot", reason: null, urgent: false, dueAt: null, nextCheckAt: null, createdAt: DAY, updatedAt: DAY, ...more });
const OPEN = [
  row("d1", "unassigned", "Cotação de frete para Curitiba", { owner: null }),
  row("d2", "active", "Conciliar o extrato de dezembro"),
  row("d3", "waiting", "Contar o lote 14 do estoque", { need: "Falta dizer em que prateleira está.", owes: "person", yours: true }),
  row("d4", "authorization", "Enviar a segunda via do boleto", { urgent: true, yours: true }),
  { view: "outline", id: "d5", label: "Reembolso", status: "stalled", owner, version: 1, opens: true },
];
const line = (id: string, name: string, more: object = {}) =>
  ({ id, origin: "contact", label: null, name, mine: false, sessions: 1, status: "working", blocked: null, paused: false, taken: null, handedOn: [], since: DAY, ...more });
const LINES = [line("l1", "Carla Nunes"), line("l2", "Pedido 4812", { origin: "item", label: "Pedido", status: "waiting", blocked: "approval" }), line("l3", "Marcos Lima", { taken: { by: "Olga", mine: false, at: DAY } })];
const detail = { line: LINES[0], sessions: [], notes: "- Prefere receber de manhã.", session: "t", earlier: null, can: ["guide", "pause", "cancel", "take"],
  messages: [{ id: "m1", at: DAY, role: "user", kind: "text", text: "Meu pedido ainda não chegou." }, { id: "m2", at: DAY, role: "bot", kind: "text", text: "Vou conferir com a transportadora e já respondo." }] };

/** The answer to a route of the work views; null for any other. */
export function workAnswer(path: string): object | null {
  if (/\/demands(\/mine)?\?/.test(path)) return path.includes("closed=1") ? { demands: [row("d9", "done", "Cadastrar o fornecedor novo")], total: 1 } : { demands: OPEN, total: OPEN.length };
  if (/^\/api\/demands\/\w+$/.test(path)) return { demand: { ...OPEN[3], quote: "Manda de novo o boleto, por favor.", evidence: "", asks: [{ id: "k", tool: "send_email", target: "carla@example.com" }] }, can: ["authorize", "cancel"] };
  if (path.includes("/lines/counts")) return { counts: { total: { open: 3, done: 41, failed: 2 } } };
  if (path.includes("/lines?")) return path.includes("/bots/b0/") ? { lines: LINES, total: LINES.length } : { lines: [], total: 0 };
  return /\/lines\/\w+/.test(path) ? detail : null;
}
