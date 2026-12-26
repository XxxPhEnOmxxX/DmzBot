# Relatório — 2026-12-13-12, catálogo de recursos da empresa

[Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-24-catalogo-de-recursos.md) · [plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-24-catalogo-de-recursos.md) · [ledger](ledger.md) · [registro](../../../docs/changes/registro/2026-12-13-12.md)

## Resultado

Um servidor MCP, um app conectado da empresa ou o Postiz não vale para nenhum bot até ser liberado a todos, a bots ou a um grupo (que vale para os de baixo). Libera e retira quem tem `connectors.manage`, na tela ou pelo agente. Retirar vale no próximo uso e avisa as automações dos bots atingidos. Um endereço interno exato pode ser liberado para servidor MCP e para sondagem de canal. `webhooks.create` deixou de ter desconto.

Q886 respondida: o aviso fica no painel da automação, fora do filtro “Precisa de mim”.

## Critério e teste

| Critério da spec | Teste |
| --- | --- |
| Recurso novo não aparece em nenhum bot sem concessão | `server/host/mcp-servers-host.test.ts`, `server/company-apps.e2e.test.ts`, `server/postiz.e2e.test.ts` (Postiz conectado e não liberado), `server/resource-grants.e2e.test.ts` |
| Tirar a concessão vale no próximo uso, sem reiniciar o servidor | `server/resource-grants.e2e.test.ts`, `server/resource-revoked.e2e.test.ts`, `server/resource-revoked-prestart.e2e.test.ts` (motor adiantado) |
| Tela e agente fazem o mesmo | `server/routes/resource-grants.test.ts` e `server/routes/internal-mcp-release.test.ts`; `server/org-setup-requests.test.ts` e `server/routes/bot-unit.test.ts` (entrar em grupo) |
| Nenhum turno sem pessoa abre cartão | `server/routes/internal-mcp-release.test.ts` (sem pessoa), `server/routes/internal-org.test.ts` (mover sem pessoa), `server/resource-revoked.e2e.test.ts` |
| Todo caminho passa pela função única | `server/company-apps.paths.test.ts` (apps, servidores MCP e quem grava concessão) |
| Exemplo com pessoa presente | em partes: `server/mcp-share.e2e.test.ts` (cartão, endereço interno, um bot recebe e o outro não), `server/resource-grants.e2e.test.ts` (o motor recebe o servidor), `src/components/bot-settings/released-resources.dom.test.ts` (“peça ao administrador”) |
| Exemplo sem ninguém olhando | `server/resource-revoked.e2e.test.ts` (o aviso fica no painel da automação, Q886) |
| Bot criado por bot e pacote importado não herdam concessão | `server/host/mcp-servers-host.test.ts` (cópia), `server/resource-grants.e2e.test.ts` (exportar e importar), `server/company-apps.paths.test.ts` |
| `webhooks.create` sem desconto, Membro semeado sem a permissão | `server/identity/webhook-permission.e2e.test.ts` |
| Liberar endereço interno nunca é de automação | `server/routes/internal-mcp-release.test.ts`, `server/internal-addresses.test.ts`, `server/mcp-unreleased-address.test.ts` |
| Catálogo de ferramentas dentro do teto | `server/drivers/own-mcp-session-budget.test.ts`, `server/drivers/own-mcp-session-budget-no-device.test.ts`, `server/drivers/session-tool-budget.test.ts` |
| Telas, dois temas, 1440 e 390 | testes DOM de `src/components/release/` e `src/identity/groups.dom.test.ts`; capturas das telas de grupo conferidas na F8c e no fechamento, guardadas fora do repositório |

## Limites

- Um exemplo com pessoa presente, do pedido de conexão ao uso, numa única execução, não existe; as partes têm teste.
- Mover bot ou grupo sem pessoa é recusado, como qualquer operação de grupo, até haver mandato ali.
- Credenciais próprias de um grupo e concessão pelo responsável ficaram fora, como a spec diz.
- A concessão decide quem recebe o recurso; não protege a chave do bot que a recebe.

## O que não rodou

- A suíte inteira e o gate completo (fica para o fim da fila, por decisão do usuário).
- Os e2e de tela de `scripts/testing/` e o build empacotado.
- Qualquer provedor, modelo ou serviço real; tudo com motor e servidores falsos em servidor isolado.
- CI do GitHub Actions, desligado.

## Validação no ambiente funcional (2026-12-26, `main` `546e948864`)

Feita pela sessão Chefe (por subagente), só por HTTP, sem navegador, com o motor Claude por assinatura.

Passaram os passos 1, 3, 4, 5 e 6 (1, 3 e 5 só pela API; no 3, a ferramenta aparecendo no turno não foi provada; no 6, o endereço interno é salvo e ligado, e a recusa só vem no teste da conexão). Passo 2 não foi feito: não havia servidor MCP de teste que respondesse.

## Gate e validação finais (2026-12-26)

- Gate completo verde, 26/26 (run 51998581210), sobre a `main` `6580403499` (#728).
- Validação final no ambiente funcional sobre a `main` `25f8e53827` (#722), só por API, sem navegador: 4 verificações passaram, 0 falharam e 2 não foram validadas (ferramenta no turno e retirada vista em automação; liberar a um grupo).
