# Plano — Liberar endereços internos para a carga de dados (2026-12-23-06)

[Spec](../specs/2026-12-24-enderecos-internos-na-carga.md). Aprovado pelo usuário em 2026-12-24. TDD; sem migração, serviço real ou subagente. Linhas e arquivos são de `5059b05d43`; confira na `main` antes de editar. Os testes usam servidores locais do próprio teste.

## Estado da `main` em 2026-12-24 (`7db7025dc4`)

- A correção está na `main`: `server/data/load-address.ts`. HTTP, HTTPS e Google Sheets já são baixados pelo servidor com o endereço fixado (`safeFetch`); de L0 restam Postgres, MySQL e o armazenamento de objetos.
- **MySQL não é preso ao IP conferido:** o Chefe decidiu manter a verificação de identidade do TLS ([registro](../../../changes/registro/2026-12-23-06.md#fechamento-correção)). A spec promete conexão só a um IP gravado. Resolvido pela Q801 (2026-12-25): no interno o IP conferido entra no lugar do nome e `verify_identity` é recusado; o público segue como estava.
- A 2026-12-13-14 (turno de ligação), a 2026-12-24-26 e o servidor do mandato e do acompanhamento (2026-12-14-28) já entraram: o caso do turno de ligação é testado em L2.

## Fatias

| Fatia | Depende | `server/index.ts` | `route-permissions.ts` | `src/locales` |
| --- | --- | --- | --- | --- |
| L0 prova da fixação de IP | autorização para instalar as extensões do DuckDB | não | não | não |
| L1 finalidade "Dados" no servidor | — (combinar com a 2026-12-13-12) | não | não (a rota existe) | não |
| L2 a carga usa a lista | L0, L1 e a correção (guarda em `server/data/load-address.ts`) | sim, ligação, sem crescer | não | a conferir (frase da recusa) |
| L3 política, lista do bot e destinos | L2; par da F7 da 2026-12-14-28 | sim, ligação, sem crescer | não | não |
| L4 tela e cartão do agente | L1 | não | não | sim |
| L5 script de rotina e origem pública | 2026-12-24-26 | não (a conferir) | não | não |
| L6 documentos e e2e | todas | — | — | — |

**Divisão com a 2026-12-13-12:** quem entregar primeiro faz a parte comum (L1: regra de porta por finalidade; L4: tela montada pela lista de finalidades). A segunda só acrescenta a finalidade dela e os textos. L1 e L4 não rodam em paralelo com a F7 da 13-12.

### L0 — prova

Provar, em rascunho, com servidores locais: Postgres com `hostaddr`; MySQL pelo IP conferido; HTTP baixado pelo `safeFetch` e lido de arquivo, ou proxy local; s3, gs, az, r2 e hf recusando endereço próprio de quem chama. Se algum não fixar, voltar ao usuário antes de L2.

### L1 — lista

- **Arquivos:** `server/internal-addresses.ts` (finalidade `data`, tipos `postgres` e `mysql`, porta por finalidade, recusa de usuário e senha), `server/routes/internal-addresses.ts`, `shared/`, testes ao lado.
- **Teste vermelho:** porta 5432 aceita em `data` e recusada em `apps` e `browser`; entrada `data` não libera o navegador; metadados e portas do DmzBot seguem recusados.

### L2 — carga

- **Arquivos:** `server/data/load-address.ts` (criado pela correção) e teste; `server/data/tools.ts`; `server/data/stage.ts` se L0 pedir proxy; ligação no `server/index.ts`.
- **Inclui:** turno que atende ligação entre agentes não alcança interno (quando a 13-14 existir o turno de ligação; antes disso, o caso não existe e o teste entra junto dela).
- **Teste vermelho:** liberado carrega; IP diferente dos gravados é recusado; redirecionamento para interno não liberado é recusado.
- **Sem ninguém olhando:** recusa devolvida ao modelo; registro pelo `record` da 2026-12-14-28 quando existir (`gate-refused`).

### L3 — carga pública

- **Arquivos:** `server/agent-network/policy.ts` (reuso), `server/host/agent-network.ts`, `server/data/load-address.ts`, ligação.
- **Limite declarado (2026-12-25):** armazenamento de objetos (`s3`, `gs`, `r2`, `az`, `hf`) é recusado com acesso restrito, porque o DuckDB escolhe o host; no modo Livre o registro leva o domínio do provedor, aproximado.
- **Teste vermelho:** modo restrito recusa destino fora da lista; a lista do bot restringe; o destino aparece no registro, sem caminho nem credencial.

### L4 — tela e agente

- **Arquivos:** `src/components/settings/InternalAddresses.tsx` e teste; `shared/settings-places.ts`; `shared/app-settings.ts` e `server/app-settings/cards.ts` (cartão, com o endereço preenchido); `server/drivers/agents-app-settings-tool.ts`; `src/locales`.
- **Teste vermelho:** sem `agents.network` o cartão não libera; turno sem pessoa não recebe cartão; golden do catálogo, com os bytes medidos.
- **Tela:** `verify-dmz`, dois temas, 1440 e 390 px.

### L5 — script de rotina

- **Arquivos:** `server/host/routine-script-fetch.ts` e teste; `server/host/routine-script-tools.ts` se a origem vier de fora.
- **Teste vermelho:** a origem de `DMZ_PUBLIC_URL` passa com interface simulada; outra porta ou outro nome da própria máquina é recusado, também por redirecionamento.

### L6 — documentos e prova

Emenda da ADR 0012 (5.5 e 5.6), charters, documentação de auto-hospedagem, e2e em servidor isolado com motor falso. A carga real de banco depende das extensões: sem a autorização, fica "não provada" e dita no relatório.

## Entrega

Testes focados e os que importam os arquivos tocados, `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check`, ledger e relatório. Push, PR e merge são do orquestrador.
