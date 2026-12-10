# Spec — Retirar a camada Enterprise do OpenMausBot

Mudança 2026-12-10-07 (remoção). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-10-07-retirar-enterprise/grilling.md). Decisão: [decisions.md](../../../changes/decisions.md), entrada “Sem licença Enterprise e só a licença com menção ao OpenMausBot”.

## Objetivo e experiência

O DmzBot não usa a licença Enterprise do OpenMausBot. A camada `enterprise/`, de outro autor e sob licença que proíbe desativar a checagem, sai do repositório. As funcionalidades implementadas no núcleo ficam sempre disponíveis, sem chave.

Resultado observável:

- O dono ou um admin usa o teto de gasto mensal (`budgets`), os preços de venda e a coluna de cobrança no Uso (`billing`), a marca de `brand.json` (`whitelabel`) e Configurações → Instalações (`admin`, quando há agente de frota) sem configurar licença.
- Configurações não mostra cartão, estado ou aviso de licença. Nenhuma rota, variável, arquivo ou texto pede chave.
- Com `OMB_ADMIN_URL`, `OMB_ADMIN_WORKSPACE` ou `OMB_ADMIN_MEMBERSHIP` definidos, o servidor não sobe e diz que o workspace hospedado não está disponível no DmzBot.

## Escopo

Incluído:

| Área | O que sai ou muda |
| --- | --- |
| Pasta | `enterprise/` inteira (código, testes, `LICENSE`, `README.md`, `FEATURES`, `scripts/issue-license.mjs`). |
| Gate | `server/enterprise.ts`: saem o carregamento da camada, `entitled()`, edição, licença, grace, `createWorkspaceAccess` e os tipos de `WorkspaceAccess`. Ficam só as funções de configuração do modo hospedado que o núcleo ainda consulta (`hostedWorkspaceConfigured`, `hostedWorkspaceConfiguration`, `workspaceMembership`, `sharedWorkspaceFullAccessConfigured`). |
| Funcionalidades | `server/brand.ts`, `server/spend.ts`, os preços de `billing` em `server/index.ts` e `/api/fleet` em `server/routes/status.ts` deixam de consultar entitlement. |
| Login hospedado | Saem `workspaceAccess` e o que depende dele em `server/index.ts` e `server/routes/threads.ts`: rotas `/api/auth/hosted/*`, autorização de visualizador hospedado, acesso total ao workspace compartilhado, membership pelo portal e as rotas do Slack hospedado. O boot recusa o modo hospedado configurado. |
| Licença no servidor | `server/license-source.ts`, `license-proof.ts`, `license-seats.ts`, `routes/license.ts` e seus testes; `/api/license`, `/api/edition`, o campo `edition` do status de configuração, a releitura periódica, o aviso de licença no log de partida, o limite de assentos em `routes/config.ts` e `routes/seats.ts` e a leitura de licença pelo connector em `request-auth.ts`. |
| Licença na interface | `LicenceCard`, `LicenseExpiryBanner`, `src/lib/licence-state.ts`, `src/licence-preview.tsx`, o campo `edition` de `src/state/config-status.ts`, `config-status-frame.ts` e `usage-snapshot.ts`, e os usos em `UsageBudget`, `WorkspacesSection`, `PeopleSection`, `SignInAccessCard`, `SettingsWindow`, `OverviewPage` e nos previews. As chaves de catálogo que só esses componentes usam saem dos 19 catálogos. |
| Connector | `connector/src/licence.ts`, `connector/test/licence-write.test.ts` e a parte de licença de `customer-run.ts`, `protocol.ts`, `audit.ts`, `adopted-home.ts`, `main.ts`, `policy.ts` e `connector/test/fake-admin.ts`. |
| Implantação | `OMB_LICENSE_KEY` e os comentários de licença em `compose.yaml`, `deploy/docker-compose.yml` e `deploy/install.sh` (opção, validação, `report_licence`). |
| CI e build | Job `foss`; `.github/workflows/contributors.yml`; linha `/enterprise/` do CODEOWNERS; checagens de `enterprise/` em `docker.yml` e `npm-package.yml`; ramos da camada em `scripts/bundle-server.mjs` e `scripts/build-npm-package.mjs`; `enterprise/**` em `vite.config.ts`, nos pesos de shards e nas listas de `scripts/ci-scope.*`; `enterprise/server` em `server/bot-box/env.test.ts`. |
| Documentação | Charter de Distribuição e operação e charters que citam licença ou camada Enterprise. |

Excluído (grilling, “Fora do escopo”): domínios `*.openmausbot.com` e nomes dos serviços ligados a eles; o resto do modo hospedado; os arquivos `license.key` e `license.last-good` já gravados; a existência do connector; renomear `server/enterprise.ts` e as demais menções ao OpenMausBot, que são da 04; `apps/docs/` e `docs/history/`, que a 04 trata.

Restrição: sem migração (decisão “Sem usuários em produção”). Nenhuma dependência nova.

## Design

- **Edição única.** Não existe mais “edição”. Quem lia `edition.features` passa a tratar a funcionalidade como disponível; a disponibilidade real vem da configuração de cada uma (`billing.prices`, o teto de `budgets`, `brand.json`, `fleet.available` e o scope admin).
- **Boot com modo hospedado.** Antes de aceitar requisições, `server/index.ts` verifica `hostedWorkspaceConfigured()`; se verdadeiro, escreve no log uma linha dizendo quais variáveis remover e encerra com código diferente de zero. Desktop, Cloud home e servidor comum não definem essas variáveis e não mudam.
- **Assentos.** Sem licença não há limite: convites e listas de acesso não consultam mais contagem de assentos. `routes/seats.ts` continua contando pessoas para a tela, se a tela usar a contagem.
- **Connector.** Deixa de receber, conferir, gravar e auditar licença. O resto do protocolo dele não muda.
- **Dados.** `license.key` e `license.last-good` não são lidos, escritos nem apagados.
- Não há eventos, transações ou concorrência novas: só saem produtores e leitores de estado de licença.

## Interfaces e UX

- Saem as rotas `GET /api/license`, `GET /api/edition` e `/api/auth/hosted/{start,callback,app}`, o cabeçalho de prova de licença e o campo `edition` no frame de configuração.
- `/api/fleet` responde conforme o scope admin e a presença do agente de frota, sem 403 de licença.
- Configurações perde o cartão de licença e o banner de expiração. As seções de orçamento, cobrança e instalações aparecem pelas próprias condições. Conferir em Midnight e Daylight, tela larga e estreita.

## Segurança e operação

- A chave de licença deixa de existir como segredo: nenhuma leitura de `OMB_LICENSE_KEY`.
- `/api/fleet` continua exigindo scope admin; a única autorização que sai é a da licença.
- Um servidor com modo hospedado configurado falha cedo e explica, em vez de subir com login quebrado (503).

## Verificação e mudança

- TDD: antes de cada retirada, os testes que afirmam o comportamento novo falham (funcionalidade disponível sem licença, rota de licença inexistente, boot recusado com `OMB_ADMIN_URL`, front sem cartão de licença).
- Testes que só existem para a licença ou o login hospedado saem junto com o código; `hosted-models-api.test.ts` é reescrito sem `workspace-access`, ou sai inteiro se o que ele cobre depender do login.
- Gate inteiro: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm i18n:check` e o agregador `CI` aplicável, na cópia Linux do WSL.
- Critérios de aceite: `git ls-files enterprise` vazio; `git grep -n "entitled(\|OMB_LICENSE_KEY\|/api/license\|/api/edition\|license-source\|LicenceCard"` sem ocorrências fora de `docs/history/`, `apps/docs/` e desta spec; o servidor sobe sem licença, `/api/edition` responde 404, e o teto de gasto e os preços funcionam numa fixture isolada.
- Charter: “Camada Enterprise” sai das invariantes, a licença sai dos dados possuídos, `license.ts` sai das rotas, `server/enterprise.ts` deixa de ser ponto de entrada da camada, e o propósito perde “licenciamento Enterprise”.
