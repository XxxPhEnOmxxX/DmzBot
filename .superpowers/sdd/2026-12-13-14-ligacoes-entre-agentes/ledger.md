# Ledger — 2026-12-13-14

## L1 — Tabela e regras (2026-12-24)

- `identity.db` v4, `agent_links` (commit próprio, base da v5 dos grupos).
- `shared/agent-link.ts`, `server/identity/agent-links.ts`, `server/agent-links/{policy,links}.ts`, eventos `agents.link-*` na Auditoria.
- Teste vermelho antes: `db.test.ts` com `no such table: agent_links`; os três arquivos novos com módulo ausente.
- Fora da L1: nenhuma rota, ferramenta, tela ou mudança de alcance; a ligação calculada do DmzBot é da L2; validar que a ponta existe é de quem chamar (L4 e L5b); o limite de rodadas é aplicado na L3; "quem entra" num grupo como ponta é casado na L9 e L10.

## L2 — Porta única (2026-12-24)

- `server/agent-links/reach.ts`, `server/host/agent-link-facts.ts`; `list_bots` marca “by link”.
- Teste vermelho antes: os dois arquivos novos com módulo ausente.
- Pendente para a L3: a conversa de quem atende e o envio; `servingLink` (não repasse) no turno atendido.
- `isAdmin` das regras é quem tem `bots.manage` (o diretório de pessoas não expõe o papel).
