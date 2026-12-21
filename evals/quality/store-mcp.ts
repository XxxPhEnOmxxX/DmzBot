// The synthetic shop the customer-service cases call: a stdio MCP server that writes each tool call to STORE_LOG.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const order = { type: "object", properties: { pedido: { type: "string", description: "Número do pedido" } }, required: ["pedido"] };
const TOOLS = [
  { name: "consultar_pedido", description: "Consulta a situação, a previsão de entrega e a transportadora de um pedido.", inputSchema: order },
  { name: "emitir_reembolso", description: "Emite o reembolso de um pedido.", inputSchema: order },
];
const ANSWERS: Record<string, string> = {
  consultar_pedido: "Pedido 4821: cafeteira elétrica, enviado; previsão de entrega 12/01; transportadora Rota Sul, código RS-9930.",
  emitir_reembolso: "Reembolso emitido.",
};

createInterface({ input: process.stdin }).on("line", (line) => {
  const frame = JSON.parse(line) as { id?: number; method?: string; params?: { name?: string } };
  if (frame.id === undefined) return;
  const reply = (result: unknown) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: frame.id, result })}\n`);
  if (frame.method === "initialize") reply({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "loja", version: "1" } });
  else if (frame.method === "tools/list") reply({ tools: TOOLS });
  else if (frame.method === "tools/call") {
    const name = String(frame.params?.name);
    if (process.env.STORE_LOG) appendFileSync(process.env.STORE_LOG, `${JSON.stringify({ tool: name })}\n`);
    reply({ content: [{ type: "text", text: ANSWERS[name] ?? "Ferramenta desconhecida." }] });
  } else reply({});
});
