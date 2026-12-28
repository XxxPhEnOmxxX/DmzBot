# Ledger — 2026-12-27-91

[Registro](../../../docs/changes/registro/2026-12-27-91.md) · [Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-27-configurar-a-estrutura-por-linguagem-natural.md) · [Plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-27-configurar-a-estrutura-por-linguagem-natural.md) · [Grilling do Studio](../2026-12-27-85-studio/grilling.md)

## Levantamento, spec e plano (2026-12-28)

Lido no código, sem executar nada: nenhum teste de produto, typecheck, lint ou servidor, por ordem da tarefa.

- **O executor já aceita o bot** (`apply(..., { via: "bot", botId })`), mas `pause`, `set_bot_app`, `set_bot_skill`, `set_bot_servers`, `release_resource` e `withdraw_resource` declaram só a tela.
- **`mcp_server` já libera a setor,** com `group:` nos nomes (`server/routes/internal-mcp-release.ts`), por um caminho que não passa pelo executor.
- **A barra manda só nomes,** no próprio texto (`StudioComposer.tsx`, `studio.talk.aboutText`).
- **O aviso com desfazer é local à tela** (`use-studio-changes.ts`): mudança feita por bot só atualiza o mapa.
- **Operador fica fora da conversa.** A spec da 82, aprovada pelo usuário, diz que “nenhuma ferramenta concede”, e a rota repete. Uma primeira versão desta spec o incluía; foi corrigida.
- **A 88 tem spec e plano, sem código na `main`.** T4, T10 e T13 daqui estão bloqueadas por ela.

## Revisão do Chefe (2026-12-28)

Devolvida com dez achados, todos corrigidos. Decisões dele: P1 só reduz; P2 no executor; P3 como recomendada; P4, repasse só lê e só restringe.

**Conferido no código na correção:**

- Pausar bot pede `server.manage`; desbloquear app ou servidor pede também `connectors.manage`, salvo no próprio DmzBot (`bot-floor.ts`).
- **Conteúdo de fora:** a porta de `held-actions.ts` já segura `app_settings` e `mcp_server`, com `withdraw` (classe “Dar acesso”). Só `team-setup-requests` está como `OWN` e, em `internal-org.ts`, não consulta a marca: é `group_setup` que aplica na hora.
- **Erros da primeira versão que a revisão não citou:** pausar, bloquear, liberar e retirar são `alone`, então “três bots” são três mudanças; e retirar recurso pede sim no executor, mas não em `mcp_server`.
- **Envio em seu nome, pesquisa paga e “sempre permitido”** passam a só restringir pela conversa, pelo mesmo motivo da P1.

**Aviso à 88 e à 96:** `change_group` e `activate_group` já são operações de grupo de mensageiro (`server/messengers/group-operations.ts`). O executor escolhe a família só pelo nome. A família ainda não está montada.

**A conferir na execução:** se a 88 entregou `activate_group` e `set_reach` pela conversa (T1).

**Pergunta aberta:** U1, ao usuário (hora da prova com modelo real).

## Aprovação (2026-12-28)

Spec e plano aprovados pelo Chefe, com a U1 pendente do usuário. A T3 precisa chamar de verdade as três rotas em conversa marcada: a conclusão de que só `group_setup` muda veio de leitura.
