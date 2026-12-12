# Grilling — Retirar a camada Enterprise do OpenMausBot (2026-12-10)

Pedido do usuário: “Eu tenho essas funcionalidades enterprise que antes eu tinha implementado licensas restritas só que agora eu removi e como eu não vou distribuir mais o software eu quero ativalas por padrão no projeto”, seguido de “Eu não vou usar a licensa enterprise então” e “Confirmo e verifique se algum processo não vai quebrar ao remover”.

Mudança: 2026-12-10-07. Relacionadas: 2026-12-10-04 (menções ao OpenMausBot, escopo ampliado aqui), 2026-12-10-01 (só pt-BR), 2026-12-09-10 (domínios `*.openmausbot.com`) e 2026-12-09-11 (arquitetura multi-tenant). O usuário aceitou todas as recomendações, menos a Q10, que mandou para outra mudança.

## Fatos levantados

- **Autoria da camada.** `enterprise/` veio do commit `edecb2c` do OpenMausBot na mudança 05, sob a “OpenMausBot Enterprise License” (Copyright Milind Soni). A licença exige chave para uso em produção (cláusula 2), proíbe remover, desativar ou contornar a checagem (cláusula 3) e diz que, sem a pasta, o resto roda sob Apache 2.0 (cláusula 4). Ativar as funcionalidades sem chave só é possível retirando a pasta e mudando o núcleo.
- **Núcleo sem a pasta.** O job `foss` de `.github/workflows/ci.yml` apaga `enterprise/`, roda `pnpm typecheck` e sobe o servidor, que responde edição `oss`. `scripts/bundle-server.mjs` e `scripts/build-npm-package.mjs` só copiam a camada quando ela existe.
- **Gates no núcleo.** `entitled()` em `server/enterprise.ts` é chamado para `admin` (`/api/fleet` em `server/routes/status.ts`, acesso total ao workspace compartilhado, Slack hospedado, membership pelo portal em `server/index.ts`), `billing` (preços de venda em `server/index.ts`), `budgets` (`server/spend.ts`) e `whitelabel` (`server/brand.ts`). No front, `UsageBudget.tsx` e `WorkspacesSection.tsx` leem `config.edition.features`.
- **O que só existe na pasta.** `enterprise/server/workspace-access.ts` faz o login do workspace hospedado pelo portal (`/api/auth/hosted/start`, `/callback`, `/app`). Com `OMB_ADMIN_URL`, `OMB_ADMIN_WORKSPACE` ou `OMB_ADMIN_MEMBERSHIP` definidos e sem a camada, o login responde 503 (`server/index.ts`).
- **Licença fora da pasta.** Servidor: `server/license-source.ts`, `license-proof.ts`, `license-seats.ts`, `routes/license.ts` e a releitura em `server/index.ts`. Front: `LicenceCard`, `LicenseExpiryBanner`, `src/lib/licence-state.ts`, `src/licence-preview.tsx` e o campo `edition` do status de configuração. `connector/src/licence.ts` grava `license.key` nos servidores vendidos pelo MausBot, com partes em `customer-run.ts`, `protocol.ts`, `audit.ts`, `adopted-home.ts` e `main.ts`. `deploy/`, `compose.yaml` e os workflows citam a chave.
- **O que quebra ao apagar a pasta.** `server/hosted-access.test.ts` e `server/hosted-models-api.test.ts` importam `workspace-access.ts`; `docker.yml` e `npm-package.yml` conferem `enterprise/LICENSE`; o CODEOWNERS e o workflow de CLA `contributors.yml` existem só para a pasta.
- **Menções ao upstream.** Fora de `third_party/` e `docs/history/`: “OpenMausBot” em 2.018 arquivos (8.736 ocorrências), “MausBot” em 2.713 (16.048), `OMB_`/`omb` em cerca de 13.800 ocorrências, `*.openmausbot.com` em 382 e o criador em 203 arquivos (791), entre links `github.com/milind-soni/OpenMausBot/issues` nos catálogos, a frase “Milind e Omkar” nos textos de relatório, `CODEOWNERS`, `FUNDING.yml` e nomes em testes.

## Decisões

| Q | Decisão |
| --- | --- |
| Q1 | A 07 retira o login do workspace hospedado e o que depende dele (acesso total ao workspace compartilhado e Slack hospedado). Com o modo hospedado configurado, o servidor recusa a inicialização com uma mensagem clara. O resto do modo hospedado sai numa mudança própria. |
| Q2 | Sai toda a maquinaria de licença do núcleo e da interface: `license.key`, `license.last-good`, `OMB_LICENSE_KEY`, releitura, `/api/license`, limite de assentos, prova de licença, `LicenceCard`, banner de expiração e o bloco de licença em Configurações. |
| Q3 | Saem `/api/edition` e o campo `edition`. O DmzBot tem uma edição só. |
| Q4 | Saem `entitled()` e os gates. `admin`, `billing`, `budgets` e `whitelabel` ficam controlados só pela própria configuração; `/api/fleet` passa a exigir só o scope admin e um agente de frota. |
| Q5 | Sai a parte de licença do `connector/`. Se o connector continua existindo é outra mudança. |
| Q6 | Saem o job `foss`, `contributors.yml`, a linha `/enterprise/` do CODEOWNERS, as checagens em `docker.yml` e `npm-package.yml`, os ramos da camada em `bundle-server.mjs` e `build-npm-package.mjs` e as menções em `vite.config.ts` e nos pesos dos shards. |
| Q7 | `license.key` e `license.last-good` já gravados são ignorados e ficam intactos; apagá-los é mudança separada. |
| Q8 | O pedido de tirar todas as menções entra na 2026-12-10-04, com escopo ampliado a “MausBot”, “OMB” e o criador. Ordem: 07, 01, 04. |
| Q9 | A exceção é `third_party/openmausbot/LICENSE`, `third_party/openmausbot/NOTICE` e a linha do `LICENSE` raiz que aponta para eles. O histórico do Git fica intacto. |
| Q10 | **Escolha do usuário:** os domínios `*.openmausbot.com` ficam para outra mudança (2026-12-09-10). |
| Q11 | Na 04, “MausBot” como nome do próprio app vira “DmzBot”. |
| Q12 | Na 04, as instruções de relatório e suporte que citam o criador ou o repositório do upstream saem, ficando só o detalhe do erro. Nomes de pessoas nos testes viram nomes neutros. `FUNDING.yml` sai. |
| Q13 | A 01 roda antes da 04. |
| Q14 | Os nomes dos serviços externos ligados aos domínios (“MausBot Cloud”, “MausBot Admin” e afins) ficam até a 2026-12-09-10. |

## Fora do escopo

- Os domínios `*.openmausbot.com` e os nomes dos serviços externos ligados a eles (2026-12-09-10).
- O resto do modo de workspace hospedado (variáveis `OMB_ADMIN_*` fora do login, `hosted-models`, drivers e MCPs que o consultam).
- Apagar `license.key` e `license.last-good` das instalações.
- A existência do `connector/` como um todo.
- Uma implementação própria do login hospedado.
- Renomear `server/enterprise.ts` e as demais menções ao OpenMausBot, que são da 04.

## Confirmação

2026-12-10: “Prossiga”, depois do resumo do entendimento e da Q14.

## Finalização (2026-12-11)

Terceira etapa do grilling, sobre como finalizar a 07 depois da implementação. O usuário respondeu “Todas as recomendações” às três rodadas: aceitou a recomendação de cada pergunta (Q1 a Q9). Decisões de ordem registradas em [`decisions.md`](../../docs/changes/decisions.md).

### Fatos levantados

- A 07 está contida em `298722986a` (gate da 10) e a `main` local tem 15 commits da 2026-12-09-10 que só existem nela; o PR #1 já os contém.
- Um push direto da `main` dispararia os workflows de push com o `ci.yml` antigo.
- A revisão achou quatro guias de `docs/` que ainda descrevem o modo hospedado e `OMB_SHARED_WORKSPACE_FULL_ACCESS`, que o servidor recusa ou que ninguém mais lê.
- Restam código morto do modo hospedado, a chamada a `/api/bots/:id/slack-management`, comentários de entitlement e lacunas no teste de recusa do boot.

### Decisões

| Q | Decisão |
| --- | --- |
| Q1 | Finalizar na branch `dev/2026-12-10-07-retirar-enterprise` com PR; o CI com `full-ci` pode ser o gate se faltar. |
| Q2 | Os 15 commits da 10 só na main local: não publicar a main; mergear o PR #1 primeiro. |
| Q3 | Gate inteiro: gate da 10 completado por A (5 falhas anteriores na main e em `daf030fa`), B (`pnpm test:packaged-server`), C (fixture isolada), D (tela) e E (revisão do diff); `CI` com `full-ci` no PR, a pedido; falha da 07 para e é relatada. |
| Q4 | Restos de código: nova mudança 2026-12-11-04 (remoção), aberta. |
| Q5 | `apps/docs/` fica para a 2026-12-10-04, citado nas pendências. |
| Q6 | Documentos da entrega: um escritor, ledger com `d905b5299e` e a verificação, `report.md` no modelo, charter apontando o relatório, caixas do plano, 07 `entregue` e 04 `aberta` no registro, commits locais; push e PR a pedido. |
| Q7 | Os quatro guias de `docs/`: corrigidos na finalização. |
| Q8 | CODEOWNERS: só registrado como desvio. |
| Q9 | Nits (comentários de entitlement, caso faltante no teste de recusa, recusa depois da reserva da pasta de dados): para a 2026-12-11-04. |
| Q10 | Regressão dos evals: `evals/runners/coordination-world.ts:22` passa `{ scripted: true }` na posição de `extraProviders` desde que `7691ad7c6d` tirou um parâmetro de `launchVerificationServer`; os 4 testes de `evals/` (evals, golden, run-skill-bench, run-learned-skill-bench) falham na main e passam em `daf030fa`. Corrigir na finalização da 07, com TDD, commit `fix(distribuicao)`, linha no ledger, desvio e correção da classificação do gate da 10 no relatório da 07 (sem editar o relatório da 10). |
| Q11 | Falha de `social-posts-template` (NOTICE da raiz, movido pela 2026-12-10-06): correção separada 2026-12-11-05, aberta. |
| Q12 | Por que escapou: citar nas pendências do relatório que `evals/` parece fora do `pnpm typecheck`, depois de confirmado; sem mudança agora. |
| Q13 | Os demais guias de `docs/` que descreviam o modo hospedado como disponível também são corrigidos na finalização (`self-hosting.md`, título de `people.md`, `verification/README.md`, `guarded-messages.md`, `onboarding.md`), preservando resultados históricos de verificação. Resposta: “Todas as recomendações”. |

### Fora do escopo

- O código morto do modo hospedado e os demais restos (2026-12-11-04).
- As menções em `apps/docs/` (2026-12-10-04).
- As linhas de `server/enterprise.ts` no CODEOWNERS (só registradas).

### Confirmação

2026-12-11: “Todas as recomendações”.
