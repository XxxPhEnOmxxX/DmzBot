# Relatório — 2026-12-23-06, endereços internos na carga de dados

A carga de dados é fechada para endereço interno. Quem tem `agents.network` libera o endereço exato na finalidade “Dados”, na tela ou pelo cartão que o agente mostra no chat, e a carga obedece ao acesso à internet dos agentes ([ADR 0031](../../../docs/architecture/decisions/0031-enderecos-internos-na-carga-de-dados.md)).

## Critérios de aceite da spec

| Critério | Prova |
| --- | --- |
| Sem entrada, a carga interna é recusada; com entrada, carrega | `server/identity/data-internal-address.e2e.test.ts`; `server/data/load-address.test.ts` |
| Porta de banco só em “Dados” | `server/internal-addresses.test.ts` (“the data list”) |
| Nome que passa a resolver para outro IP é recusado | `server/data/load-address.test.ts` |
| A entrada de “Dados” não abre o navegador | `server/internal-addresses.test.ts` (“is only for its own list”) |
| Bot com lista própria sem o destino é recusado | `server/host/load-network.test.ts` |
| Carga pública no modo restrito é recusada; permitida, entra em “Destinos alcançados” | o e2e acima; `load-network.test.ts` |
| Automação recusada registra e avisa | o e2e acima (rotina de verdade, um aviso para duas recusas) |
| Script de rotina alcança a origem pública e nada mais da máquina | `server/identity/routine-script-own-origin.e2e.test.ts`; `server/host/routine-script-fetch.own-address.test.ts` |
| Turno que atende ligação não alcança endereço interno | `server/agent-links/agent-links.e2e.test.ts` (o turno não recebe ferramenta de dados); `load-address.test.ts` (conversa cercada) |
| Cartão só com `agents.network` e pessoa presente; bytes medidos | `server/app-settings/host.test.ts`; golden do catálogo, +21 bytes por turno |

Tela e cartão: servidor isolado, motor falso, Midnight e Daylight, 1440 e 390 px.

## Limites conhecidos

- A sugestão de endereço do cartão se perde quando o servidor reinicia; o campo aparece vazio.
- MySQL em endereço interno recusa `ssl-mode=verify_identity`. MySQL público resolve o nome de novo ao conectar.
- Armazenamento de objetos (`s3`, `gs`, `r2`, `az`, `hf`) é recusado com acesso restrito; no modo Livre o registro leva o domínio do provedor, aproximado.
- Os demais limites estão no [registro](../../../docs/changes/registro/2026-12-23-06.md).

## Não rodado

- A suíte inteira.
- O gate completo (no goal, o do fim).
- Carga contra banco de dados real: só existe o que a L0 e a Q801 provaram com as extensões reais e ouvintes falsos (conexão no IP conferido). Autenticação, TLS e dados reais não foram provados. Os testes com `DMZ_TEST_DUCKDB_EXTENSIONS=1` não rodaram nesta fatia.
- Prova no ambiente funcional: a posterior está no fim deste relatório.

## Validação no ambiente funcional (2026-12-26, `main` `546e948864`)

Feita pela sessão Chefe (por subagente), só por HTTP, sem navegador, com o motor Claude por assinatura.

Passaram os passos 1, 2 (o cartão na conversa da segunda pessoa não foi conferido) e 5. Passos 3 (CSV público de terceiro) e 4 (mudaria a internet de todos os agentes) não foram feitos.

## Gate e validação finais (2026-12-26)

- Gate completo verde, 26/26 (run 51998581210), sobre a `main` `6580403499` (#728).
- Validação final no ambiente funcional sobre a `main` `25f8e53827` (#722), só por API, sem navegador: 1 verificação passou, 0 falharam e 2 não foram validadas (cartão dos endereços liberados; CSV público e "Só destinos permitidos").
