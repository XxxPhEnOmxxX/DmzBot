# Grilling — endereços internos na carga de dados (2026-12-24)

**Pedido:** decidir quem pode apontar um bot para endereços internos no `data_load` ([registro](../../../docs/changes/registro/2026-12-23-06.md)).

**Mudanças relacionadas:** 2026-12-24-26 (o `fetch` de rotina recusa a própria máquina), 2026-12-13-12 (catálogo de recursos, que também libera endereço interno), 2026-12-14-28 (mandato e acompanhamento), 2026-12-13-13 (conteúdo de fora), 2026-12-13-14 (ligações entre agentes), [ADR 0012](../../../docs/architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md).

**Recomendações:** todas aceitas em 2026-12-24, sem divergência. A proposta inicial do registro (quem gerencia o bot autoriza, por lista no bot) foi trocada pela recomendação da Q743.

## Fatos levantados

Lidos no código em `5059b05d43`; nenhuma carga por endereço ou banco foi executada (a máquina não tem as extensões do DuckDB).

- A carga roda no processo do servidor, fora da caixa, e o endereço vai direto ao DuckDB, sem conferência (`server/data/tools.ts`, `planLoad` e `loadDatabase`; `server/data/stage.ts`).
- A rota interna das ferramentas de dados pede só `chat`.
- Já existe "Endereços internos liberados": finalidades `apps` e `browser`, endereço exato, IPs gravados, auditado, `agents.network` (`server/internal-addresses.ts`, `server/routes/internal-addresses.ts`, `src/components/settings/InternalAddresses.tsx`). Nenhuma finalidade libera portas de banco (`NEVER_PORTS`).

## Decisões

| Q | Decisão |
| --- | --- |
| Q742 | Os endereços internos fecham já, como correção, antes de a liberação existir. A execução é de outra sessão; até a liberação, banco interno não carrega. |
| Q743 | Quem libera é o administrador com `agents.network`, na tela "Endereços internos liberados". |
| Q744 | O endereço liberado vale para todos os bots com ferramentas de dados; a lista de rede do próprio bot, que só restringe, também vale na carga. |
| Q745 | Portas de banco podem ser liberadas, só na finalidade nova "Dados". |
| Q746 | A carga de endereço público obedece a "Acesso à internet dos agentes" e à lista do bot, e entra em "Destinos alcançados". |
| Q747 | O script de rotina pode chamar o próprio servidor só pelo endereço público configurado (`DMZ_PUBLIC_URL`); o resto da própria máquina é recusado. |

## Fora do escopo

Cadastro de fontes de dados com credencial guardada (2026-12-13-12); liberar faixa ou curinga; exceção no shell da caixa.

## Confirmação

Usuário, 2026-12-24: "Prossiga com as recomendações" (transmitida pelo orquestrador).

- **2026-12-24, spec e plano aprovados.** **Citação:** “Aprovo as cinco”, do usuário, em resposta aos PRs #343 a #347, transmitida pelo Chefe.
