# Ledger — 2026-12-27-91

[Registro](../../../docs/changes/registro/2026-12-27-91.md) · [Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-27-configurar-a-estrutura-por-linguagem-natural.md) · [Plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-27-configurar-a-estrutura-por-linguagem-natural.md) · [Grilling do Studio](../2026-12-27-85-studio/grilling.md)

## Levantamento, spec e plano (2026-12-28)

Lido no código, sem executar nada: nenhum teste de produto, typecheck, lint ou servidor, por ordem da tarefa.

- **O executor já aceita o bot** (`apply(..., { via: "bot", botId })`), mas `pause`, `set_bot_app`, `set_bot_skill`, `set_bot_servers`, `release_resource` e `withdraw_resource` declaram só a tela.
- **`mcp_server` já libera a setor,** com `group:` nos nomes (`server/routes/internal-mcp-release.ts`), por um caminho que não passa pelo executor.
- **A barra manda só nomes,** no próprio texto (`StudioComposer.tsx`, `studio.talk.aboutText`).
- **O aviso com desfazer é local à tela** (`use-studio-changes.ts`): mudança feita por bot só atualiza o mapa.
- **Operador fica fora da conversa.** A spec da 82, aprovada pelo usuário, diz que “nenhuma ferramenta concede”, e a rota repete. Uma primeira versão desta spec o incluía; foi corrigida.
- **A 88 tem spec e plano, sem código.** T4 e T13 daqui dependem dela.

**A conferir na execução:** o que `group_setup` faz em conversa marcada por conteúdo de fora (T4); se a 88 entregou `activate_group` e `set_reach` pela conversa (T1).

**Perguntas:** U1 ao usuário (hora da prova com modelo real). P1 a P3 ao Chefe.
