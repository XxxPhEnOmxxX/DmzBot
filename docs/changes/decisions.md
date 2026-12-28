# Decisões de ordem e delegações

Registro datado das decisões do usuário que não cabem numa linha do [índice](README.md): ordem da fila, delegações temporárias de autonomia, marcações em lote e dispensas. Entradas mais recentes no fim; nada é editado depois de registrado, só encerrado por entrada nova. Este arquivo vai até 2026-12-21: decisões posteriores ficam no arquivo da mudança (`registro/<id>.md`) ou em `decisions/<AAAA-MM-DD>-<slug>.md`, no mesmo formato ([ADR 0019](../architecture/decisions/0019-main-verificada-e-juncao-por-sobreposicao.md)).

## Formato

```markdown
## AAAA-MM-DD — título curto

- **Citação:** “palavras literais do usuário”.
- **Escopo:** mudanças, trilhas ou ações cobertas.
- **Validade:** até quando vale (fim do escopo, data ou revogação).
- **Efeito:** o que muda no fluxo enquanto vale.
```

Uma delegação expira quando o escopo termina. Marcar mudanças como `verificada` em lote exige entrada com citação; dispensa de teste não equivale a teste aprovado.

## Entradas

## 2026-12-09 — Ordem das mudanças de licença e charters

- **Citação:** “Antes a mudança 01”.
- **Escopo:** 2026-12-09-01 antes de 2026-12-09-03.
- **Validade:** até a entrega de 2026-12-09-01.
- **Efeito:** a 01 foi executada antes do registro e da execução dos charters.

## 2026-12-09 — Subagentes para análise

- **Citação:** “Utilize sub agentes sonnet 5.5 medium para analise”.
- **Escopo:** análises e revisões de qualquer mudança: levantamento de código, revisão de diff, mapeamento de áreas.
- **Validade:** até revogação.
- **Efeito:** o agente pode usar subagentes Sonnet 5.5 com esforço médio, só para leitura e análise, sem aprovação a cada uso. Subagentes não alteram arquivos nem fazem commits.

## 2026-12-09 — Rodada 1 do grilling da mudança 04

- **Citação:** “Q5 vai ser uma solução que ainda precisamos analisar para que ela seja multi tenant Desktop, IOS e Android, MacOs será somente uma interface de interação” e, para as demais, “Aceito todas”.
- **Escopo:** 2026-12-09-04 e as mudanças que ela originou.
- **Validade:** até a entrega de 2026-12-09-04.
- **Efeito:** atualização automática desligada por enquanto, sem canal próprio; connector, marca, workflows e site de documentação fora da 04; servidor e deploy em VPS só travados contra o upstream, com o canal próprio definido pela arquitetura multi-tenant; telemetria e conteúdo remoto do upstream desligados por padrão no código.

## 2026-12-09 — Reconciliação com o registro de outra sessão

- **Citação:** “Sim, adote a numeração”.
- **Escopo:** mudanças 2026-12-09-05 a 2026-12-09-10.
- **Validade:** permanente.
- **Efeito:** valem as mudanças 05 a 10 registradas pela sessão “Estrutura do repositório APK e desktop”. A telemetria fica em 05 e 06; o conteúdo remoto em 06, 07 e 08, e não dentro da 04; a marca em 09; nuvem, contas e connector em 10. A arquitetura multi-tenant é a 11. A 04 trata só dos canais de atualização do desktop, do servidor e do deploy em VPS.

## 2026-12-10 — Escopo da Tarefa 6 da mudança 04

- **Citação:** “Travar agora (B)”.
- **Escopo:** Tarefa 6 do [plano da 04](../contexts/distribuicao-e-operacao/plans/2026-12-09-desvincular-atualizacoes.md) e a regra da Tarefa 7.
- **Validade:** até a entrega de 2026-12-09-04.
- **Efeito:** os scripts de deploy só são travados contra o upstream; os fluxos de canal, release e registro do ghcr.io continuam no código, sem caminho que chegue a eles, e a reescrita fica com a 11. O teste de guarda atribui essas ocorrências à 11.

## 2026-12-10 — Fechamento do gate da mudança 04 sem segunda rodada completa

- **Citação:** “Sim, sem rodar tudo”.
- **Escopo:** o `pnpm test` do gate de 2026-12-09-04.
- **Validade:** até a entrega de 2026-12-09-04.
- **Efeito:** a rodada completa na cópia Linux, sobre `2ce8302`, vale como a suíte inteira. Cada falha é classificada como vinda da 04 (corrigida com teste), anterior à 04 (comprovada no commit `ecbd550`) ou instável sob carga (comprovada rodando sozinha). No último commit roda uma rodada curta com os arquivos que falharam, os testes afetados pelas correções (`vitest --changed 2ce8302`) e os testes que varrem o repositório (catracas, `ci-scope`, traduções e docs). As falhas anteriores à 04 viram mudança de correção à parte.

## 2026-12-10 — Origem de atualização do servidor em `shared/`

- **Citação:** “Sim, mover”.
- **Escopo:** a origem de atualização da [spec da 04](../contexts/distribuicao-e-operacao/specs/2026-12-09-desvincular-atualizacoes.md).
- **Validade:** até a entrega de 2026-12-09-04; a 11 decide os canais próprios do desktop e do servidor.
- **Efeito:** o servidor lê `UPDATE_SOURCE` de `shared/update-source.ts`, e o desktop continua lendo `electron/update-source.mjs`, porque o app empacotado não leva `shared/`. Um teste exige que as duas origens sejam iguais. O import do servidor para `electron/` sai, e a catraca de camadas volta a 53.

## 2026-12-10 — Rodada final enxuta do gate da mudança 04

- **Citação:** “Sim, rodada enxuta”.
- **Escopo:** a rodada final do gate de 2026-12-09-04, no lugar do `vitest --changed 2ce8302` da entrada “Fechamento do gate da mudança 04”.
- **Validade:** até a entrega de 2026-12-09-04.
- **Efeito:** o `--changed` escolhia 2.654 arquivos, porque quase todo teste carrega os catálogos de idioma. A rodada final roda os 16 arquivos que falharam, os testes ligados aos arquivos que usam as chaves alteradas (`sidebar.update.manual` e `settings.updates.manual`), `src/locales/` e `i18n:check`, os testes do `ci-scope` e da origem de atualização, as catracas e os testes de docs, além de `broker:test`, `test:electron` e `test:packaged-server`.

## 2026-12-10 — Espelho da página de privacidade na mudança 05

- **Citação:** “Sim, espelhar”.
- **Escopo:** `apps/docs/content/docs/security/analytics.mdx`, no plano da 2026-12-09-05, que deixava `apps/docs` de fora.
- **Validade:** até a entrega de 2026-12-09-05.
- **Efeito:** a página do site de docs recebe o mesmo texto de `docs/analytics.md`, porque `scripts/testing/analytics-docs.test.ts` exige as duas iguais. O resto do site continua fora.

## 2026-12-10 — Anúncios, notas de versão e prompts sem fonte na mudança 07

- **Citação:** “Nada (Recommended)”, escolhida para a pergunta sobre o que o app mostra sem os três arquivos.
- **Escopo:** 2026-12-09-07.
- **Validade:** até a 11 definir uma fonte própria para esses arquivos.
- **Efeito:** sem fonte, o servidor age como com `OMB_DISABLE_ANNOUNCEMENTS=1`: não mostra cards, nem as notas de versão empacotadas do OpenMausBot, nem os prompts de upgrade para o MausBot Cloud.

## 2026-12-10 — Manifesto de modelos sem fonte e agent-browser oficial no Windows na mudança 08

- **Citação:** “Release oficial Vercel (Recommended)”, escolhida para a pergunta sobre de onde o Windows tira o agent-browser, junto com o plano da 08.
- **Escopo:** 2026-12-09-08.
- **Validade:** até a 11 definir uma fonte própria para o manifesto de modelos e para builds vendor do motor de navegador.
- **Efeito:** o servidor deixa de baixar o manifesto de modelos e usa só o empacotado. No Windows, o servidor e o build do instalador usam o `agent-browser-win32-x64` oficial da vercel-labs na mesma versão das outras plataformas, sem a correção de cold-start do build vendor `0.36.0-omb.1`.

## 2026-12-10 — Sem usuários em produção e remoção total do OpenMausBot

- **Citação:** “Como estamos praticamente desenvolvendo um projeto do zero, não temos nenhum usuário utilizando esse projeto de produção ainda.” e “Eu quero tirar totalmente menções a OpenMouseBot desse repositório. Se necessário, não precisa ter testes para validar isso, pois uma vez que foi retirado, a gente está apenas trocando e não tem como voltar, a não ser mexendo no código.”
- **Escopo:** 2026-12-09-09 e 2026-12-10-04.
- **Validade:** até a entrega de 2026-12-10-04.
- **Efeito:** trocas de identidade não têm migração nem compatibilidade com instalações anteriores. A remoção das menções não ganha teste novo (a catraca de identidade sai do plano da 09); os testes existentes são atualizados e o gate continua obrigatório. Ficam os avisos exigidos pela licença (`NOTICE`, `third_party/`, `enterprise/LICENSE`) e, até a 10, os domínios `*.openmausbot.com`.

## 2026-12-10 — Templates sem repositório da comunidade na mudança 03

- **Citação:** “Sem comunidade (Recommended)”, escolhida para a pergunta sobre o que o DmzBot faz com o compartilhamento de templates com a comunidade.
- **Escopo:** 2026-12-10-03.
- **Validade:** até uma mudança definir um repositório de comunidade próprio do DmzBot.
- **Efeito:** sem repositório, o servidor responde que publicar não está disponível e não chama o MausBot Admin. Saem o botão “Enviar pelo GitHub”, a etapa “Publicar na comunidade” e o link padrão para o repositório da comunidade na biblioteca de times. Continuam salvar a pasta, adicionar ao time e publicar no repositório da própria conexão GitHub.

## 2026-12-10 — Sem licença Enterprise e só a licença com menção ao OpenMausBot

- **Citação:** “Eu não vou usar a licensa enterprise então” e “tudo que tiver menção do criador do maus bot e do open mausbot pode remover ou substituir eu quero que o unico ponto do codigo que tenha menção a openmaus bot seja a Licensa”, com “Q10 isso deve ficar para outra mudança” e “restante as recomendações”.
- **Escopo:** 2026-12-10-07 e 2026-12-10-04; ordem 07, 01, 04.
- **Validade:** até a entrega de 2026-12-10-04.
- **Efeito:** a 07 retira `enterprise/`, a licença e os gates, e as funcionalidades ficam ativas por padrão. A 04 passa a cobrir também “MausBot”, “OMB” e o criador. Só `third_party/openmausbot/LICENSE`, `third_party/openmausbot/NOTICE` e a linha do `LICENSE` raiz que aponta para eles continuam citando o OpenMausBot, além dos domínios `*.openmausbot.com` e dos nomes dos serviços ligados a eles até a 2026-12-09-10. Substitui, nesse ponto, a exceção de `enterprise/LICENSE` da decisão “Sem usuários em produção e remoção total do OpenMausBot”.

## 2026-12-10 — Retiradas sem teste novo na mudança 07

- **Citação:** “Aprovo sim, más acredito que não seja tudo que deve ter teste pois as vezes são alterações que serão feitas e não retornarão mais”.
- **Escopo:** 2026-12-10-07.
- **Validade:** até a entrega de 2026-12-10-07.
- **Efeito:** retiradas puras (rotas, módulos, componentes, campos e textos de licença, edição, connector, implantação, CI e build) não ganham teste que afirme a ausência. TDD continua onde um comportamento fica ou muda: funcionalidades disponíveis sem licença (Tarefa 1), seções de Configurações pelas próprias condições (Tarefa 2) e a recusa do boot com modo hospedado (Tarefa 4). Testes existentes são atualizados ou saem com o código que cobrem, e o gate inteiro continua obrigatório.

## 2026-12-10 — Mudança 01 descartada

- **Citação:** “Descartar a mudança 01”, escolhida para a pergunta sobre o que excluir da 2026-12-10-01, e o plano com “Aprovo”.
- **Escopo:** 2026-12-10-01 e a ordem das mudanças.
- **Validade:** até uma mudança nova decidir os idiomas da interface.
- **Efeito:** os 17 idiomas continuam e os 19 catálogos de `src/locales/` seguem mantidos. A 01 sai da ordem das entradas “Sem licença Enterprise e só a licença com menção ao OpenMausBot” e “Retirar as conexões com os serviços do OpenMausBot na mudança 10”.

## 2026-12-10 — Rebranding MegaDMZ na mudança 08, com a 04 absorvida

- **Citação:** “Preciso planejar o rebrainding nesse projeto para se basear nesse system design, se necessário vamos seguir um fluxo grilling” e “nessa mudança durante as alterações já pode planejar remover menções a openmausbot e colocar o nosso nome oficial”, com “Todas as recomendações” nas rodadas do [grilling](../../.superpowers/sdd/2026-12-10-08-rebranding-megadmz/grilling.md), confirmado com “Sim, confirmo”.
- **Escopo:** 2026-12-10-08, 2026-12-10-04 e o registro de 2026-12-10-09 a 2026-12-10-12.
- **Validade:** até a entrega de 2026-12-10-08.
- **Efeito:** a 08 segue o manual da marca MegaDMZ (Edição 1.0) e absorve a 04, que fica `descartada`. O produto se chama DmzBot e a empresa, MegaDMZ. A ordem passa a ser: 07; o bloco A da 08 (visual) em worktree própria, em paralelo com a 10; o bloco B da 08 (nome, o escopo da 04) depois que a 10 entrar em `main`. Os gates não rodam ao mesmo tempo. Continuam citando o OpenMausBot só `third_party/openmausbot/LICENSE`, `third_party/openmausbot/NOTICE`, a linha do `LICENSE` raiz e os registros do processo (`docs/history/`, `docs/changes/`, `.superpowers/sdd/`); isso substitui as exceções da entrada “Sem licença Enterprise e só a licença com menção ao OpenMausBot” para a 04. Mascote Elo, voz da marca, visual do site de docs e visual do app do celular ficam nas 09 a 12, com a trilha registrada como proposta, a confirmar quando cada uma for a próxima.

## 2026-12-10 — Planejamento da 08 antes da entrega da 07

- **Citação:** “Sim, criar agora”.
- **Escopo:** o registro e o planejamento de 2026-12-10-08.
- **Validade:** até a entrega de 2026-12-10-07.
- **Efeito:** o registro (01 e 04 descartadas, 08 a 12 abertas) e o planejamento da 08 são feitos na branch `dev/2026-12-10-08-rebranding-megadmz`, cortada de `d905b52`, sem tocar `main` nem a pasta em que a 07 roda o gate. Depois da entrega da 07, o commit do registro vai para `main`.

## 2026-12-10 — Retirar as conexões com os serviços do OpenMausBot na mudança 10

- **Citação:** “Todas recomendações”, nas duas rodadas do [grilling](../../.superpowers/sdd/2026-12-09-10-retirar-servicos/grilling.md), confirmado com “Confirmo” e o plano com “Aprovo”.
- **Escopo:** 2026-12-09-10, 2026-12-10-01 e 2026-12-10-04.
- **Validade:** até a entrega de 2026-12-10-04.
- **Efeito:** a ordem passa a ser 07, depois 01 em paralelo com 10 (worktree próprio), depois 04. A 10 retira o código que fala com os serviços do OpenMausBot e recusa o modo Cloud no boot; o código morto do Cloud home e do Team Cloud continua, sem mudança planejada.

## 2026-12-10 — Retiradas sem teste novo na mudança 10

- **Citação:** “Todas recomendações”, aceitando a Q13 do grilling: a mesma regra de “Retiradas sem teste novo na mudança 07”.
- **Escopo:** 2026-12-09-10.
- **Validade:** até a entrega de 2026-12-09-10.
- **Efeito:** retiradas puras (clientes, rotas, telas, workflows e pastas dos serviços) não ganham teste de ausência. TDD onde o comportamento muda: o boot recusa o modo Cloud, apps conectados sem chave pedem a chave, login por e-mail sem SMTP fica indisponível e o descritor de pareamento com relays é recusado. O gate inteiro continua obrigatório.

## 2026-12-11 — Aprovar a 02 e entregar só depois do CI e do merge

- **Citação:** “Todas as recomendações”, em todas as rodadas da finalização da 02, e “Vamos ajustar a finalização da mudança desse harness para que toda Mudança seja finalizada após o CI e o Merge do PR”; nas Q13 e Q14, “O auto fix do PR deve ser algo automático desse harness” e “Todas as recomendações”.
- **Escopo:** 2026-12-11-02 e todas as mudanças seguintes; a Q11 também 2026-12-11-03 e 2026-12-10-07.
- **Validade:** permanente (é regra, vive no `AGENTS.md` e no guia de pull requests), exceto a Q11, até a entrega da 03 e da 07.
- **Efeito:** a regra e a ADR 0002 estão aprovadas (`accepted`). `entregue` exige o check `CI` verde na última execução do PR e o merge na `main` a pedido do usuário; até lá a mudança fica `em andamento`, mesmo com o PR pronto, sem estado novo; `verificada` vem depois do teste do usuário. O pedido de merge autoriza um único commit na `main`, só em `docs/changes/README.md`, com o link do PR e o hash do merge, e o push dele. Ledger e relatório seguem commitados na branch antes de marcar pronto, e o relatório não declara o estado. A 03 e a 07, já marcadas `entregue` nas branches delas, voltam a `em andamento` no push do `git merge main` que receberem depois do merge do PR #1. Sequência: commit de finalização, testes de docs, pronto, classificação, merge a pedido, commit de registro. Todo PR de mudança tem o acompanhamento automático (Auto-fix) ligado logo depois de aberto; falha anterior à mudança só é classificada no PR, e a correção fica na mudança dona dela.

## 2026-12-11 — Merge do PR #1 com o CI vermelho só por falhas anteriores

- **Citação:** “Todas as recomendações” (Q5 da finalização da 02).
- **Escopo:** 2026-12-11-02.
- **Validade:** até o merge do PR #1.
- **Efeito:** marcado o PR #1 pronto uma vez, se todas as falhas do `CI` forem comprovadamente anteriores à 02, com a causa e a mudança que corrige, o usuário pode pedir o merge com o `CI` vermelho só desta vez; falha da 02, ou sem prova, para tudo. Falhas já conhecidas: instalador do servidor → 2026-12-11-03; evals → 2026-12-10-07 (PR #3); NOTICE → 2026-12-10-05; Podman → 2026-12-11-06, workflow desligado. Execução 48901395464: renderer smoke (`team-share-ui.e2e.test.ts:58`, “Upload on GitHub”) → 2026-12-11-07; vitest `social-posts-template` (ENOENT do NOTICE) → 2026-12-11-05; behavior evals (TS2353 em `coordination-world.ts:22`) → 2026-12-10-07; Server installer → 2026-12-11-03. `typecheck + build` e `package + smoke` (heap) foram classificados como da 02 e corrigidos em `5046d9c4a6`.

## 2026-12-11 — Correção do e2e do instalador na mudança 03

- **Citação:** “Todas as recomendações”, nas rodadas Q1 a Q7, Q8 a Q10 e Q11 do grilling da 03, e “Pode fazer o push e abrir o PR em rascunho”.
- **Escopo:** 2026-12-11-03.
- **Validade:** até a entrega de 2026-12-11-03.
- **Efeito:** a branch sai da `main`; o `CHECK` de `deploy/e2e/run.sh` nomeia a fonte dos arquivos numa variável única com `SETTINGS`, sem `OMB_INSTALL_SKIP_DNS`; o vermelho é a execução 48889228959 e o verde, o PR em rascunho; sem teste unitário novo e sem e2e na máquina; o SC2317 do shellcheck do ubuntu-24.04 entra na 03 como diretiva acima de `check_version`, sem remover o código morto; `scripts/server-installer.test.ts` roda no WSL numa árvore descartável em LF, com o `node_modules` da cópia Linux por link. Pela regra da 2026-12-11-02 (entregue só depois do CI e do merge), a 03 voltou a `em andamento` no merge da main; o commit de registro pós-merge a marca `entregue`.

## 2026-12-11 — Finalizar a 07 pelo fluxo de branch e PR

- **Citação:** “Todas as recomendações”, nas três rodadas do [grilling](../../.superpowers/sdd/2026-12-10-07-retirar-enterprise/grilling.md) da finalização (Q1 a Q9).
- **Escopo:** 2026-12-10-07 e 2026-12-11-05.
- **Validade:** até a entrega de 2026-12-10-07.
- **Efeito:** a 07 é finalizada na branch `dev/2026-12-10-07-retirar-enterprise` com PR; o gate inteiro é o gate da 10 (sobre `298722986a`, que contém a 07) completado pela conferência das 5 falhas anteriores contra `daf030fa`, `pnpm test:packaged-server`, a fixture isolada, a conferência na tela e a revisão do diff, com o agregador `CI` no PR com `full-ci` a pedido; os quatro guias de `docs/` entram na finalização; a falta das linhas de `server/enterprise.ts` no CODEOWNERS fica só registrada como desvio; o código morto do modo hospedado, a chamada a `slack-management`, os comentários de entitlement, o caso de `OMB_ADMIN_WORKSPACE` sozinho no teste de recusa e a recusa depois da reserva da pasta de dados ficam como estão, sem mudança planejada; as menções em `apps/docs/` seguem com a 2026-12-10-04; a regressão dos evals (`coordination-world.ts`) é corrigida na finalização, com TDD; a falha de `social-posts-template` vira a correção 2026-12-11-05; os demais guias de `docs/` que descreviam o modo hospedado como disponível também foram corrigidos, preservando resultados históricos. Pela regra da 2026-12-11-02 (entregue só depois do CI e do merge), a 07 voltou a `em andamento` no merge da main; o commit de registro pós-merge a marca `entregue`.

## 2026-12-11 — A main local não é publicada; o PR #1 é mergeado primeiro

- **Citação:** “Todas as recomendações” (Q2 da finalização da 07).
- **Escopo:** 2026-12-09-10, 2026-12-11-02, 2026-12-11-03 e 2026-12-10-07.
- **Validade:** até o merge do PR #1.
- **Efeito:** os 15 commits da 2026-12-09-10 que só existem na main local chegam ao GitHub com o merge do PR #1 (que já os contém), porque o push direto da main dispararia os workflows de push com o `ci.yml` antigo (CI completo com macOS e Windows, `docker`, `docs`, `npm-package` e `release`); até lá os PRs #2 e da 07 mostram a 10 junto, e encolhem com `git merge main` depois.

## 2026-12-11 — Merge automático, Auto-fix obrigatório e grilling só no planejamento

- **Citação:** “eu quero que quando uma mudança estiver pronta o Merge seja automático após o CI do git Hub actions e sem ficar durante o desenvolvimento também toda hora fazendo grilling o grilling é somente para planejamento”; “O auto fix também do Ci do PR deve ser obrigatório”; plano aprovado com “Aprovi”.
- **Escopo:** 2026-12-11-09 e todas as mudanças seguintes, com os PRs já abertos.
- **Validade:** permanente (é regra, vive no `AGENTS.md`, no guia de pull requests e na ADR 0003). A autorização do merge manual do PR da 09 vale só para ele, com o check `CI` verde.
- **Efeito:** substitui, em “Aprovar a 02 e entregar só depois do CI e do merge”, o merge a pedido, o commit de registro na `main` e a volta da 03 e da 07 a `em andamento`: a linha `entregue` fica na branch e vale com o merge. Marcar um PR pronto passa a autorizar o merge dele.

## 2026-12-11 — Finalizar as mudanças interrompidas e rodar os gates no fim

- **Citação:** “Vamos finalizar todas as mudanças que estão abertas. Finalizar todas as mudanças que estão em andamento, exceto as mudanças abertas que não foram tocadas ainda. E após isso vamos rodar os gates.”
- **Escopo:** 2026-12-11-03, 2026-12-10-07 e 2026-12-10-08.
- **Validade:** até a entrega das três.
- **Efeito:** as três são retomadas pelos planos já aprovados, e os gates completos rodam depois de todas prontas. As mudanças `aberta` sem trabalho iniciado ficam de fora.

## 2026-12-11 — As correções 05, 07, 08 e 10 entram na branch da 07

- **Citação:** “No PR #3 (Recommended)”, para a pergunta sobre onde publicar as três correções, depois de “Pode incluir as três correções e depois rodar os gates”; e “Incluir no PR #3 (Recommended)”, para a quarta, só de teste. As 2026-12-12-01 e 2026-12-12-02 vieram depois, do CI vermelho do PR #3, pela autorização do Auto-fix para corrigir e empurrar.
- **Escopo:** 2026-12-11-05, 2026-12-11-07, 2026-12-11-08, 2026-12-11-10, 2026-12-12-01 e 2026-12-12-02, na branch `dev/2026-12-10-07-retirar-enterprise`.
- **Validade:** até o merge do PR #3.
- **Efeito:** exceção à regra de uma branch e um PR por mudança: cada correção tem o próprio commit no PR #3. O merge automático exige todos os workflows verdes, e em PRs separados cada correção ficaria vermelha pelas falhas das outras e pelos evals, que só a 2026-12-10-07 corrige.

## 2026-12-12 — Merge da 08 com o gate local e sem CI no GitHub

- **Citação:** “Quero que monitore esse gate e após passar se estiver rodando o gate completo nessa maquina pode abrir o pr e fazer o merge direto e sem CI no github Actions”.
- **Escopo:** 2026-12-10-08.
- **Validade:** até o merge do PR #5.
- **Efeito:** exceção ao `CI` como gate e ao merge automático: o gate completo roda na máquina do mantenedor, os commits levam `[skip ci]` e o agente faz o merge manual. O que só o CI cobre está no [relatório](../../.superpowers/sdd/2026-12-10-08-rebranding-megadmz/report.md).

## 2026-12-12 — Limpeza automática de branches e worktrees

- **Citação:** “Quero que a limpeza de branches e worktrees de mudanças entregues seja automática, autorizada por validações obrigatórias e não por mim.” e “Só o plano desta mudança espera a minha aprovação; depois dela, nenhuma limpeza pede confirmação.”; plano aprovado com “Aprovo o plano e pode aumentar a regra do agents MD para 2000 palavras”.
- **Escopo:** 2026-12-12-05, todas as mudanças seguintes e as branches e worktrees que já existiam.
- **Validade:** permanente (é regra, vive no `AGENTS.md`, no guia de pull requests e na ADR 0004). A autorização do merge manual do PR da 05 vale só para ele, se o GitHub recusar o merge automático, com o CI verde.
- **Efeito:** `scripts/clean-branches.mjs` apaga sem pedido o que passa em todas as validações dele; qualquer outra exclusão de branch ou worktree continua a pedido. O limite do `AGENTS.md` passa de 1.300 para 2.000 palavras.

## 2026-12-12 — Merge da 05 sem o CI completo

- **Citação:** “Não quero que rode o CI completo pois foi uma mudança simples” e, para a pergunta sobre o merge manual do PR #7 sem o CI completo, “Sim, pode fazer o merge”.
- **Escopo:** 2026-12-12-05.
- **Validade:** até o merge do PR #7.
- **Efeito:** exceção ao `CI` verde e ao merge automático: a execução completa foi cancelada e o agente faz o merge manual. Valem o gate local (lint, typecheck e 65 testes focados no Windows) e os jobs que terminaram antes do cancelamento, entre eles `preflight` e `typecheck + build`. Os testes do Linux não terminaram.

## 2026-12-12 — Quatro mudanças marcadas como verificadas

- **Citação:** “Sim, já testei todas”, para a pergunta “Você já testou a 03, a 07, a 09 e a 05, e posso marcá-las como `verificada` na `main`?”.
- **Escopo:** 2026-12-11-03, 2026-12-10-07, 2026-12-11-09 e 2026-12-12-05.
- **Validade:** encerrada com a marcação.
- **Efeito:** as quatro passam de `entregue` a `verificada`, num commit direto na `main`, e a limpeza automática remove os worktrees e as branches locais delas.

## 2026-12-12 — Merge da 10 sem repetir o CI completo

- **Citação:** “Não quero rodar denovo poder mergear”, sobre o PR #6.
- **Escopo:** 2026-12-10-10.
- **Validade:** até o merge do PR #6.
- **Efeito:** exceção ao `CI` verde e ao merge automático: a execução que recomeçou com a `main` nova foi cancelada e o agente faz o merge manual. Valem o gate local e a execução anterior (48978556867, commit 4392277874), cancelada pelo push com o conflito resolvido: terminaram verdes `preflight`, `typecheck + build`, os smokes do servidor e da interface, os evals, os dois do navegador e 7 dos 8 shards do vitest. Não terminaram o shard 3 e o pacote Linux, e nenhum job falhou.

## 2026-12-12 — 10 marcada como verificada

- **Citação:** “Sim, verificada”, para a pergunta “Você já testou os textos novos e posso marcar a 2026-12-10-10 como verificada?”.
- **Escopo:** 2026-12-10-10.
- **Validade:** encerrada com a marcação.
- **Efeito:** a mudança passa de `entregue` a `verificada`, num commit direto na `main`.

## 2026-12-12 — Empresa escrita MegaDmz

- **Citação:** “MegaDmz”, para a pergunta “Qual é a grafia oficial da empresa: MegaDMZ ou MegaDmz?”, e “Aprovo”, para o plano da mudança, com o `LICENSE` incluído.
- **Escopo:** 2026-12-12-11 e todo texto novo.
- **Validade:** permanente.
- **Efeito:** substitui a grafia MegaDMZ da decisão “Rebranding MegaDMZ na mudança 08, com a 04 absorvida”, e o titular no `LICENSE` e no `NOTICE` passa a MegaDmz. O sistema continua DmzBot. Não mudam o desenho do logo, que vem do manual da marca, a parceira DMZ Soluções e os registros anteriores do processo.

## 2026-12-12 — PR da 11 sem o CI completo

- **Citação:** “Eu não vou querer gate nesse pr”, sobre o PR #8.
- **Escopo:** 2026-12-12-11.
- **Validade:** até o merge do PR #8.
- **Efeito:** o PR não passa pela execução completa do CI nem pelo merge automático; o merge é manual, a pedido do usuário. Vale a verificação local já feita: lint, typecheck, catálogos e os testes do que foi tocado.

## 2026-12-12 — Primeira onda em três equipes

- **Citação:** “Vamos iniciar a primeira onda e crie um prompt para cada equipe. Cada equipe deve ter um orquestrador com o opus 5.5 onde ele faz os planejamento e gera as tarefas e a execução deve ser feita pelo sonnet 5.5 o orquestrador deve abrir um tread agent de sessão separa para cada plano em execução com autocompact em 300K e não deve utilizar sub agentes”.
- **Escopo:** equipe A, 2026-12-12-07; equipe B, 2026-12-12-13 e 2026-12-10-09; equipe C, 2026-12-12-12 e depois 2026-12-12-04. A 2026-12-12-14 vem antes da 08 e da 09.
- **Validade:** até a entrega das mudanças da onda.
- **Efeito:** cada plano aprovado roda numa sessão executora própria (Sonnet 5.5), aberta pelo orquestrador da equipe (Opus 5.5), sem subagentes; isto substitui o “nesta sessão” do plano da 07. A publicação da `main` com o registro das mudanças 06 a 14 e o merge manual do PR da 12 sem o CI completo também foram aprovados. Os planos da 13, da 09 e da 04 ainda pedem aprovação do usuário.

## 2026-12-12 — PR da 12 sem o CI completo

- **Citação:** “Pode usar um sub agent então”, quando a sessão do orquestrador não tinha a ferramenta de abrir sessões.
- **Escopo:** a execução da 2026-12-12-12.
- **Validade:** até o merge do PR #11.
- **Efeito:** o PR não passa pela execução completa do CI nem pelo merge automático; o merge é manual, aprovado pelo usuário na decisão “Primeira onda em três equipes”. A executora rodou como subagente Sonnet, porque a sessão do orquestrador não tinha a ferramenta de abrir sessões. Vale a verificação local: lint, typecheck, catálogos, os testes do que foi tocado e `pnpm test:packaged-server` no Windows.

## 2026-12-12 — PR da 2026-12-10-11 sem o CI completo

- **Citação:** “Sim, pode mergear”, para a pergunta “Posso fazer o merge manual do PR #12 na `main`, sem o CI completo?”.
- **Escopo:** 2026-12-10-11.
- **Validade:** até o merge do PR #12.
- **Efeito:** o PR não passa pela execução completa do CI nem pelo merge automático; o merge é manual, a pedido do usuário. Vale a verificação local feita pelo Codex: tipos, lint e build do site, lint da raiz, catálogos, contraste e conferência na tela, mais a revisão do diff.

## 2026-12-12 — Executora da 13 em subagente

- **Citação:** “Pode colocar um sub agente sonnet 5.5 com autocompact 300k se possível”.
- **Escopo:** 2026-12-12-13.
- **Validade:** até o merge do PR da 13.
- **Efeito:** a execução roda num subagente Sonnet 5.5 aberto pelo orquestrador (a ferramenta `start_session` não existe na sessão do orquestrador); o subagente não usa subagentes. Isto substitui, só para a 13, o “nenhum subagente” da decisão “Primeira onda em três equipes”.

## 2026-12-12 — PR da 13 sem o CI completo

- **Citação:** “Manual, sem o CI completo (Recomendado)”, resposta à pergunta sobre o caminho do merge da 13.
- **Escopo:** 2026-12-12-13.
- **Validade:** até o merge do PR da 13.
- **Efeito:** o PR não passa pela execução completa do CI nem pelo merge automático; o merge é manual, a pedido do usuário. Vale o gate local: lint, typecheck, catálogos, contraste, os testes do que foi tocado e a conferência na tela. Também aprovadas pelo usuário na mesma resposta (“Vale tudo”): prefixo `dmz_` no Copilot, renomear o CSS morto (apagá-lo fica para outra mudança) e deixar os geradores Swift/Kotlin como estão.

## 2026-12-12 — Mudança 09 cancelada

- **Citação:** “Essa mudança de ELO pode cancelar”, depois de “Eu não quero implementar agora o ELo é uma opção desnecessária agora”.
- **Escopo:** 2026-12-10-09.
- **Validade:** até nova decisão do usuário.
- **Efeito:** a mudança fica `descartada`. O grilling parou na Q1 e não gerou spec, plano nem código. A arte do Elo continua só no PDF do manual da marca, sem o GLB; uma retomada começa de novo pelo grilling.

## 2026-12-12 — PR da 2026-12-10-12 sem o CI completo

- **Citação:** “Sim, os dois”, para a pergunta “posso fazer o merge manual dos PRs #15 e #16 na `main`, sem o CI completo?”.
- **Escopo:** 2026-12-10-12.
- **Validade:** até o merge do PR #15.
- **Efeito:** o PR não passa pela execução completa do CI nem pelo merge automático; o merge é manual, a pedido do usuário. Vale a verificação local feita pelo Codex: lint, typecheck, catálogos, 74 testes do Companion, contraste e conferência na tela nos dois temas, mais a revisão do diff.

## 2026-12-12 — PR da 2026-12-12-15 sem o CI completo

- **Citação:** “Sim, os dois”, para a pergunta “posso fazer o merge manual dos PRs #15 e #16 na `main`, sem o CI completo?”.
- **Escopo:** 2026-12-12-15.
- **Validade:** até o merge do PR #16.
- **Efeito:** o PR não passa pela execução completa do CI nem pelo merge automático; o merge é manual, a pedido do usuário. Vale a verificação local: alertas do Next.js, types, lint e build do site, lint e typecheck da raiz e 19 testes, feitos pelo Codex, mais a conferência na tela e a revisão do diff pela sessão coordenadora.

## 2026-12-12 — Mudança 13 verificada pelo orquestrador

- **Citação:** “Teste você mesmo”, e depois “Prossiga com o caminho recomendada”, para a pergunta sobre marcar a 13 como `verificada`.
- **Escopo:** 2026-12-12-13.
- **Validade:** só esta marcação.
- **Efeito:** a linha da 13 passa a `verificada`. Conferido na tela, na `main` com o PR #10: `mascot-preview.html` (12 cores, 6 estados, sem erro de console); o app real com servidor falso (sidebar, cabeçalho, editor de avatar com as 12 cores, troca de cor gravada no servidor, largura de 390 px). Não conferida na tela: a linha de DM empilhada (`StackedMascots`, grupo `dm: true` que a API não cria), coberta pelo teste unitário. O `ui launch` segue quebrado no Windows (`os error 10060` no agent-browser); a conferência usou um driver CDP próprio, fora do repositório.

## 2026-12-12 — Executora da 04 como subagente e plano da 04

- **Citação:** “Pode”, em resposta à pergunta do orquestrador se podia abrir a executora da 04 como subagente Sonnet, porque a sessão não tinha a ferramenta de abrir sessões.
- **Escopo:** a execução da 2026-12-12-04.
- **Validade:** até o merge do PR #13.
- **Efeito:** a executora rodou como subagente Sonnet 5.5, em vez de uma sessão própria. O usuário também aprovou o plano da 04 com estas respostas: tirar o slide e o selo da ModelGo; tirar do README a linha de patrocínio da ModelGo e o BotMRR; tirar do CONTRIBUTING a seção de forks; e o merge pelo fluxo normal (CI completo verde depois do `gh pr ready`, merge automático). A ModelGo continua como provider de IA. Depois, o usuário aprovou apagar nesta mudança os quatro assets sem uso (`src/assets/whats-new/modelgo-dark.mp4`, `modelgo-dark.webp`, `modelgo-light.mp4` e `modelgo-light.webp`), com a citação literal “Prossiga com a opção recomendada”, em resposta à pergunta se eles saem nesta mudança.

## 2026-12-12 — Mudança 18 descartada

- **Citação:** “Não precisa de ferramenta de conferencia pois temos o chrome que já instalei o plugin não precisa de uma mudança só para a ferramenta de conferencia pode descartar”.
- **Escopo:** 2026-12-12-18.
- **Validade:** até nova decisão do usuário.
- **Efeito:** a mudança fica `descartada`, sem plano nem código. A conferência na tela passa a usar o Chrome do usuário com o MCP `chrome-devtools`. O `control-dmz ui launch` segue quebrado no Windows (`os error 10060` no `open` do agent-browser).

## 2026-12-12 — Três pendências da passagem da 07

- **Citação:** “Podemos implementar o CSP em algo futuro assim que consolidarmos a primeira versão funcional do projeto e definirmos as superficies vulnarávéis” e “Sim, siga todas as recomendações”.
- **Escopo:** as três pendências da passagem da 2026-12-12-07: (1) CSP do modo servidor reduzida a `frame-ancestors 'none'; object-src 'none'; base-uri 'none'`, com a completa numa mudança futura; (2) `GET /api/brand` entra na lista de rotas públicas da spec; (3) `identity.db` (com `-wal` e `-shm`) sai do backup do workspace, como os outros arquivos de credencial. O backup do servidor é da 2026-12-12-09.
- **Validade:** até o merge do PR #9.
- **Efeito:** desvios aprovados da spec e do plano da 07, no mesmo molde do `/api/health`; as Tarefas 11 a 14 conferem as telas sob a CSP mínima.

## 2026-12-12 — Eventos de identidade na página de atividade da 07

- **Citação:** “Sim, siga as duas recomendações”, em resposta à orquestradora sobre o desvio 2 do relatório da 07 (rota de auditoria para a `ActivitySection`).
- **Escopo:** 2026-12-12-07.
- **Validade:** até o merge do PR #9.
- **Efeito:** a 07 ganha `GET /api/identity/audit` (só admin, sem reautenticação, paginada por cursor com teto de 100, só leitura, sem hashes da cadeia, tokens nem IP completo) e a página de atividade mostra os eventos de identidade a admins no modo servidor. A página Auditoria com filtros segue sendo da 08.

## 2026-12-12 — "Server installer" vermelho aceito como falha anterior no PR #9

- **Citação:** “Sim, siga as duas recomendações”, relatada pela orquestradora, em resposta à proposta de rodar `pnpm test:packaged-server` e `pnpm test:electron` no Windows e de aceitar o "Server installer" vermelho como falha anterior.
- **Escopo:** só o PR #9 (2026-12-12-07).
- **Validade:** até o merge do PR #9; a correção fica na mudança 2026-12-12-21.
- **Efeito:** o workflow "Server installer" falha na fase de atualização do `deploy/e2e`, que puxa `ghcr.io/xxxphenomxxx/dmzbot:v0.1.182` e recebe `denied`. A falha é anterior à 07 (vem da 2026-12-10-08) e não toca código da 07; fica classificada e aceita só para este merge. Aberta a 2026-12-12-21 (correção, Distribuição e operação) para corrigi-la.

## 2026-12-12 — O merge é do agente, não de um script

- **Citação:** “O Merge eu não quero que seja automático via Script, mas que você o agente tenha autorização minha pra mergear se o pr tiver cumprindo todos os requisitos da mudança”, e “Não precisa virar mudança pode realizar a alteração e commitar”.
- **Escopo:** todas as mudanças, com os PRs já abertos. Feita sem registro de mudança, a pedido.
- **Validade:** permanente (vive no `AGENTS.md`, no guia de pull requests, em `docs/ci.md` e na ADR 0006).
- **Efeito:** o `auto-merge.yml`, o `scripts/auto-merge.mjs` e o teste deles saem; o agente faz `gh pr merge <n> --merge` quando todos os requisitos da mudança estão cumpridos, e marcar pronto só pede o CI completo. Altera o item 1 da ADR 0003.

## 2026-12-12 — Idiomas da interface: en e pt-br

- **Citação:** “Sim, abrir”, na pergunta Q1 do [grilling](../../.superpowers/sdd/2026-12-12-22/grilling.md) sobre abrir a remoção dos 17 idiomas, e o plano com “Aprovo”.
- **Escopo:** 2026-12-12-22. Substitui a decisão “Mudança 01 descartada”, cuja validade era “até uma mudança nova decidir os idiomas da interface”.
- **Validade:** permanente, até uma mudança nova decidir um idioma a mais.
- **Efeito:** a interface fica só com `en` (catálogo-base e fallback universal) e `pt-br`; `pt-*` continua indo para `pt-br`. Saem os 17 catálogos de `src/locales/`, sem código de compatibilidade para idioma salvo, porque não há instalações. Ficam fora do escopo: as palavras de `server/saved-steps/screen-words.ts` (dependem do idioma do app alvo), os idiomas de reconhecimento de voz e o código por idioma do servidor e do Electron, que cai em inglês e vira mudança à parte. A tradução `pt-br` continua obrigatória em toda chave nova.

## 2026-12-12 — Delegação “Todas as recomendações” na mudança 22

- **Citação:** “Todas as recomendações”.
- **Escopo:** 2026-12-12-22.
- **Validade:** até a entrega de 2026-12-12-22.
- **Efeito:** o agente decide, dentro do plano aprovado, os detalhes de execução da remoção dos idiomas e os registra no ledger. Desvio relevante do plano volta ao usuário.
- **Subagentes:** o usuário autorizou, só para esta mudança, até 3 subagentes Sonnet 5.5 medium em paralelo (“E se necessário como disparar até 3 sonnet 5.5 medium para realizar a remoção mais rapidamente”), com arquivos sem sobreposição e sem commit nem push por eles. A remoção já estava feita quando a autorização chegou, então nenhum subagente foi usado.

## 2026-12-13 — Mudança 2026-12-12-10 descartada

- **Citação:** “Quero descartar completamente a 10”, e o plano com “Aprovo”.
- **Escopo:** 2026-12-12-10 e, na ADR 0005, a topologia da 2026-12-12-09.
- **Validade:** até nova decisão do usuário.
- **Efeito:** a mudança fica `descartada`, sem spec, plano nem código. Uma VM por empresa, com o próprio Caddy, passa a ser a topologia definitiva, e a ADR 0005 deixa de exigir que a instalação seja portável: a 09 pode assumir uma instalação por host. Continuam os limites de memória, CPU e pids, as imagens assinadas e o sandbox obrigatório. Isto substitui a parte da Q50 e da Q53 do [grilling](../../.superpowers/sdd/2026-12-12-07-iam-identidade/grilling.md) que deixava a hospedagem densa e a reavaliação da borda para a 10; o grilling fica como registro da época.

<a id="estacao-ipe-ordem"></a>

## 2026-12-12 — Estação Ipê nos bots e depois na identidade institucional

- **Citações do usuário.** “Q55 Deixa isso registrado como uma mudança futura, gostei da ideia” e “Todas recomendações” na rodada 5 do [grilling](../../.superpowers/sdd/2026-12-12-19-estacao-ipe/grilling.md).
- **Escopo e ordem.** A 2026-12-12-19 entrega a coleção dos bots e o Ipê Motion. A 2026-12-12-23, registrada como 20 e renumerada para [22](#estacao-ipe-22) e [23](#estacao-ipe-23), depende dela e terá planejamento e entrega próprios. Os IDs 16, 17 e 18 já estavam em uso quando o registro foi gravado.
- **Validade.** A ordem vale até a conclusão dessas mudanças ou nova decisão do usuário. A aprovação da rodada 5 cobre o registro local. O plano de implementação aguarda aprovação própria.
- **Aprovação visual.** A arte estática da Luma original foi aprovada. O usuário avaliará o protótipo animado, os demais personagens-base e as variações por família. O PR da 19 ficará em rascunho até a autorização final do usuário para marcá-lo pronto.

## 2026-12-12 — Encerramento do grilling e revisão técnica da 19

- **Confirmação.** “Confirmo” encerrou as cinco rodadas e autorizou a elaboração da spec, da ADR e do plano. “Não temos app ainda” situa a validação de celular na web móvel.
- **Revisão.** “Sim, revisão nesta sessão e modelos do projeto” e, em seguida, “Use subagents com o gpt sol 6.2 medium”. Revisão final nesta sessão com apoio de três subagentes GPT-6.2 Sol, esforço médio, para leitura de contratos, plataformas e interface.
- **Validade.** A autorização de revisão se aplica ao planejamento da 2026-12-12-19. A execução depende do plano aprovado.
- **Especificação.** “Aprovo a especificação. Pode gravar o plano.” Aprovação em 2026-12-12 da [spec da 19](../contexts/interface-e-desktop/specs/2026-12-12-estacao-ipe.md) e autorização para redigir o [plano](../contexts/interface-e-desktop/plans/2026-12-12-estacao-ipe.md).

## 2026-12-12 — Aceite da ADR 0007 e adiamento da execução da 19

> Aprovo a ADR más não execute o plano ainda

O usuário aceitou a [ADR 0007](../architecture/decisions/0007-ipe-motion.md). A mudança 2026-12-12-19 segue aberta. A execução aguarda aprovação do plano e autorização do usuário para começar.

<a id="execucao-ipe"></a>

## 2026-12-12 — Início da execução da Estação Ipê

> Prossiga

> Sim, siga o plano e as verificações do projeto

O usuário aprovou a execução do [plano da 19](../contexts/interface-e-desktop/plans/2026-12-12-estacao-ipe.md) e resolveu a divergência com a skill de TDD. Valem os testes focados por etapa, lint e typecheck locais e a suíte completa no CI. A decisão vale para a 19 até o merge. Permanecem os aceites visuais, a aprovação nominal das exclusões e a autorização final para marcar o PR pronto. A 22 continua aberta.

## 2026-12-12 — Renumeração do Ipê Motion na mudança 19

> Sim, renumere para 0007 e atualize as referências

A [ADR 0007](../architecture/decisions/0007-ipe-motion.md) preserva o conteúdo técnico aceito para o Ipê Motion. A numeração passa a valer em definitivo para evitar a colisão com a [ADR 0006](../architecture/decisions/0006-merge-pelo-agente.md) do PR #21. O PR #20 segue o fluxo de merge pelo agente e permanece em rascunho até a autorização visual final do usuário.

<a id="estacao-ipe-22"></a>

## 2026-12-12 — Renumeração da Estação Ipê institucional para 22

> Sim, renumere para 22

O PR #9 da 07 registrou na `main` `2e8452be99` a CSP completa como 2026-12-12-20 e a correção do `deploy/e2e` como 2026-12-12-21. A mudança da identidade institucional da Estação Ipê, registrada como 20 no grilling da 19 (Q55 e Q57), passa a 2026-12-12-22, sem mudança de escopo ou ordem. As linhas da `main` permanecem como estão.

<a id="estacao-ipe-23"></a>

## 2026-12-13 — Identidade institucional da Estação Ipê na mudança 23

> Sim, renumere a futura identidade institucional para 23

O PR #22 usou 2026-12-12-22 para os idiomas da interface. A futura identidade institucional passa a 2026-12-12-23, com o mesmo escopo e ordem da Q55. O catálogo dos bots permanece na 2026-12-12-19 e no PR #20.

## 2026-12-13 — Mudança 14 sem conversão de dados e com exceção à regra de versões

- **Citação:** “Q3 não existe pois não tem instalação em funcionamento” e “Restante todas recomendações”, na rodada 1 do [grilling](../../.superpowers/sdd/2026-12-12-14-valor-maus/grilling.md), confirmado com “Sim, confirmo”.
- **Escopo:** 2026-12-12-14.
- **Validade:** até o merge do PR da 2026-12-12-14.
- **Efeito:** o valor gravado `runOn: "maus"` vira `"computer"` sem conversão, e o código recusa o antigo. A regra “o que a versão N grava, a versão N-1 lê” não vale para esse valor: a versão anterior não lê webhooks nem gatilhos gravados pela nova. O número do formato de dados não muda. A regra continua valendo para as outras mudanças.

## 2026-12-13 — "Server installer" vermelho aceito no PR da 14

- **Citação:** “Todas as recomendações”, na rodada 2 do [grilling](../../.superpowers/sdd/2026-12-12-14-valor-maus/grilling.md) (Q9).
- **Escopo:** só o PR da 2026-12-12-14.
- **Validade:** até o merge desse PR.
- **Efeito:** o merge pode sair com o "Server installer" vermelho se a única falha for o `denied` ao baixar `ghcr.io/xxxphenomxxx/dmzbot:v0.1.182`, anterior à mudança e dona da 2026-12-12-21. Qualquer outra falha é corrigida antes do merge.

## 2026-12-13 — Autorização dividida em três entregas, com exceção à regra de versões

- **Citação:** “Todas as recomendações”, às perguntas Q66 a Q74 do [grilling](../../.superpowers/sdd/2026-12-12-08-autorizacao/grilling.md), e “Aprovo”, à proposta com a tabela central de permissões, a ADR 0010, o destino dos módulos e as linhas novas do registro.
- **Escopo:** 2026-12-12-08, 2026-12-13-04, 2026-12-13-05 e 2026-12-13-06; altera a ordem do item 5 da ADR 0005.
- **Validade:** a ordem, até a entrega da 2026-12-12-09; a exceção à regra de versões, até o merge do PR da 2026-12-12-08.
- **Efeito:** a 08 fica com perfis, portão e as páginas Pessoas, Perfis e Auditoria; os dados por pessoa vão para a 2026-12-13-04 e os limites dos agentes para a 2026-12-13-05, e a 09 espera as três. O `identity.db` passa à versão 2 de forma aditiva, e a versão anterior do DmzBot não abre o arquivo novo, porque não há instalação em funcionamento. A etapa atual entrega só a spec e o plano: a implementação começa com a 2026-12-12-19 já na `main` e com autorização do usuário.

## 2026-12-13 — Execução da 08 em trilhas paralelas

- **Citação:** “de ponta a ponta” e “Preze pelo paralelismo onde for possível”, ao mandar retomar a 2026-12-12-08 com sessões separadas em Sonnet 5.5 medium.
- **Escopo:** 2026-12-12-08.
- **Validade:** até o merge do PR #29.
- **Efeito:** o “numa sessão só, sem subagentes” do plano é substituído por trilhas em sessões próprias, cada uma no seu worktree: a do servidor (tarefas 10 e 15), a das tarefas 11 e 12, a da 13 e um fechamento, que junta tudo, faz a 14, o gate inteiro e o PR.

## 2026-12-13 — Dispositivos sem pareamento no modo servidor entra na 08

- **Citação:** “Sim, inclua na 08”, à pergunta “Posso incluir no fechamento da 08 a retirada dos controles de parear e compartilhar da página Dispositivos, só no modo servidor?”.
- **Escopo:** só a 2026-12-12-08.
- **Validade:** até o merge do PR #29.
- **Efeito:** no modo servidor, a página Dispositivos deixa de oferecer pareamento, adição de dispositivo e compartilhamento do computador, e não pede as rotas que o portão fecha (`off`). O modo local não muda.

## 2026-12-13 — A 08 sai sem exportação em CSV dos eventos de acesso

- **Pergunta:** “Posso remover da 08 a exportação em CSV dos eventos de acesso e contas, mantendo a que já existia na Atividade do servidor?”.
- **Citação:** “Sim, remova o CSV da 08”.
- **Escopo:** só a 2026-12-12-08.
- **Validade:** até o merge do PR #29.
- **Efeito:** saem a rota `POST /api/identity/audit/export`, o evento `audit.exported`, o botão da página Auditoria e o código e os testes da exportação. `/api/admin-activity` e `/api/admin-activity.csv` não mudam.

## 2026-12-13 — Gate inteiro sempre no GitHub Actions

- **Citação:** “o gate inteiro sempre tem que rodar no GitHub Actions.”.
- **Escopo:** todas as mudanças.
- **Validade:** permanente.
- **Efeito:** o gate inteiro é a execução do PR pronto no Actions; nenhum plano, sessão ou relatório o roda na máquina, nem no WSL. O gate local continua o do [`pull-requests.md`](pull-requests.md).

## 2026-12-13 — A revisão da 08 é desta sessão, não do Codex

- **Pergunta:** o Codex não está disponível para revisar o PR #29; a recomendação foi revisar o diff inteiro nesta sessão antes do merge.
- **Citação:** “O códex não está disponível para revisão.” e, à recomendação, “Prossiga com essa revisão.”.
- **Escopo:** só a 2026-12-12-08.
- **Validade:** até o merge do PR #29.
- **Efeito:** a nota do PR “o Codex revisa antes” é cumprida pela revisão de código desta sessão (nível alto, sobre o diff do PR); os achados e o destino de cada um ficam no ledger, e o merge segue o fluxo de `pull-requests.md`.

## 2026-12-13 — Mudança 2026-12-12-20 descartada

- **Citação:** “2026-12-12-20 descarte essa mudança”.
- **Escopo:** 2026-12-12-20 (CSP completa no modo servidor).
- **Validade:** até nova decisão do usuário.
- **Efeito:** a mudança fica `descartada`, sem spec, plano nem código. O modo servidor continua com a CSP da 07: só `frame-ancestors 'none'`, `object-src 'none'` e `base-uri 'none'`, sem `default-src`. A spec da 07 e o ledger com as violações medidas ficam como registro da época.


<a id="dono-do-bot-na-04"></a>

## 2026-12-13 — Dono do bot e conversa privada fundidos na 04

- **Pergunta:** reativar o dono do bot e a conversa privada do antigo Team como mudança própria ou dentro da 2026-12-13-04, que já tem “dono de bot” e a chave estável da pessoa no escopo (spec da 08).
- **Citação:** “Fundir na 13-04”.
- **Escopo:** 2026-12-13-04.
- **Validade:** até o merge do PR da 2026-12-13-04.
- **Efeito:** nenhuma mudança própria é registrada para essa função. A 04 reativa `server/host/team-owners.ts`, `server/host/team-private.ts`, `server/routes/team-owners.ts` e a audiência de `server/audience.ts` com a pessoa pelo id do `identity.db`; o grilling da 04 decide a checagem por `bots.manage` no lugar do escopo `admin`, o evento de auditoria da troca de dono e o que acontece com o dono de uma pessoa desativada (Q71).

<a id="estacao-ipe-23-descartada"></a>

## 2026-12-13 — Mudança 2026-12-12-23 descartada

- **Pergunta:** o registro não tem estado para “não fazer agora”; entre criar o estado `adiada` e marcar a 23 como `descartada`, o usuário escolheu a segunda.
- **Citação:** “Essa mudança da ideia dos avatar, não deixe ela como aberta, deixe ela em outro status aí, pois eu não quero que ela seja feita agora.” e, à pergunta, “Marcar descartada”.
- **Escopo:** 2026-12-12-23 (Estação Ipê nas boas-vindas, no onboarding, nos estados vazios, no carregamento, nas mensagens informativas e na página Sobre).
- **Validade:** até nova decisão do usuário.
- **Efeito:** a mudança fica `descartada`, sem spec, plano nem código, e deixa de valer a ordem de [Estação Ipê nos bots e depois na identidade institucional](#estacao-ipe-ordem) para ela. Fazer essa identidade no futuro pede uma mudança nova no registro. A coleção dos bots da 2026-12-12-19 não muda.

<a id="grilling-da-04"></a>

## 2026-12-13 — Grilling da 04: escopo, conexões e webhooks na 12, estrutura da empresa na 11 e conexão entre bots

- **Citação:** às rodadas Q78 a Q102 do grilling da 2026-12-13-04, “Q81 não quero que um usuário tenha autonomia de compartilha o acesso do seu bot para outros usuários”, “Q93 não precisa dessa funcionalidade de solicitar acesso a um bot essa liberação e feita com quem tem acesso a bots.manage”, “Q94 não necessariamente precisa de uma função pra isso uma vez que 2 bots de pessoas diferentes se conectaram os 2 podem compartilhar informações conforme solicitado pelo seu usuário”, “Q100 pra essa interação e conexão entre esses bots eu não quero botões para solicitação nem confirmação, pode ser via interação com o agente mesmo”, “Restante todas as recomendações”, “Restante as opções recomendadas” e “Todas as recomendações”; à proposta de escopo, arquivos, decisões, validações e efeitos externos, “Aprovo”.
- **Escopo:** 2026-12-13-04, 2026-12-13-11, 2026-12-13-12 e a nova 2026-12-13-14.
- **Validade:** até o merge do PR da 2026-12-13-04; os novos escopos da 11, da 12 e da 14 valem até o grilling de cada uma.
- **Efeito:** a 04 passa a `em andamento`, com o grilling em `.superpowers/sdd/2026-12-13-04-dados-por-pessoa/`. Saem da 04 as conexões pessoais (`connections.own`) e os webhooks (`webhooks.create`), que entram no catálogo da 12, com credenciais da empresa, da unidade ou da pessoa e gatilhos de entrada; a autoridade e a pausa dos webhooks continuam na 05. A 12 passa a depender também da 11. A 11 passa a “Estrutura da empresa”, com unidades em árvore, Lead por unidade, pontes entre unidades e salas de coordenação entre bots chefes, e abre o grilling com uma ADR do modelo da organização. A conexão entre bots de pessoas diferentes vira a 2026-12-13-14, sem botões: o convite e o aceite acontecem na conversa com o agente. Não há compartilhamento de bot pelo dono, pedido de acesso nem compartilhamento de conversa: só quem tem `bots.manage` libera o acesso a um bot, e `content.share` sai do catálogo de permissões.

## 2026-12-13 — Execução da 04 por subagentes, com revisão a cada commit

- **Citação:** “você será o orquestrador que irá deixar as tarefas prontas para o agente com o Sonnet 5.5 médio executar as tarefas de ponta a ponta. Você vai acompanhar cada commit de cada tarefa e revisar. E me retornar qualquer dúvida que for surgir.”
- **Escopo:** a execução da 2026-12-13-04.
- **Validade:** até o merge do PR da 2026-12-13-04.
- **Efeito:** cada tarefa do plano roda num subagente Sonnet 5.5 com esforço médio, uma de cada vez, no worktree da 04. O orquestrador revisa o commit de cada tarefa, devolve as correções ao mesmo subagente e só então abre a tarefa seguinte. O subagente não usa subagentes, não faz push nem mexe no PR; push, PR, label, Auto-fix e merge seguem com o orquestrador, pelo fluxo de `pull-requests.md`. Dúvidas fora do plano voltam ao usuário.

<a id="trilhas-da-04"></a>

## 2026-12-13 — Execução da 04 em trilhas paralelas, por sessões Sonnet

- **Citação:** “Aprovo o plano e realize uma avaliação da possibilidade de paralelismo nas tarefas sem afetar o fluxo de desenvolvimento e evitando ao máximo conflitos” e, à avaliação com as duas trilhas, “Documente em um .md as orientações e o prompt para um agente orquestrar agentes em sessões separadas com o sonnet 5.5 a executar esse paralelismo essa mudança”.
- **Escopo:** a execução da 2026-12-13-04.
- **Validade:** até o merge do PR da 2026-12-13-04.
- **Efeito:** substitui, no que conflita, a entrada “Execução da 04 por subagentes, com revisão a cada commit”. As tarefas rodam em sessões separadas com Sonnet 5.5 e esforço médio, em duas trilhas, servidor e interface, cada uma no seu worktree, com o inventário como análise só de leitura junto com a Tarefa 2 e os pontos de encontro do plano. O orquestrador continua revisando cada commit antes da tarefa seguinte da trilha. A branch `dev/2026-12-13-04-dados-por-pessoa-interface` é auxiliar e só local; o PR sai da branch da 04. As orientações e os prompts ficam em `.superpowers/sdd/2026-12-13-04-dados-por-pessoa/orquestracao.md`, fora do versionamento.

<a id="inventario-da-04"></a>

## 2026-12-13 — Dúvidas do inventário da 04

- **Citação:** às sete dúvidas do inventário do interruptor, cada uma com a recomendação do orquestrador, “Sim, todas as recomendações, pode abrir a Tarefa 3”.
- **Escopo:** a execução da 2026-12-13-04.
- **Validade:** até o merge do PR da 2026-12-13-04; depois vale o que a spec fixou.
- **Efeito:** a [spec](../contexts/servidor-e-conversas/specs/2026-12-13-dados-por-pessoa.md) ganha as decisões 8 a 14: casas dos motores e navegador por audiência; poderes de chefe do DmzBot próprio só com `bots.manage`; recado do bot a um colega e assistente que responde pela pessoa desligados, para a 14 e a 05; quem responde um cartão e quem para um turno numa sala; “Sobre você” por pessoa na interface; e o campo `here` em `GET /api/team/people`. A terceira trilha do plano não é aberta, porque as tarefas 7 e 9 tocam os mesmos arquivos das outras.

<a id="orquestracao-temporaria-da-04"></a>

## 2026-12-14 — Orquestração temporária da 04 pela sessão executora

- **Citação:** “O orquestrador está sem limite agora assuma temporariamente como orquestrador revise e após revisar qualquer execução que precisar para dar serguimento a mudança utilize subagent sonnet 5.5 medium para executar as tarefas, e verificações de front end fica contigo”.
- **Escopo:** a orquestração da 2026-12-13-04: a revisão da Tarefa 7 e a execução das tarefas restantes.
- **Validade:** até o orquestrador retomar ou o merge do PR da 2026-12-13-04, o que vier antes.
- **Efeito:** a sessão que terminou a Tarefa 7 passa a orquestrar. No lugar das sessões separadas das [trilhas da 04](#trilhas-da-04), cada tarefa roda num subagente Sonnet 5.5 com esforço médio, um por vez em cada worktree, com a revisão do orquestrador a cada commit. As conferências de interface são feitas pelo próprio orquestrador. Como a sessão terminou a Tarefa 7, a revisão dela tem também a leitura de um subagente independente, só de leitura. Dúvidas fora do plano continuam voltando ao usuário.

<a id="ordem-depois-da-04"></a>

## 2026-12-14 — Ordem das mudanças abertas depois da 04

- **Pergunta:** a ordem de execução das mudanças abertas, pela eficiência do fluxo.
- **Citação:** “Aprovo”, à proposta de duas raias com o planejamento da próxima mudança sobreposto à execução da atual.
- **Escopo:** 2026-12-13-04, 05, 06, 10, 11, 12, 13 e 14; 2026-12-12-06 e 09; 2026-12-11-06.
- **Validade:** até a entrega dessas mudanças ou nova decisão do usuário.
- **Efeito:**
  - **Raia do servidor, uma mudança executando por vez** (todas tocam `server/index.ts`, as catracas e `route-permissions.ts`): 04, 05, 2026-12-14-02, 06, 11, 13, 10, 12 e 14. A 2026-12-14-02 entrou na ordem pela [Q103 do grilling da 05](#grilling-da-05).
  - **Planejamento sobreposto:** o grilling, a spec e o plano da próxima mudança correm durante a execução da atual. Isso vale para a 05 durante a 04; para a 06 e a 11, com a ADR do modelo da organização, durante a 05; e para a 13 durante a 06.
  - **Raia da distribuição, em paralelo com a do servidor a partir da entrega da 05:** a 2026-12-12-09, que absorve a 2026-12-11-06, e depois a 2026-12-12-06. A condição da ADR 0005 continua valendo: a 09 espera a 08, a 04 e a 05.
  - **Motivos:**
    - a 05 destrava a 06, a 09, a 10 e a 14;
    - a 11 destrava a 12 e a 14;
    - a 06 logo depois da 05 tira o código do Cloud do caminho das seguintes;
    - a 13 antes da 12 e da 14 faz conectores, webhooks e mensagens entre bots nascerem marcados como conteúdo não confiável.
  - **Inventários só de leitura da 05 e da 13 já durante a 04:** feitos por agentes no checkout principal, sem tocar nos worktrees da 04. Ficam no scratchpad até o grilling de cada mudança.

<a id="grilling-da-05"></a>

## 2026-12-14 — Grilling da 05: autoridade do turno, broker obrigatório e limites por pessoa numa mudança própria

- **Pergunta:** as três rodadas do grilling da 2026-12-13-05 (Q103 a Q105, Q108 e Q110 a Q125).
- **Citação:** "Sim, todas as recomendações".
- **Escopo:** 2026-12-13-05; 2026-12-14-02 (nova).
- **Validade:** até a entrega da 05 ou nova decisão do usuário.
- **Efeito:**
  - os limites por pessoa saem da 05 para a 2026-12-14-02, executada logo depois da 05;
  - o turno age com a interseção entre quem pediu, o dono do bot e a configuração do bot; quando falta a permissão, recusa;
  - no modo servidor, o atalho do CLI e a chave que "age como o dono" ficam desligados;
  - também no modo servidor: só chave de API pelo broker, instâncias sem cobertura do broker recusadas, teste-catraca das credenciais;
  - webhooks e rotinas ganham `createdBy` e pausam com o autor;
  - o modo servidor fica só em Linux com a caixa, pela Q62 da 07;
  - a autoridade mora no registro do turno, cada rota interna declara a permissão e uma catraca cobre as rotas novas;
  - o turno de quem não tem `bots.trust` roda em "perguntar";
  - as recusas vão para a Auditoria;
  - detalhes no [grilling da 05](../../.superpowers/sdd/2026-12-13-05-autoridade-dos-agentes/grilling.md).

<a id="d8-d9-da-04"></a>

## 2026-12-14 — Aviso de gasto e bot de membro na 04 (D8 e D9)

- **Pergunta:** duas dúvidas da revisão da Tarefa 6 da 2026-12-13-04, que a spec não tratava.
- **Citação:** "Sim, todas as recomendações".
- **Escopo:** 2026-12-13-04.
- **Validade:** até a entrega da 04.
- **Efeito:**
  - **D8:** quem tem `usage.manage` recebe sempre o aviso de gasto, com o bot e o valor, sem a conversa (nem id, nem título), mesmo sem acesso ao bot.
  - **D9:** a regra do servidor que recusa `preset`, `toolScope` e seção na criação de bot por quem só tem `bots.create` continua. A tela de bot novo deixa de oferecer modelo, escopo de ferramentas e seção a quem não tem `bots.manage`. A seção volta com a estrutura da empresa, na 11.

<a id="plano-da-05"></a>

## 2026-12-14 — Plano da 05, execução por sessões e duas pendências da 04

- **Pergunta:** a aprovação do plano e da ADR 0012 da 2026-12-13-05, com duas definições que a spec deixava abertas; a execução da 05 por sessões; e duas pendências da revisão da 2026-12-13-04.
- **Citação:** "Sim, todas as recomendações".
- **Escopo:** 2026-12-13-05 e 2026-12-13-04.
- **Validade:** até a entrega de cada uma ou nova decisão do usuário.
- **Efeito:**
  - **05, plano e ADR:** o [plano](../contexts/provedores-e-ferramentas/plans/2026-12-13-autoridade-dos-agentes.md) está aprovado e a [ADR 0012](../architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) aceita; a 05 passa a `em andamento` e começa a executar depois do merge da 04.
  - **05, `POST /api/testing/internal-capability`:** a linha é `public`, com o motivo de que a rota confere a chave de build de teste e responde 404 sem ela.
  - **05, rotas internas:** as linhas `turn` ficam em `server/identity/internal-route-permissions.ts`, com uma linha `/api/internal/*` em `route-permissions.ts` que remete a ele.
  - **05, execução:** uma sessão executora por tarefa no canvas, com revisão do orquestrador a cada commit, em três trilhas: servidor, em série e única dona de `server/index.ts`, `route-permissions.ts` e das catracas; caixa e rede, que entrega módulos ligados pela trilha do servidor; e interface. As sessões não usam subagentes nem fazem push; push, PR e merge ficam com o orquestrador. Vale até o merge do PR da 05.
  - **04, Atividade para `audit.view`:** quem tem só `audit.view` continua sem ver na Atividade a troca de dono de um bot que não enxerga; a regra é anterior à 04 e volta a ser tratada na 05 ou na 11.
  - **04, clique no aviso de gasto:** no modo servidor o aviso nasce sem conversa (D8); clicar nele leva ao bot, e não a uma conversa inexistente. Corrigido com teste na 04, antes da T13.

<a id="folga-durante-a-04"></a>

## 2026-12-14 — Correções 2026-12-14-03 e 04 e grilling da 06 durante o fim da 04

- **Pergunta:** usar o Codex e o Claude Code #3, livres durante a T13 da 04, nas correções 2026-12-14-03 (testes que falham no Windows) e 2026-12-14-04 (instruções `npx dmzbot`), e adiantar o grilling da 2026-12-13-06, que a [ordem aprovada](#ordem-depois-da-04) previa para durante a 05.
- **Citação:** "Sim, todas as recomendações".
- **Escopo:** 2026-12-14-03, 2026-12-14-04 e o grilling da 2026-12-13-06.
- **Validade:** até a entrega das duas correções e o fim do grilling da 06.
- **Efeito:**
  - a 2026-12-14-03 fica com o Codex e a 2026-12-14-04 com o Claude Code #3, cada uma no seu worktree e PR; a investigação é só de leitura e o plano curto de cada uma volta ao usuário antes de qualquer alteração;
  - o grilling da 06 começa já, conduzido pelo orquestrador com o usuário; a execução da 06 continua depois da 05 e da 2026-12-14-02.

<a id="npm-da-14-04"></a>

## 2026-12-14 — Plano curto da 2026-12-14-04 e o canal npm

- **Pergunta:** o plano curto da correção 2026-12-14-04, a partir da investigação só de leitura (o pacote `dmzbot` não existe no npm, o nome está livre e o projeto nunca publicou), e o destino do que ficou fora dela.
- **Citação:** "Sim, todas as recomendações".
- **Escopo:** 2026-12-14-04 e as novas 2026-12-14-05, 06 e 07.
- **Validade:** até a entrega dessas mudanças ou nova decisão do usuário.
- **Efeito:**
  - **2026-12-14-04:** só documentação (`README.md`, `apps/docs`, `docs/`); `npx dmzbot` e `npm install -g dmzbot` dão lugar a `pnpm dmz` no código-fonte e a `docker compose exec dmz dmzbot` na imagem; os caminhos A e C do deploy em VPS (systemd com npm) ficam marcados como indisponíveis, apontando para o instalador e para o código-fonte; os roteiros históricos de verificação ficam; executada pelo Claude Code #3 na branch `dev/2026-12-14-04-instrucoes-npm`.
  - **`npm-package.yml`:** fica como está, desativado e sem edição (2026-12-13-02).
  - **2026-12-14-05 (correção, prioridade):** os mecanismos que instalam do npm passam a recusar o caminho npm enquanto não houver pacote próprio. O nome `dmzbot` não é reservado no npm agora.
  - **2026-12-14-06 (ajuste):** as frases fixas da interface e o texto de uso do CLI com `npx dmzbot`.
  - **2026-12-14-07 (correção):** os downloads de macOS, Ubuntu e Fedora prometidos no `README.md` e em `installation.mdx`.

<a id="grilling-da-06"></a>

## 2026-12-14 — Grilling da 06, rodadas 1 e 2

- **Pergunta:** as rodadas 1 (Q1 a Q10) e 2 (Q11 a Q13) do grilling da 2026-12-13-06, adiantado pela [decisão da folga](#folga-durante-a-04).
- **Citação:** à rodada 1, "Sim, todas as recomendações"; à rodada 2, "Q13 você mesmo escreve a Spec e o plano" e "Restante as recomendações".
- **Escopo:** 2026-12-13-06.
- **Validade:** até a entrega da 06 ou nova decisão do usuário.
- **Efeito:** detalhes no [grilling da 06](../../.superpowers/sdd/2026-12-13-06-retirar-cloud/grilling.md); o resumo da 06 passa a incluir o workspace hospedado pelo portal e o cliente. A spec e o plano da 06 são escritos pelo orquestrador (Q13).

<a id="plano-da-06"></a>

## 2026-12-14 — Spec, plano e ADR 0013 da 06, plano curto da 2026-12-14-03 e a nova 2026-12-14-08

- **Pergunta:** a aprovação da spec, do plano e da ADR 0013 da 2026-12-13-06, escritos pelo orquestrador (Q13 do grilling da 06); o plano curto da correção 2026-12-14-03, da investigação do Codex; e o destino das 18 falhas de `server/host` no Windows.
- **Citação:** "Sim, todas as recomendações".
- **Escopo:** 2026-12-13-06, 2026-12-14-03 e a nova 2026-12-14-08.
- **Validade:** até a entrega de cada uma ou nova decisão do usuário.
- **Efeito:**
  - **06:** a [spec](../contexts/servidor-e-conversas/specs/2026-12-14-retirar-cloud.md) e o [plano](../contexts/servidor-e-conversas/plans/2026-12-14-retirar-cloud.md) estão aprovados e a [ADR 0013](../architecture/decisions/0013-openmausbot-como-referencia.md) aceita, na branch da 06; a 06 passa a `em andamento` e executa depois da entrega da 05 e da 2026-12-14-02, por sessões em duas trilhas, com revisão do orquestrador a cada commit.
  - **2026-12-14-03:** só testes (`server/themes/tool.test.ts`, `server/themes.tool.e2e.test.ts`, `server/drivers/codex-shared-home.test.ts` e, se compartilhada, uma sonda de capacidade de link em `server/testing/`); as asserções continuam inteiras no Linux; no Windows sem privilégio de link, junction nas pastas e os casos de link de arquivo condicionados a uma sonda real; produto, API e dados sem mudança; executada pelo Codex na branch `dev/2026-12-14-03-testes-windows`. O Modo de Desenvolvedor do Windows não é ligado.
  - **2026-12-14-08 (correção, plataforma):** os 18 casos de `server/host` que falham com `EPERM` no Windows, numa mudança própria depois da 03.

<a id="plano-da-14-05"></a>

## 2026-12-14 — Plano curto da 2026-12-14-05

- **Pergunta:** o plano curto da correção 2026-12-14-05, da investigação só de leitura do orquestrador.
- **Citação:** "Sim, todas as recomendações".
- **Escopo:** 2026-12-14-05.
- **Validade:** até a entrega da 05 desta data ou nova decisão do usuário.
- **Efeito:**
  - recusa do caminho npm, com teste que falha antes, em cinco pontos: o script de instalação do desktop por SSH (`electron/server-install-plan.mjs`) para antes de `npm view` e `npm install` com o código de falha `unpublished`, e a tela mostra o motivo e o caminho do instalador ou do código-fonte (frases novas em `en` e `pt-br`), enquanto uma instalação já presente continua sendo iniciada sem baixar; o plano de atualização da frota (`server/fleet.ts`) perde o passo npm e recusa; `server/service-cli.ts` recusa a cópia pelo npm; `server/update-check.ts` não sugere comando para o tipo `npm`; `deploy/update-npm.sh` recusa no início;
  - a opção “Seu próprio servidor” não é escondida nesta correção;
  - fora: documentação (2026-12-14-04), frases com `npx dmzbot` (2026-12-14-06) e `npm-package.yml`;
  - executada pelo primeiro agente livre, na branch `dev/2026-12-14-05-recusar-npm`.

<a id="plano-da-14-07"></a>

## 2026-12-14 — Plano curto da 2026-12-14-07 e registro da 2026-12-14-09

- **Pergunta:** o plano curto da correção 2026-12-14-07, da investigação só de leitura do orquestrador, e o registro de uma correção para a conta e o túnel que a documentação ainda promete (achado da 2026-12-14-04).
- **Citação:** "Sim, todas as recomendações".
- **Escopo:** 2026-12-14-07 e a nova 2026-12-14-09.
- **Validade:** até a entrega de cada uma ou nova decisão do usuário.
- **Efeito:**
  - **2026-12-14-07:** só documentação: as tabelas de download do `README.md` e de `apps/docs` `getting-started/installation.mdx` ficam só com o Windows, com a frase de que macOS e Linux não têm build publicado e rodam a partir do código-fonte; `docs/linux-desktop.md` passa a valer para builds a partir do código-fonte, sem os links de download; a descrição da página de instalação acompanha. `electron/package-install-command.mjs` e as menções ao My Cloud (06) ficam fora. Executada pelo primeiro agente livre, na branch `dev/2026-12-14-07-downloads`.
  - **2026-12-14-09 (correção, Distribuição e operação):** registrada como aberta.

<a id="defeito-1-da-04"></a>

## 2026-12-14 — Defeito 1 da conferência da 2026-12-13-04: sem conversa de equipe no modo servidor

- **Pergunta:** na conferência no app real (Tarefa 13), uma pessoa que recebeu "Pode conversar" leu, na conversa principal do bot, a mensagem de quem o criou. A ADR 0011 §2.1 dava à equipe a conversa que ninguém iniciou; a spec e a §3.4 dizem que não há compartilhamento de conversa.
- **Citação:** "Sim, todas as recomendações", às perguntas Q1 a Q4 do orquestrador.
- **Escopo:** 2026-12-13-04, ADR 0011.
- **Validade:** permanente, até nova ADR.
- **Efeito:**
  - **Q1:** no modo servidor não há conversa de equipe; a conversa principal nasce privada de quem cria o bot. A ADR 0011 é emendada (itens 2.1 e 2.7); o modo local não muda.
  - **Q2:** a conversa de uma rotina ou de um webhook nasce privada de quem é dono do bot quando ela começa, gravada na conversa, e não muda de mãos com a troca de dono.
  - **Q3:** a conversa de equipe gravada antes é lida só pelo dono atual do bot, sem migração de dados; a ressalva da troca de dono fica na ADR.
  - **Q4:** a correção entra na própria 2026-12-13-04, antes do merge, como Tarefa 12b do plano; o orquestrador escreveu a emenda, e o Claude Code #2 executa depois da Tarefa 13.

<a id="plano-da-14-08"></a>

## 2026-12-14 — Plano curto da 2026-12-14-08 e registro da 2026-12-14-10

- **Pergunta:** o plano curto da correção 2026-12-14-08, da investigação só de leitura do Codex, e o registro do achado sobre o catálogo do Netlify.
- **Citação:** "Sim, todas as recomendações".
- **Escopo:** 2026-12-14-08 e a nova 2026-12-14-10.
- **Validade:** até a entrega de cada uma ou nova decisão do usuário.
- **Efeito:**
  - **2026-12-14-08:** só testes, nos seis arquivos de `server/host`. Eles usam `server/testing/symlink-capability.ts` da 2026-12-14-03, que ganha uma sonda de link de pasta com alvo relativo. Os casos de pasta usam junction no Windows; os casos mistos são divididos; só as partes que dependem de link de arquivo ou de pasta relativo são puladas num Windows sem privilégio, com o motivo no nome. O Linux e um Windows com privilégio rodam tudo como hoje. O EPERM injetado não substitui a prova; o caso do link tardio no `orphan-sweep` usa um `lstat` falso estreito e prova que o `unlink` não foi chamado. Começa depois do merge da 2026-12-14-03, na branch `dev/2026-12-14-08-links-host-windows`, pelo primeiro agente livre, repetindo o vermelho antes de mexer.
  - **2026-12-14-10 (correção, Provedores e ferramentas):** registrada como aberta.

<a id="escopo-da-14-08"></a>

## 2026-12-14 — Escopo da 2026-12-14-08 com dois testes do Electron

- **Pergunta:** incluir na 2026-12-14-08 `electron/elevated-install.node-test.mjs` e `electron/lent-staged.node-test.mjs`, que falham com `EPERM` ao criar link simbólico num Windows sem privilégio, também na `main` (achado da 2026-12-14-05 em `pnpm test:electron`). `cloud-sync-engine` e `cloud-sync-scan` falham do mesmo jeito e saem com o desktop do Cloud na 2026-12-13-06.
- **Citação:** "Sim, todas as recomendações".
- **Escopo:** 2026-12-14-08.
- **Validade:** até a entrega da 2026-12-14-08.
- **Efeito:** a 2026-12-14-08 cobre os seis arquivos de `server/host` e esses dois do Electron, com a mesma técnica do [plano curto](#plano-da-14-08); a verificação no Windows acrescenta `node --test` dos dois arquivos. O roteiro manual `deploy/e2e/ssh-install.mjs`, que consulta o pacote `dmzbot` no npm e já não rodava, fica registrado no PR da 2026-12-14-05, sem mudança nova.

<a id="planos-da-14-06-e-14-09"></a>

## 2026-12-14 — Planos curtos da 2026-12-14-06 e da 2026-12-14-09 e registro da 2026-12-14-11

- **Pergunta:** os planos curtos da 2026-12-14-06 e da 2026-12-14-09, da investigação só de leitura do Claude Code #3; e, depois de o usuário perguntar a utilidade do Tailscale na arquitetura da ADR 0005 e dizer "Quero remover o tailscale", o registro dessa remoção e o ajuste dos dois planos.
- **Citação:** "Sim, todas as recomendações".
- **Escopo:** 2026-12-14-06, 2026-12-14-09 e a nova 2026-12-14-11.
- **Validade:** até a entrega de cada uma ou nova decisão do usuário.
- **Efeito:**
  - **2026-12-14-06 (ajuste):** depois do merge da 2026-12-14-05. Saem da interface `npx dmzbot pair` e `pair --client` (`RemoteComputerSection`, `PlaceAddSheet`, `PairPage`) e os comandos `npm install -g dmzbot@…` e `npx dmzbot@… serve` do aviso de servidor desatualizado (`ServerList`, `DeviceDetails`, `devices-preview`); saem do CLI o rodapé do `--help` com npm, a frase do `service install` sob npx (`cli-usage.ts`), a dica de parear do `connect` (`headless/connect.ts`) e o aviso de `unstableInstallWarning` com `npm install -g` (`service-unit.ts`). Entram duas linhas copiáveis para parear (`pnpm dmz pair` e `docker compose exec dmz dmzbot pair`, rótulos em catálogo, um módulo só para as três telas); no aviso de desatualizado, `git pull && pnpm install` para o código-fonte e, nos outros tipos, uma frase de catálogo sem botão de copiar; o CLI cita `pnpm dmz` e a imagem; e um teste que falha se uma frase de interface ou do CLI voltar a mandar usar `npx dmzbot` ou `npm install -g dmzbot`. Ficam a detecção interna de `npx` (`cli-invocation.ts`, `environment.ts`, contrato com o desktop) e o `dmzbot` sem prefixo nos catálogos. O comando do Tailscale (`PairCodePanel`) fica fora, para a 2026-12-14-11.
  - **2026-12-14-09 (correção):** só documentação. Saem `account login` e `logout`, `serve --tunnel`, `serve --relay`, o endereço DmzBot, a conta DmzBot e o serviço de contas de README, `apps/docs` (computers, self-hosting, deploy-vps, networking, analytics, ios-companion) e `docs` (analytics, cli-onboarding, phone-web-app, ios-companion); o "Path A" do `deploy-vps.mdx` vira um bloco com o próprio túnel do cloudflared e `--public-url`; o texto diz que, sem domínio nem proxy, resta a rede local; o Tailscale não é indicado como alternativa. As páginas do Cloud (`server-plan.mdx`, `connected-servers.mdx`) ficam para a 2026-12-13-06.
  - **Ordem:** o Claude Code #3 executa a 2026-12-14-08, a 2026-12-14-09 e a 2026-12-14-06, com `/clear` entre elas.
  - **2026-12-14-11 (remoção, Distribuição e operação):** registrada como aberta, depois da 2026-12-13-06, com grilling na hora dela.

<a id="registro-da-14-12"></a>

## 2026-12-14 — Registro da 2026-12-14-12

- **Pergunta:** começar a Tarefa 14 da 2026-12-13-04, registrar como mudança `aberta` o limite de 50 mil conversas de `server/thread-starters.ts` e marcar a Tarefa 13 no plano.
- **Citação:** "sim, pode começar a Tarefa 14 e registrar as pendências".
- **Escopo:** a Tarefa 14 da 2026-12-13-04, a marca da Tarefa 13 e a nova 2026-12-14-12.
- **Validade:** até a entrega de cada uma ou nova decisão do usuário.
- **Efeito:** a 2026-12-14-12 fica aberta, com trilha proposta de correção. O limite é anterior à 2026-12-13-04, que só o documentou como risco aberto no charter de Servidor e conversas.

<a id="backup-e-tabelas-da-04"></a>

## 2026-12-14 — Backup fora do modo servidor e registro da 2026-12-14-13

- **Pergunta:** a revisão da 2026-12-13-04 provou que quem tem `server.manage` exportava um backup e lia nele as mensagens privadas, o “Sobre você” e a memória de outra pessoa, e achou pelo código que as tabelas de dados de um bot são comuns a quem o usa. Desligar exportar e restaurar backup no modo servidor, dentro da 04, e registrar a separação das tabelas como mudança nova?
- **Citação:** "sim, pode desligar o backup e registrar a mudança nova"; e, em seguida, "Inclusive não quero que backups sejam feitos via interface".
- **Escopo:** 2026-12-13-04 e a nova 2026-12-14-13.
- **Validade:** permanente para o backup no modo servidor; para a 2026-12-14-13, até a entrega ou nova decisão do usuário.
- **Efeito:**
  - **Backup:** `/api/workspace-backup/*` fica `off` no modo servidor, para qualquer pessoa. A página Importar e exportar sai das Configurações ali, porque o resto dela só lê o próprio computador. A permissão `server.manage` passa a se chamar “Configurações do servidor”. Prevalece sobre a spec da 2026-12-12-08, que incluía o backup nessa permissão. O backup do servidor é da infraestrutura, na 2026-12-12-09. O modo local não muda.
  - **2026-12-14-13:** fica aberta, com trilha proposta de correção, a concluir antes da primeira instalação de cliente.

<a id="plano-da-14-10"></a>

## 2026-12-14 — Contrato e plano curto da 2026-12-14-10 e abertura do grilling da 2026-12-13-11

- **Pergunta:** o que corre em paralelo com o fechamento da 2026-12-13-04 sem furar a [ordem](#ordem-depois-da-04). O orquestrador recomendou o contrato das pastas iniciais do catálogo do Netlify, que a 2026-12-14-10 esperava, para o #3 executar o plano curto, e abrir já o grilling da 2026-12-13-11.
- **Citação:** "Sim, todas as recomendações".
- **Escopo:** 2026-12-14-10 (contrato, plano curto e execução) e o grilling da 2026-12-13-11.
- **Validade:** até a entrega da 2026-12-14-10 e o fim do grilling da 2026-12-13-11.
- **Efeito:**
  - **Contrato das pastas iniciais (`findNetlifySites`):** cada pasta inicial é lida pelo caminho real. Fica de fora a pasta inicial que for link simbólico ou junction, ou cujo caminho real seja a casa da pessoa ou esteja acima dela. No Windows a comparação ignora maiúsculas. Dentro da busca nada muda: links continuam sem ser seguidos.
  - **Plano curto da 2026-12-14-10 (correção, Provedores e ferramentas):** só `server/host/netlify-sites.ts` e `server/host/netlify-sites.test.ts`. Testes vermelhos: uma pasta inicial que é link (junction no Windows, pela sonda de `server/testing/symlink-capability.ts`) para uma pasta com registro não lista o site; uma pasta inicial que é link para a casa não é lida; a casa escrita com outra caixa no Windows não é lida (a comparação é função pura com a plataforma como parâmetro, testada também no Linux); a pasta normal e a pasta dentro da casa continuam listadas; uma pasta que sumiu continua ignorada. Sem mudança de contrato, dado ou evento; `app-publisher.ts` e `published-apps.ts` chamam do mesmo jeito. Verificação: testes de `netlify-sites`, `app-publisher` e `published-apps`, `pnpm lint` e `pnpm typecheck`, no Windows e no CI. Branch `dev/2026-12-14-10-pastas-netlify` a partir da `main` local, PR, auto-fix, pronto e merge pela ADR 0006, depois da aprovação do Code Review. Não toca `server/index.ts` e fica fora do diff da 2026-12-13-04.
  - **2026-12-13-11:** grilling aberto pelo orquestrador com o usuário, em paralelo com o fechamento da 2026-12-13-04; a execução segue a ordem aprovada.

<a id="rotinas-da-04"></a>

## 2026-12-14 — Rotinas por pessoa na 04 (achado B1 do Code Review)

- **Pergunta:** o Code Review do PR #43 achou que, no modo servidor, a definição de uma rotina nascida na conversa privada de uma pessoa (nome, prompt e agenda) chega a quem usa o mesmo bot e a quem tem `bots.manage`, e que a execução abre na conversa privada do dono do bot, porque `server/host/team-routines.ts` liga o lar da rotina só com `CLOUD_TEAM`. Corrigir na 04 ou aceitar o risco até a 2026-12-13-10.
- **Citação:** "Aprovo", à recomendação de corrigir na 04, antes do merge.
- **Escopo:** 2026-12-13-04.
- **Validade:** até o merge do PR #43.
- **Efeito:** a 04 passa a ligar o lar e o opener da rotina pelo interruptor de dados por pessoa: a rotina nascida numa conversa privada é só de quem a criou, e a execução abre na conversa privada dessa pessoa. A 2026-12-13-10 fica com a autoridade de quem criou a rotina e as rotinas de sala. A correção passa por nova revisão do delta pelo Code Review.
- **Complemento:** ao corrigir, o executor achou que só o lar e o opener mandariam o relatório da rotina da pessoa à conversa do dono do bot. Citação: "todas as recomendações. Sim,". A rotina com lar roda como quem a criou, abre a execução e manda o relatório só às conversas dessa pessoa; a ADR 0011, item 2.1, é emendada. A rotina sem lar, criada pela tela, continua do dono do bot, com nome, prompt e agenda visíveis a quem usa o bot e a quem tem `bots.manage`, como limite da 2026-12-13-10.

<a id="plano-da-14-14"></a>

## 2026-12-14 — Trilha e plano curto da 2026-12-14-14

- **Pergunta:** a trilha da 2026-12-14-14 (achado N1 do Code Review do PR #44: no Windows, uma pasta inicial UNC escapa do filtro da casa em `findNetlifySites`) e o momento da rodada complementar do grilling da 2026-12-13-11, com as perguntas abertas do inventário.
- **Citação:** "Prossiga com as recomendações propostas."
- **Escopo:** 2026-12-14-14; rodada complementar da 2026-12-13-11.
- **Validade:** até a entrega da 2026-12-14-14 e o fim da rodada complementar.
- **Efeito:**
  - **2026-12-14-14 (correção, Provedores e ferramentas):** no Windows, fica de fora a pasta inicial cujo caminho, dado ou real, seja UNC (`\\servidor\compartilhamento\…`, `\\?\UNC\…`) ou de dispositivo (`\\.\…`). O caminho longo com letra de drive (`\\?\C:\…`) continua decidido pelo caminho real, como na 2026-12-14-10. O Linux não muda. Escopo: `server/host/netlify-sites.ts` e o teste ao lado. Testes vermelhos: a função pura com a plataforma como parâmetro recusa `\\localhost\C$\Users\x`, `\\?\UNC\localhost\C$\x` e `\\.\C:\x` no win32 e não muda nada no posix; no Windows, uma pasta inicial `\\localhost\C$\…` que aponta para uma pasta com registro não lista o site, pulada com o motivo no nome se o compartilhamento administrativo não estiver acessível. Verificação: testes de `netlify-sites`, `app-publisher` e `published-apps`, `pnpm lint`, `pnpm typecheck` e a verificação do Windows do guia. Branch `dev/2026-12-14-14-pasta-unc` a partir da `main` local, PR, pronto e merge pela ADR 0006 depois da aprovação do Code Review. Fica fora: aceitar ou recusar cwd UNC em `server/bot-cwd.ts`.
  - **2026-12-13-11:** a rodada complementar do grilling abre já, em paralelo com o fechamento da 2026-12-13-04.

<a id="spec-da-13-11-e-limpeza"></a>

## 2026-12-14 — Spec e ADR 0014 da 2026-12-13-11, inventários e limpeza de branches e worktrees

- **Pergunta:** aprovar a spec e a ADR 0014 da 2026-12-13-11 (commit `21ae605ea7`); rodar `scripts/clean-branches.mjs` para apagar as dez branches remotas que ele aprovou; e apagar as sobras que o script não cobre, com backup antes. Antes, o usuário aprovou escrever a spec e a ADR já e despachar os inventários só de leitura da 2026-12-13-10 (#4) e da 2026-12-14-11 (#5) ("Aprovo, mas antes coloque realize uma verificação se há branches ou worktrees que não estão mais em uso para serem limpas").
- **Citação:** "Aprovo tudo".
- **Escopo:** 2026-12-13-11; as branches e worktrees listados abaixo.
- **Validade:** a spec e a ADR, até nova decisão; a limpeza, só para os itens listados.
- **Efeito:**
  - **2026-12-13-11:** spec e ADR 0014 aprovadas. A ADR passa a `accepted` na Tarefa 1 do plano, que emenda o texto da ADR 0011 e os charters. O plano em arquivo foi escrito e espera aprovação.
  - **Branches remotas apagadas pelo script:** `dev/2026-12-13-15-horario-locale`, `dev/2026-12-14-01-foco-do-select`, `dev/2026-12-14-03-testes-windows`, `dev/2026-12-14-04-instrucoes-npm`, `dev/2026-12-14-05-recusar-npm`, `dev/2026-12-14-06-frases-npx`, `dev/2026-12-14-07-downloads`, `dev/2026-12-14-08-links-host-windows`, `dev/2026-12-14-09-conta-e-tunel` e `dev/2026-12-14-10-pastas-netlify`. As branches locais e os worktrees delas ficam até a verificação do usuário.
  - **Sobras apagadas, todas já na `main`:** as branches `claude/2026-12-12-08-autorizacao-auditoria-0e0f92`, `claude/2026-12-12-08-autorizacao-servidor-92d9c5`, `claude/2026-12-12-08-autorizacao-telas-60df52`, `claude/lucid-rhodes-52b98c`, `dev/2026-12-12-08-autorizacao-interface`, `dev/2026-12-13-09-corrida-multi-link` e `dev/2026-12-13-15-retirar-migracao-grok`, e os worktrees `2026-12-12-08-autorizacao-auditoria-0e0f92`, `-servidor-92d9c5`, `-telas-60df52`, `2026-12-12-08-autorizacao-interface-8ad86c` e `lucid-rhodes-52b98c`. As 44 alterações e os 6 arquivos novos sem commit do worktree `2026-12-12-08-autorizacao-interface-8ad86c`, um rascunho superado pela `main`, foram salvos antes no scratchpad do orquestrador (`backup-12-08-interface/`: `alteracoes.patch`, `novos/` e `base.txt`). A linha duplicada do índice no `lucid-rhodes-52b98c` já está na `main`.
  - **Ficam:** `dev/2026-12-13-04-dados-por-pessoa-interface`, contida na branch da 04, até o merge dela; e o worktree temporário `tmp-13-04-ci-main`, do #2.

<a id="trilhas-da-14-12-e-14-13"></a>

## 2026-12-14 — Trilhas da 2026-12-14-12 e da 2026-12-14-13, planejamento da 14-13 e ordem

- **Pergunta:** a trilha da 2026-12-14-12 (limite de 50.000 conversas em `server/thread-starters.ts`) e da 2026-12-14-13 (tabelas de dados do bot comuns a todas as conversas no modo servidor). Depois de a investigação só de leitura do orquestrador mostrar que separar as tabelas pela conversa muda o contrato da aba Dados, a 14-13 passou a feature. Seguiram o grilling, a spec e o plano dela e o plano curto da 14-12.
- **Citação:** “sim, correção para as duas”; depois “Feature para a 14-13 e aprovo o plano da 14-12”; no grilling da 14-13, “Sim, aprovo a Q138 e confirmo o entendimento”, “Sim, aprovo a Q139 e a spec” e “Sim, aprovo o plano da 14-13”.
- **Escopo:** 2026-12-14-12 e 2026-12-14-13.
- **Validade:** até a entrega de cada uma ou nova decisão do usuário.
- **Efeito:**
  - **2026-12-14-12 (correção, Servidor e conversas):** plano curto aprovado:
    - tirar `MAX_ENTRIES` e o descarte de `server/thread-starters.ts`;
    - criar `forget(threadId)` em `ThreadStarters`, chamado onde a conversa é excluída no servidor, com o mesmo formato de `thread-starters.json` (sem migração; a N-1 lê);
    - testes vermelhos: depois de 50.001 conversas a primeira ainda tem a pessoa; `forget` remove e grava; excluir uma conversa no servidor remove a entrada;
    - o risco que fica, para o charter: regravar o JSON inteiro a cada conversa nova (desempenho, não privacidade);
    - branch `dev/2026-12-14-12-<slug>` a partir da `main` com a 04.
  - **2026-12-14-13 (feature, Servidor e conversas, toca Interface e desktop):** caminho B. O contrato da aba Dados (`DATA_ROUTES` e `DataBroadcast`) leva a conversa, e o banco e a folha passam a ser por camada (`layerId`), sem migração. Grilling Q126 a Q139, spec e plano aprovados, com a emenda da ADR 0011 como Tarefa 1 do plano.
  - **Ordem (Q137):** a 14-12 logo depois do merge da 2026-12-13-04; depois a 2026-12-13-05; a execução da 14-13 depois da 05 e antes da 2026-12-14-02 e da 2026-12-12-09.

<a id="trilha-da-14-15"></a>

## 2026-12-14 — Trilha da 2026-12-14-15 e limpeza da branch de interface da 04

- **Pergunta:** a trilha da 2026-12-14-15, a rotina com lar cuja conversa de origem some e continua rodando sem que ninguém a veja (achado do executor na correção B1 da 2026-12-13-04), e a remoção do worktree e da branch `dev/2026-12-13-04-dados-por-pessoa-interface`, já contida na `main` depois do merge do PR #43 e sem nada sem commit.
- **Citação:** "Autorizo".
- **Escopo:** 2026-12-14-15; a branch e o worktree citados.
- **Validade:** até a entrega da 2026-12-14-15.
- **Efeito:**
  - **2026-12-14-15 (correção, Servidor e conversas):** quando a conversa de origem de uma rotina com lar deixa de existir, a rotina pausa e passa a ser vista só por quem a criou, pelo `createdBy` que a 2026-12-13-05 traz. Executa depois da 05, como correção avulsa, com plano curto do orquestrador.
  - **Limpeza:** worktree e branch `dev/2026-12-13-04-dados-por-pessoa-interface` removidos.

<a id="paralelo-da-05"></a>

## 2026-12-14 — Início da 2026-12-13-05 em paralelo com a 2026-12-14-12

- **Pergunta:** abrir a 2026-12-13-05 antes do merge da 2026-12-14-12, que pela Q137 vinha antes, depois de uma análise de viabilidade da execução paralela.
- **Citação:** "Realize uma análise da viabilidade da execução paralela e vamos prosseguir."
- **Escopo:** 2026-12-13-05 e 2026-12-14-12.
- **Validade:** até o merge da 2026-12-14-12.
- **Efeito:**
  - **Análise:** a 14-12 muda `server/thread-starters.ts`, uma linha de `server/index.ts` e `server/identity/per-person.e2e.test.ts`. A Tarefa 0 da 05 (base) e a Tarefa 1 (inventário só de leitura) não tocam código de produto. A trilha B da 05 (tarefas 18 e 19) só toca `src/`, e a trilha C (11 a 15) só módulos novos ou isolados; nenhuma das duas toca os arquivos da 14-12 nem os da 2026-12-14-14.
  - **Regra:** a 05 começa já, pela Tarefa 0 sobre a `main` local com a 2026-12-13-04. A Tarefa 2, primeiro código em `server/index.ts`, só começa depois do merge da 14-12, com a `main` trazida de novo para a branch da 05. Assim a ordem da Q137 continua valendo para o código.
  - **Trilhas:** a B abre depois do commit da Tarefa 0, a partir da branch da 05; a C abre depois da Tarefa 1, como no plano.
  - **Memória da máquina:** no máximo dois executores rodando testes ao mesmo tempo, com `--maxWorkers=2`.

<a id="contratos-da-trilha-b-da-05"></a>

## 2026-12-14 — Detalhes de contrato da rede dos agentes na 2026-12-13-05 (trilha B)

- **Pergunta:** a sessão da Tarefa 18 (trilha B) parou antes dos testes por seis lacunas de contrato que a spec da 05 ("Interfaces e UX") não fixa. Decisão do orquestrador, dentro da spec aprovada e sem mudar escopo; a spec recebe estes detalhes no ponto de encontro das trilhas.
- **Citação:** decisão do orquestrador, a pedido do executor; nenhuma decisão do usuário foi necessária, porque nada muda o comportamento aprovado.
- **Escopo:** 2026-12-13-05, trilhas A e B.
- **Validade:** até o merge da 05.
- **Efeito:**
  1. **Recusas:** `serverError.agents.permission` (`{permission}`), `serverError.agents.outsidePolicy` (`{destination}`), `serverError.agents.invalidDestination` (`{destination}`; cobre destino inválido e o fechado pelos bloqueios fixos), `serverError.agents.unbrokeredKey`, `serverError.agents.subscriptionLogin` e `serverError.agents.actsAsOwner`. O servidor manda `errorKey` e `errorParams`; `errorParams.permission` é o id da permissão (`publish.create`), e o cliente mostra o nome dela pelo catálogo, num helper em `src/lib`.
  2. **`GET /api/agent-network/destinations`:** `?cursor=<opaco>&limit=<n>` (padrão 50, máximo 200); resposta `{ destinations, next? }`, com `next` vindo da `list()` da Tarefa 15.
  3. **Destino alcançado:** `person` é a chave `p_` da pessoa ou `null`; `bot` é o id do bot. O cliente resolve os nomes pelas pessoas da equipe e pelos bots que já tem; o que não resolve aparece como "Alguém fora da lista" (pessoa) ou sem nome (bot).
  4. **`PUT /api/agent-network`:** corpo `{ mode: "free" | "allowlist", destinations: string[] }`; resposta 200 com a política salva, no formato do `GET`; 400 com `serverError.agents.invalidDestination` e `errorParams.destination`.
  5. **`networkAllow` do bot:** a leitura do bot passa a trazer `networkAllow?: string[]`; a trilha A acrescenta o campo ao tipo do fio (`shared/`) na Tarefa 17, e a trilha B o declara só no estado do cliente. `PATCH /api/bots/:id` com `networkAllow: null` tira a lista ("vale o servidor"). Uma lista vazia nunca fecha o bot: a interface não a envia, e o servidor (Tarefa 17) trata `[]` como sem lista. O campo aparece só no modo servidor, para `bots.manage` ou `agents.network`, e salva por `PATCH` direto, com os estados salvando, salvo e recusa.
  6. **Página Segurança:** abre com `security.manage` ou `agents.network`. Quem só tem `agents.network` vê só a seção da rede; quem só tem `security.manage` não a vê.

<a id="trilha-da-14-16"></a>

## 2026-12-14 — Trilha da 2026-12-14-16

- **Pergunta:** a trilha da 2026-12-14-16. No modo servidor, a conversa perde a pessoa e `serverThreadAudience` a entrega ao dono do bot em dois casos: `thread-starters.json` ilegível (o servidor começa com o mapa vazio) e gravação de conversa nova que falha antes de um reinício. Falha aberta anterior à 2026-12-14-12, achada no Code Review do PR #46.
- **Citação:** "Confirmo".
- **Escopo:** 2026-12-14-16.
- **Validade:** até a entrega da 2026-12-14-16.
- **Efeito:** correção que falha fechado, em Servidor e conversas:
  - com `thread-starters.json` ilegível, o servidor recusa subir em modo servidor e diz o motivo;
  - uma conversa sem pessoa fica só com quem tem `bots.manage`, em vez de ir ao dono do bot;
  - executa depois da 2026-12-13-05, porque mexe na regra de audiência, com plano curto do orquestrador.

<a id="contratos-da-tarefa-19-da-05"></a>

## 2026-12-14 — Detalhes de contrato da Tarefa 19 da 2026-12-13-05 (trilha B)

- **Pergunta:** a sessão da Tarefa 19 parou antes dos testes por quatro lacunas de contrato que a spec, o plano e [#contratos-da-trilha-b-da-05](#contratos-da-trilha-b-da-05) não fixam. Decisão do orquestrador, conferida contra as seções "Recusa por falta de permissão", "Rotinas e webhooks" e "Interfaces e UX" da spec; nada muda o comportamento aprovado.
- **Citação:** decisão do orquestrador, a pedido do executor.
- **Escopo:** 2026-12-13-05, trilhas A e B.
- **Validade:** até o merge da 05.
- **Efeito:**
  1. **Aviso na conversa (`runtime.notice`):** chave `chat.notice.agentPermission`, en "This action needs the {permission} permission.", params `{ permission: "<id>" }`. O cliente diz o nome da permissão pelo catálogo; id desconhecido aparece como veio. A trilha A acrescenta a chave a `CHAT_NOTICE` e emite o aviso com ela (Tarefa 5).
  2. **Auditoria "Agentes":** `actor` é a chave `p_` de quem pediu ou mudou, ou `system` sem pessoa; o bot vai em `details.bot` (id) e `details.botName` (nome da época); nunca conteúdo, e-mail, chave nem caminho de URL.
     - `agents.denied`: `{ bot, botName, permission, route (padrão), count }`;
     - `agents.network-changed`: `{ scope: "server" | "bot", mode?, added?, removed?, bot?, botName? }`;
     - `agents.network-denied`: `{ bot, botName, host, port, count }`;
     - `agents.work-paused`: `actor` `system` ou quem causou; `{ kind: "routine" | "webhook", name, bot, botName, reason }`;
     - `agents.work-resumed`: `actor` `system`; `{ kind, name, bot, botName }`;
     - `agents.work-taken`: `actor` quem assumiu, `target` o autor anterior quando houver; `{ kind, name, bot, botName }`.
     A trilha B usa uma lista local com os seis ids, unida a `AUDIT_GROUPS` sem duplicar, e o filtro manda `type=agents`; a lista local sai no ponto de encontro, quando a trilha A puser o grupo em `shared/`.
  3. **Item pausado:** `pausedReason?` e `createdBy?` em rotinas e webhooks; item com `pausedReason` é pausado qualquer que seja `enabled`, com o motivo em texto. "Reativar e assumir" é o `PATCH` de hoje (`/api/routines/:id` `{ enabled: true }`; `/api/webhooks/:id` `{ enabled: true, verificationPending: false }`); o servidor (trilha A, Tarefa 10) limpa `pausedReason` e grava `createdBy` = quem reativou, e responde o item salvo; 403 mostra a recusa do servidor. O botão só aparece com a permissão da área e poder editar o bot; sem isso, o motivo e "Quem pode editar este bot pode reativar e assumir". "Retomar tudo" não reativa item pausado por autoridade.
  4. **Instância recusada:** `serverModeRefusal?: "unbrokered-key" | "subscription-login"` no topo da leitura da instância. Em Configurações → IA a linha mostra o motivo no lugar de "Pronto"; "Configurar" do login por assinatura fica desabilitado com o motivo; "Gerenciar" da chave não coberta continua, para remover a chave. No seletor de modelo do bot, os modelos da instância recusada aparecem desabilitados, com o motivo visível.

<a id="gancho-de-teste-da-05"></a>

## 2026-12-14 — Gancho de build de teste da caixa na 2026-12-13-05 (Tarefa 11)

- **Pergunta:** a spec da 05 diz que um build de release recusa o gancho da caixa e do broker falsos e não o lê, e o plano mandou seguir o molde de `DMZ_TEST_INTERNAL_CAPABILITY_KEY`. A sessão da Tarefa 11 achou que esse molde não recusa nada em release: só compara uma chave, e o bundle do servidor não tem marca de build.
- **Citação:** decisão do orquestrador, a pedido do executor, para cumprir o texto da spec.
- **Escopo:** 2026-12-13-05, Tarefa 11 (trilha C).
- **Validade:** até o merge da 05.
- **Efeito:**
  - o gancho exige as duas coisas: build sem a marca de release e uma chave de alta entropia no ambiente (`DMZ_TEST_BOT_BOX_KEY`, pelo menos 32 caracteres de `[A-Za-z0-9_-]`). Na partida não há um segundo valor com que comparar, então não há comparação em tempo constante; a chave só garante que ninguém liga o gancho sem querer. Com o gancho ativo, a partida avisa no log, em destaque, que a caixa e o broker são falsos, de teste;
  - a marca de release é uma constante que o esbuild substitui em `scripts/bundle-server.mjs`; no bundle o ramo do gancho some, e o release não lê a variável. A trilha C passa a ser dona só dessa linha do script;
  - quem roda o servidor pela fonte, sem bundle (`pnpm dmz serve`, documentado em `apps/docs/.../self-hosting/index.mdx`, e `pnpm dev:server`), só é protegido pela chave, que só os lançadores de teste definem. Sobem pelo bundle: o desktop, a imagem Docker (servidor e cloud-home), o Podman e o pacote npm;
  - **Complemento (Tarefa 11):** `detect.ts` não muda na Tarefa 11. Pôr `required` em `boxWanted` já nela recusaria os processos de bot dos e2e do modo servidor antes da ligação (9 falhas em 4 arquivos neste Windows). A condição 3 fica toda em `serverModeBoxRefusal`, e a Tarefa 11 entrega `serverModeBoxEnv(env)`, que devolve o ambiente com `DMZ_BOT_BOX=required` quando o modo servidor não o define. A Tarefa 16 aplica esse ambiente à caixa junto com o gancho, no mesmo commit; com o gancho ativo, a caixa sobe sem `required` (bots fora da caixa, como avisa a linha do log), e os e2e passam a usar o gancho ali;
  - a sessão confere quais artefatos de release (desktop, imagem Docker, pacote Linux, servidor empacotado) sobem pelo bundle e reporta os que não sobem; a prova em release fica com o `test:packaged-server` do CI.

<a id="inventario-da-05"></a>

## 2026-12-14 — Decisões do inventário da 2026-12-13-05 (Q180 a Q205) e re-execução de um job da 2026-12-14-12

- **Pergunta:** as 24 dúvidas e os 12 achados da Tarefa 1 da 05 (credencial por motor, permissão de cada rota interna, MCP por comando e ampliação das tarefas 9, 12, 13 e 14), postos com alternativas e recomendação; e a re-execução do job "Package + smoke" da execução 49378536106 do PR #46, que falhou na partida do openbox, fora da mudança.
- **Citação:** "Autorizo aceito".
- **Escopo:** 2026-12-13-05; 2026-12-14-12 (um job, uma vez).
- **Validade:** a da 05, até o merge dela; a re-execução, só para esse job.
- **Efeito:** todas as recomendações das Q180 a Q205, registradas no [grilling da 05](../../.superpowers/sdd/2026-12-13-05-autoridade-dos-agentes/grilling.md), na seção "Decisões do inventário" da spec e na "Emenda do inventário" do plano (commit `54ec18f187` na branch da 05). A Tarefa 3 e a Tarefa 12 ficam liberadas pelas decisões; a 3 ainda espera a Tarefa 2, que espera o merge da 14-12. O #7 re-executa o job uma vez e, verde, faz o merge do PR #46; se falhar de novo, para e reporta.

<a id="plano-da-14-16"></a>

## 2026-12-14 — Plano curto da 2026-12-14-16 (falha fechada), aprovado em 15/12

- **Pergunta:** o plano curto da correção aprovada em [#trilha-da-14-16](#trilha-da-14-16), a partir do levantamento só de leitura do executor #6 (origin/main `748840fc1b`, 14-12 em `53f81a498c`).
- **Citação:** "Aprovo o plano da 14-16" (15/12; os fatos são conferidos contra a `main` atual antes do código, e mudança de comportamento volta ao usuário).
- **Escopo:** 2026-12-14-16, Servidor e conversas; toca Identidade e acesso (ADR 0011).
- **Validade:** até a entrega da 2026-12-14-16.
- **Efeito proposto:**
  - **Fatos:** `ThreadStarters` (`server/thread-starters.ts:14-26`) cai no mesmo `catch` mudo para arquivo ausente, vazio, ilegível e JSON inválido, e a primeira gravação seguinte regrava o arquivo quase vazio, perdendo o original. `serverThreadAudience` (`server/audience.ts:129-132`) entrega ao dono do bot a conversa sem pessoa. Em operação normal toda conversa de bot recebe a pessoa ao nascer (`conversation-person.ts:50-56`); a conversa sem pessoa só aparece por dano (arquivo ilegível, gravação perdida antes de um reinício, cópia de dados mais velha).
  - **Partida (só no modo servidor):** `ThreadStarters` distingue ausente (mapa vazio, primeira partida) de ilegível, no molde de `markerIn` (`server/data-format.ts:33-45`): qualquer erro de leitura que não seja `ENOENT`, conteúdo vazio, JSON inválido ou JSON que não é objeto. Ilegível encerra a partida antes da primeira gravação, com `DmzBot startup failed: thread-starters.json cannot be read …` e saída 1, no molde de `server/index.ts:763`, sem tocar no arquivo. A mensagem dá as duas saídas: restaurar de uma cópia, ou remover o arquivo aceitando que as conversas sem pessoa fiquem só com quem tem `bots.manage`. Entradas inválidas num objeto válido não recusam: são descartadas e contadas num aviso no log. Fora do modo servidor nada muda.
  - **Audiência:** a conversa sem pessoa passa a uma chave marcadora nova, no molde de `CLOUD_NOBODY_KEY`, que reaproveita a camada isolada e a leitura isolada dos marcadores. `VisibleSet.audienceShows` mostra essa conversa a quem tem `bots.manage` **e** lê o bot (a regra de leitura do bot não muda). No DmzBot próprio de alguém continua valendo que ninguém mais vê. O dono sem `bots.manage` deixa de ver essas conversas; é o custo aceito da falha fechada.
  - **Documentos:** emenda dos itens 2.1 e 2.7 da ADR 0011, do comentário de `audience.ts:116-119` e do charter de Servidor e conversas.
  - **Testes vermelhos:** unidade de `ThreadStarters` (ausente vazio sem erro; vazio, NUL, JSON inválido, não objeto e ilegível recusam sem regravar; entradas inválidas avisam); linha nova em `server/identity/server-mode.e2e.test.ts` (arquivo ilegível → saída 1 e a frase) e o caso de que fora do modo servidor a partida segue; `server/audience.test.ts:66-69` muda para a chave marcadora; e2e em `per-person.e2e.test.ts`: conversa sem pessoa vista por quem tem `bots.manage` e lê o bot, e não pelo dono sem `bots.manage`, em lista, leitura, stream e notificação.
  - **Fora:** retentativa da gravação que falha (o `save` continua só avisando, como decidido na 14-12).
  - **Ordem:** depois do merge da 2026-12-13-05; branch `dev/2026-12-14-16-falha-fechada` a partir da `main` com a 05; antes da 2026-12-14-15, porque as duas mexem na audiência e nas rotinas e não correm juntas.

<a id="plano-da-14-15"></a>

## 2026-12-14 — Plano curto da 2026-12-14-15 (rotina órfã), para aprovação

- **Pergunta:** o plano curto da correção aprovada em [#trilha-da-14-15](#trilha-da-14-15), a partir do mesmo levantamento.
- **Citação:** aguarda aprovação do usuário.
- **Escopo:** 2026-12-14-15, Servidor e conversas; toca Interface e desktop.
- **Validade:** até a entrega da 2026-12-14-15.
- **Efeito proposto:**
  - **Fatos:** com a conversa de origem apagada, `privateTo` devolve a chave de ninguém e `routineHome` (`server/routine-home.ts:29-31`) esconde a rotina de todos, inclusive de quem a criou; o agendador (`server/routines.ts:1002-1004`) não olha o lar e cada execução abre uma conversa que ninguém vê (`server/index.ts:8670-8673`). Hoje isso quase não acontece, porque o arquivo de pessoas por conversa não esquecia nada; a 2026-12-14-12 faz a conversa apagada ser esquecida, e o caso passa a ocorrer a cada exclusão da conversa de origem. Sem instalação no modo servidor, o intervalo até esta correção não afeta ninguém.
  - **Gatilho:** a conversa de origem não existe mais no store (nenhum bot nem sala a tem), e não "a audiência da origem é ninguém", que também pega conversa viva aberta para ninguém.
  - **Pausa:** no `thread.deleted` (`server/index.ts:4487-4500`), só com dados por pessoa, cada rotina com lar de pessoa cuja `sourceThreadId` é a conversa apagada pausa com o motivo novo `origin-gone` e também `enabled: false`, para a versão anterior não rodá-la; uma exclusão em lote grava `routines.json` uma vez. Na carga, a mesma regra pausa as órfãs que já existirem. Rotinas de bot apagado saem antes e não são pausadas.
  - **Quem vê:** `routineHome` passa a receber `createdBy` e se a origem existe; com a origem apagada, o lar é quem criou (`createdBy`, da 2026-12-13-05). A Team Cloud não muda.
  - **Reativar:** só quem criou vê, então só ela reativa; reativar limpa o motivo e mantém o autor. A próxima execução manda o resultado a uma conversa “· Results” nova de quem criou, nunca à do dono do bot. As conversas de execução já abertas para ninguém ficam como estão.
  - **Interface e Auditoria:** `origin-gone` entra no enum do servidor, em `AUTHORITY_PAUSES`, nos motivos da Auditoria (`agents.work-paused`) e no catálogo ("a conversa em que ela nasceu foi apagada").
  - **Testes vermelhos:** `routine-home.test.ts` (origem apagada → quem criou; sem `createdBy` → ninguém); `team-routines.test.ts`; e2e em `per-person.e2e.test.ts`: Ana apaga a conversa de origem, a rotina fica pausada, listada só a ela, 404 a Diego, Carla e ao dono, sem execução no tick; partida com uma órfã; exclusão em lote grava uma vez.
  - **Ordem:** depois do merge da 2026-12-13-05 e da 2026-12-14-16; branch `dev/2026-12-14-15-rotina-orfa`.

<a id="contratos-da-tarefa-2-da-05"></a>

## 2026-12-14 — Detalhes de contrato da Tarefa 2 da 2026-12-13-05 (autoridade do turno)

- **Pergunta:** quatro lacunas que a sessão da Tarefa 2 (trilha A) achou antes de fechar os testes.
- **Citação:** decisão do orquestrador, a pedido do executor, dentro da spec ("Autoridade do turno") e do princípio de negar quando falta informação.
- **Escopo:** 2026-12-13-05, trilha A.
- **Validade:** até o merge da 05.
- **Efeito:**
  1. **Configuração do bot:** `mayTurn` calcula pessoa ∩ dono, sem dependência nova. A configuração do bot são as cercas atuais de cada handler (decisão 4 da spec), e o caso "só a configuração falta" é provado na Tarefa 3, no portão: a cerca recusa mesmo com `mayTurn` aceitando.
  2. **Mensagens de pessoas diferentes no mesmo turno** (fila juntada, sala, conversa compartilhada): se todas são da mesma pessoa, ela é quem pediu; se há mais de uma pessoa, ninguém, e só as rotas `chat` passam. Aberto o turno, quem pediu não muda: mensagem ou resposta de cartão de outra pessoa no meio do turno não troca nem apaga, e a continuação do mesmo pedido mantém a mesma pessoa.
  3. **Objetivo (goal):** quem pediu é a pessoa que mandou a mensagem que iniciou o objetivo; objetivo iniciado por rotina segue o autor da rotina.
  4. **Arquivos fora da lista:** `server/identity/people-directory.ts` ganha `permissionsOf(key)`, com teste, injetada como pede o detalhe 3 do plano. Rotinas e webhooks ainda não têm `createdBy` (Tarefa 10): a regra do autor fica pronta e testada em `turn-actor.ts`, e no `index.ts` o turno de rotina ou webhook fica sem pessoa até a Tarefa 10, dentro da branch.

<a id="planos-da-14-15-e-14-16-e-q221"></a>

## 2026-12-14 — Planos curtos da 2026-12-14-16 e da 2026-12-14-15, Q221 e rodada 1 da 2026-12-14-02

- **Pergunta:** as decisões abertas listadas ao usuário com alternativas e recomendação: P1 a P6 (plano curto da 14-16), P7 a P12 (plano curto da 14-15), Q221 (rotina privada cujo autor é desativado, na Tarefa 10 da 05) e Q206 a Q220 (grilling da 14-02).
- **Citação:** "Q208 C. As decisões pendentes restantes serão todas as recomendações".
- **Escopo:** 2026-12-14-16, 2026-12-14-15, 2026-12-13-05 (Tarefa 10), 2026-12-14-02 e a nova 2026-12-14-17.
- **Validade:** até a entrega de cada uma.
- **Efeito:**
  - **2026-12-14-16:** [plano curto](#plano-da-14-16) aprovado como escrito (P1 a P6, todas A).
  - **2026-12-14-15:** [plano curto](#plano-da-14-15) aprovado como escrito (P7 a P12, todas A).
  - **Q221 (A), para a Tarefa 10 da 05:** uma rotina com lar (nascida numa conversa privada) cujo autor é desativado ou perde a permissão pausa e continua vista só pelo autor; quem tem `bots.manage` recebe só um aviso sem conteúdo ("uma rotina privada de <pessoa> foi pausada") e não a assume; ela volta sozinha quando o autor volta a poder. Rotinas e webhooks sem lar seguem a regra da spec da 05 (aviso e assunção por `bots.manage`). A spec da 05 recebe esta emenda na Tarefa 10.
  - **2026-12-14-02:** [grilling](../../.superpowers/sdd/2026-12-14-02-limites-por-pessoa/grilling.md) com as Q206 a Q220 recomendadas, exceto a **Q208 (C)**: só gasto e tokens nesta mudança. Turnos, upload e conexões simultâneas por pessoa vão para a nova **2026-12-14-17** (feature, aberta), que leva as respostas das Q218 e Q219. Sem o teto de turnos em paralelo por pessoa, o excesso de gasto da Q220 fica limitado só pelas conversas paralelas por bot e pelos tetos de bot e servidor até a 2026-12-14-17.

<a id="contratos-da-tarefa-12-da-05"></a>

## 2026-12-14 — Detalhes de contrato da Tarefa 12 da 2026-12-13-05 (trilha C)

- **Pergunta:** três lacunas de assinatura, a lista de bearers aceitos pela catraca e a divisão da Tarefa 12, levantadas pela sessão da trilha C antes de escrever código.
- **Citação:** decisão do orquestrador, a pedido do executor, dentro das Q180 a Q205 e da emenda do plano.
- **Escopo:** 2026-12-13-05, trilhas C e A (Tarefa 16).
- **Validade:** até o merge da 05.
- **Efeito:**
  1. `declarationOf(instance: { driver; instanceId; config?; environment? })`: o modo que decide a classe está na configuração da instância. Sem `config` e `environment`, vale a pior classe que o driver admite (falha fechada). A Tarefa 16 passa a configuração da instância. `serverModeRefusalOf` recebe o mesmo objeto.
  2. `serverModeRefusalOf(instance, ctx?: { loginFilePresent?(driver): boolean })`, com o leitor do HOME injetado pela Tarefa 16; sem `ctx`, não olha o disco. A garantia dura continua na criação do processo (arquivo de login legível no plano = recusa).
  3. `assertProcessPlanIsBrokered(spawn: { plan; env }, ctx: { home; dataDir; configuredEnv? })`, lançando `CredentialRefusedError`, só no modo servidor, no ponto por onde todo processo com caixa passa (`BotBox.wrap` ou logo depois do `wrap` em `procs.ts`).
  4. **Bearers aceitos (Q204):** as capacidades do turno, `DMZ_COMMS_TOKEN`, `DMZ_CONTROL_TOKEN`, `DMZ_MCP_TOKEN_*` e `DMZ_CONNECTOR_TOKEN`, e o `env` declarado de um MCP por comando. Recusados: `DMZ_PHONE_TOKEN` (celular `off`, Q202) e `DMZ_CODEX_AUTH_SECRET`/`SOCKET` (ponte do Codex recusada).
  5. **Classes:** `none`, `brokered-key`, `unbrokered-key`, `subscription-login` e `server-held-key`. Grok Build, Devin, Qwen, Hermes e ACP personalizado declaram `unbrokered-key`; a ponte do Codex, `subscription-login`.
  6. **Onde:** as máscaras dos 11 motores fora de `ENGINE_FOLDERS` ficam numa lista própria em `server/bot-box/sign-in-masks.ts`, aplicada só no modo servidor; a Q181 fica em `server/drivers/claude.ts`, só no modo servidor; `UNBROKERED_KEY_ENV` ganha os 10 nomes em `broker-env.ts`, nos dois modos (só relatório).
  7. **Divisão:** 12a (declaração por driver e recusa no modo servidor) e 12b (catraca e recusa na criação do processo), cada uma com o próprio commit e a própria revisão.
  8. **Bearers cunhados (12b):** um nome de bearer aceito só passa com valor no formato cunhado (`^[0-9a-f]{48}$`); `ctx` ganha `mintedBearer?(value): boolean` e o `BotBox` ganha `trustTurnBearers(lookup)`, que a Tarefa 16 liga às capacidades internas do turno no `server/index.ts`, com um teste de ponta a ponta provando que um valor no formato, mas não cunhado, é recusado. Sem o `lookup`, vale só o formato.

<a id="spec-e-plano-da-14-02"></a>

## 2026-12-14 — Spec e plano da 2026-12-14-02 aprovados

- **Pergunta:** a [spec](../contexts/provedores-e-ferramentas/specs/2026-12-14-limites-por-pessoa.md) e o [plano](../contexts/provedores-e-ferramentas/plans/2026-12-14-limites-por-pessoa.md) dos limites de gasto e tokens por pessoa (commit `6aac3d015a`), escritos depois da confirmação do grilling, com três decisões do orquestrador: trabalhos laterais somam mas não são recusados pelo portão pessoal; o teto de DuckDB usa metade da RAM, ajustável por variável de ambiente; `GET /api/usage/me` responde 404 fora do modo servidor.
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-14-02.
- **Validade:** até a entrega da 2026-12-14-02.
- **Efeito:** spec e plano aprovados como escritos. A execução começa pela Tarefa 0 depois do merge da 2026-12-13-05 e da 2026-12-14-13, uma tarefa por sessão, com revisão do orquestrador a cada commit. As Tarefas 6 (telas) e 7 (DuckDB) podem correr em paralelo às outras, se houver executor livre e memória.

<a id="trilha-da-14-18-e-roteiro"></a>

## 2026-12-14 — Trilha da 2026-12-14-18, roteiro de verificação e grilling da 2026-12-12-09

- **Pergunta:** registrar a 2026-12-14-18 (mensagens anteriores em inglês, saída da 2026-12-14-02 pela Q214) como correção; pôr um executor livre, só lendo, para montar o roteiro de verificação das mudanças entregues; e abrir o grilling da 2026-12-12-09 antes da entrega da 05.
- **Citação:** "Pode".
- **Escopo:** 2026-12-14-18; as mudanças `entregue`; 2026-12-12-09.
- **Validade:** até a entrega de cada uma.
- **Efeito:**
  - **2026-12-14-18:** correção, Provedores e ferramentas, depois da 2026-12-14-02, com plano curto do orquestrador.
  - **Roteiro:** o #6 monta, sem editar o repositório, o roteiro de verificação de cada mudança `entregue` (o que conferir e como), entregue ao orquestrador para o usuário.
  - **2026-12-12-09:** o grilling começa antes da entrega da 05, a partir do inventário pronto; a execução continua depois da entrega da 05.

<a id="grilling-da-12-09-e-roteiro"></a>

## 2026-12-14 — Rodada 1 da 2026-12-12-09 e o roteiro de verificação

- **Pergunta:** as Q222 a Q238 da 2026-12-12-09, com alternativas e recomendação; e, do roteiro de verificação das 54 mudanças entregues, registrar três correções achadas, pôr um executor no `Branch cleanup` e marcar a 2026-12-10-05 como verificada por superação.
- **Citação:** "Q233 não vamos ter por enquanto. As decisões restante prossiga com todas as recomendações".
- **Escopo:** 2026-12-12-09, a nova 2026-12-14-22, as novas 2026-12-14-19, 2026-12-14-20 e 2026-12-14-21, e a 2026-12-10-05.
- **Validade:** até a entrega de cada uma.
- **Efeito:**
  - **2026-12-12-09:** [grilling](../../.superpowers/sdd/2026-12-12-09-instalacao-por-empresa/grilling.md) com as recomendações, exceto a **Q233**: sem Authenticode por enquanto e sem mudança registrada. O desktop cliente sai para a **2026-12-14-22** (Q222), depois da 2026-12-13-06 e da 2026-12-14-11.
  - **Correções registradas:** 2026-12-14-19 (`Branch cleanup` em `startup_failure` desde 12/12), 2026-12-14-20 (sobras da 2026-12-09-10 nos catálogos) e 2026-12-14-21 (o @devs no texto de privacidade). O #3 diagnostica a 14-19 só lendo; a correção segue com plano curto para aprovação, porque muda workflow.
  - **2026-12-10-05:** não foi marcada `verificada`. O `AGENTS.md` define `verificada` como testada pelo usuário e diz que dispensa de teste não é teste aprovado; a linha segue `entregue`, com a nota de que a 2026-12-10-07 (verificada) a superou. O usuário decide se a marca depois de conferir que a pasta `enterprise/` não existe mais.

<a id="contratos-da-tarefa-3-da-05"></a>

## 2026-12-14 — Detalhes de contrato da Tarefa 3 da 2026-12-13-05 (trilha A)

- **Pergunta:** sete pontos levantados pela sessão da trilha A antes dos testes da Tarefa 3.
- **Citação:** decisão do orquestrador, a pedido do executor, dentro das Q188 a Q203 e da spec da 05.
- **Escopo:** 2026-12-13-05, Tarefa 3.
- **Validade:** até o merge da 05.
- **Efeito:**
  1. **Divisão:** 3a (tabela, portão do turno, 403 `agent_permission`, catracas, linhas `off`, ganchos, rota de teste e `mcp-http`) e 3b (a permissão exata pelo corpo: `trigger-requests`, `app-settings`, `mcp-servers`, `share`, `team-setup`, `memory`, editar e apagar bot). Na 3a essas rotas ficam na permissão mais restrita até a 3b.
  2. **Memória (Q195):** gravar na camada da própria pessoa que pediu e a ação “Sobre você” é `chat`; pasta comum do bot e camada de sala exigem `bots.manage`; memória da equipe e etapas de habilidade, `bots.manage` sempre.
  3. **Apagar bot (Q196):** `bots.manage`, como `DELETE /api/bots/:id`; editar bot: dono do bot ou `bots.manage`.
  4. **“Dono ou `bots.manage`” na interseção:** quem pediu e o dono do bot que roda o turno precisam, cada um, ser dono do bot alvo ou ter `bots.manage`; bot sem dono não edita nenhum; campos de confiança (`cwd`) exigem também `bots.trust`, como no `PATCH`.
  5. **`app-settings` sem campo:** `places` e `about` = `chat`; `doctor`, `show_card`, temas e ação desconhecida = `server.manage`; `find` devolve só os campos que o turno pode ler.
  6. **`team-setup`:** criar bot = `bots.create`; editar = item 4; departamento novo = `bots.manage`, como `/api/sidebar-sections/*`.
  7. **Chaves de recusa:** as seis chaves `serverError.agents.*` entram agora com o texto exato da trilha B; `server/user-errors.test.ts` fica vermelho na branch da A até o ponto de encontro com a B, anotado no ledger.
  8. **Do executor, aceito:** o registro do bearer dos ganchos deixa de ter `actor` (o bearer continua diferente por pessoa); a rota de teste usa a marca `__DMZ_RELEASE_BUILD__` da trilha C e, até o ponto de encontro com a C, fica atrás do portão que as rotas `/api/testing` já têm, sem nunca registrar `actor` fora dele.

<a id="contratos-da-tarefa-13-da-05"></a>

## 2026-12-14 — Detalhes de contrato da Tarefa 13 da 2026-12-13-05 (trilha C)

- **Pergunta:** a sessão da trilha C achou, antes do código, que as chamadas de fundo do Claude e do Codex não pedem caixa, que o Chrome do agent-browser sobe sem caixa quando ela falta, que o Chrome do motor `chrome` não passa por `browserBox` em modo nenhum (o quadro C do inventário dizia que passava) e que o agent-browser não cabe na caixa sem mudar o contrato da 12b.
- **Citação:** decisão do orquestrador nos itens 1 a 3; o item 4 vai ao usuário.
- **Escopo:** 2026-12-13-05, Tarefa 13.
- **Validade:** até o merge da 05.
- **Efeito:**
  1. **Divisão:** 13a (catraca que exige classificação de todo ponto de criação de processo em `server/`, testes de que todo processo de bot passa pela caixa no modo servidor e a correção das chamadas de fundo) e 13b (o navegador), cada uma com commit e revisão.
  2. **Chamadas de fundo do Claude e do Codex:** na caixa só no modo servidor; o modo local e o Cloud não mudam.
  3. **Chrome sem caixa no modo servidor:** `BotBox.browserBox` lança `BoxRequiredError` quando a caixa falta; o launcher e o `ChromeEngine` tratam como partida recusada do navegador, sem derrubar o host; o `ChromeEngine` ganha a opção `browserBox`, que a Tarefa 16 liga no `server/index.ts`. Para a 13b, `server/browser/chrome/`, `server/browser/engines.ts`, `server/browser/backends.ts`, `server/browser-engine.ts`, `server/browser-runtime.ts` e `server/host/browser.ts` entram na posse da trilha C.
  4. **Agent-browser no modo servidor:** pendente do usuário.

<a id="agent-browser-e-14-19"></a>

## 2026-12-14 — Agent-browser no modo servidor, 2026-12-14-19 e confirmação da 2026-12-12-09

- **Pergunta:** (1) agent-browser no modo servidor: numa caixa de navegador com o Chrome (1), como programa do servidor com só o Chrome na caixa (2), ou desligado no modo servidor, só com o motor `chrome` na caixa, e o (1) numa mudança futura (3); (2) a 2026-12-14-19: política de Actions no repositório (A), gatilho `pull_request` (B) ou retirar o workflow (C); (3) confirmar o entendimento da 2026-12-12-09.
- **Citação:** "Prossiga com as recomendações".
- **Escopo:** 2026-12-13-05 (Tarefa 13b), 2026-12-14-23, 2026-12-14-19 e 2026-12-12-09.
- **Validade:** até a entrega de cada uma.
- **Efeito:**
  - **Agent-browser (3):** no modo servidor só o motor `chrome` é oferecido, com o Chrome na caixa; o agent-browser fica desligado ali, com recusa clara se configurado. O modo local não muda. A spec da 05 recebe esta emenda no próximo intervalo entre tarefas da trilha A. O caminho (1) vira a 2026-12-14-23. Motivo: no caminho (2) o bot dirige um programa do servidor cujos comandos leem caminhos do servidor (por exemplo, enviar arquivo a uma página).
  - **2026-12-14-19 (C):** vira remoção, com o [plano curto](#plano-da-14-19) aprovado por esta resposta.
  - **2026-12-12-09:** entendimento confirmado (Q222 a Q238); o orquestrador escreve a spec e o plano para aprovação.

<a id="plano-da-14-19"></a>

### Plano curto da 2026-12-14-19 (remoção)

- **Por quê:** o GitHub passou a bloquear `pull_request_target` em repositório público sem política de eventos (anotação da execução 49386550900; `GET /repos/.../actions/policies` vazio); o arquivo não mudou. No merge a linha da mudança está `entregue`, e `scripts/clean-branches.mjs` só apaga branch de mudança `verificada` (`clean-branches.mjs:309`), então o workflow nada apagaria. O modo padrão do script já limpa as branches remotas (`clean-branches.mjs:292`).
- **Tarefas:**
  1. Worktree `.claude/worktrees/2026-12-14-19-retirar-branch-cleanup` e branch `dev/2026-12-14-19-retirar-branch-cleanup` a partir da `main`; linha `em andamento`.
  2. Remover `.github/workflows/branch-cleanup.yml` e o bloco que o testa em `scripts/clean-branches.test.ts` (`:368-377`); o modo `--remote <branch>` do script fica (uso manual), e o comentário de `scripts/clean-branches.mjs:3` deixa de citar o workflow.
  3. `docs/ci.md:114`: a entrada “Branch cleanup” sai, e a limpeza é descrita como do agente, ao marcar uma mudança `verificada`.
  4. Emendas, com data e link para esta entrada: ADR 0004 item 2 (a branch remota é apagada pelo script, rodado pelo agente ao verificar a mudança e no início de sessão, não por workflow; custo e permissões do `branch-cleanup.yml` saem) e ADR 0006 item 3 (sai a frase do `branch-cleanup.yml`).
  5. `pnpm vitest run scripts/clean-branches.test.ts --maxWorkers=2`, `pnpm lint`; ledger curto e relatório; linha `entregue`; PR com `full-ci` pelo fluxo da ADR 0006; Code Review do #8.
- **Efeito:** nenhuma configuração do repositório muda; nenhum workflow é disparado à mão. As três branches remotas pendentes (13-04, 14-14, 14-12) ficam até a verificação dessas mudanças.

<a id="spec-e-plano-da-12-09"></a>

## 2026-12-14 — Spec e plano da 2026-12-12-09 aprovados

- **Pergunta:** a [spec](../contexts/distribuicao-e-operacao/specs/2026-12-14-instalacao-por-empresa.md) e o [plano](../contexts/distribuicao-e-operacao/plans/2026-12-14-instalacao-por-empresa.md) da instalação por empresa numa VM (commit `5b85163b13`), com as decisões do orquestrador: `/opt/dmzbot/install.env`, `deploy/caddy/Caddyfile.template`, pacote de provisionamento assinado como asset da release, `shellApi` em `{ min: 1, minSecure: 1 }`, comando de revogar sessões no restore e registro do operador pelo `sshd` e `auditd`.
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-12-09 (e a 2026-12-11-06, absorvida).
- **Validade:** até a entrega da 2026-12-12-09.
- **Efeito:** spec e plano aprovados como escritos. A execução começa pela Tarefa 0 depois da entrega da 2026-12-13-05, na raia da distribuição. As versões e checksums das dependências da tabela da spec, fixados na Tarefa 0, voltam ao usuário para aprovação antes de qualquer uso (ADR 0005). Instalar o app do Renovate, tornar o repositório privado e publicar a release seguem atos do usuário.

<a id="correcao-da-premissa-da-14-19"></a>

## 2026-12-14 — Correção da premissa da 2026-12-14-19

- **Pergunta:** o executor da 2026-12-14-19 apontou que a premissa do [plano curto](#plano-da-14-19) estava errada: `scripts/clean-branches.mjs` exige `verificada` só para a branch local e o worktree (`:309`); a varredura remota (`:292`) apaga a branch de um PR com merge, sem exigir `verificada`. O workflow, se rodasse, teria apagado a branch remota a cada merge.
- **Citação:** pendente da reconfirmação do usuário, porque a escolha da opção C se apoiou nessa premissa.
- **Escopo:** 2026-12-14-19.
- **Validade:** até a entrega ou o descarte da 2026-12-14-19.
- **Efeito:** o orquestrador confirmou a leitura (o modo de simulação marcava as três branches remotas como “seria apagada”) e rodou o script, que apagou as três (13-04, 14-12, 14-14). O PR #47 descreve a limpeza remota como passo do agente depois do merge (`pull-requests.md`, passo 8) e do gancho de início de sessão. O merge do PR #47 espera a reconfirmação da opção C ou a troca pela opção A.

<a id="contratos-da-tarefa-14-da-05"></a>

## 2026-12-14 — Detalhes de contrato da Tarefa 14 da 2026-12-13-05 (trilha C)

- **Pergunta:** quatro lacunas levantadas pela sessão da trilha C antes do código: a assinatura do `safeFetch`, quem passa a usá-lo, a porta de loopback dos bots no navegador e os bloqueios fixos no broker e no gate da caixa.
- **Citação:** decisão do orquestrador, a pedido do executor, dentro da spec da 05.
- **Escopo:** 2026-12-13-05, Tarefa 14; a nova 2026-12-14-24.
- **Validade:** até o merge da 05.
- **Efeito:**
  1. `safeFetch(url, init?: RequestInit & { maxRedirects? })`, compatível com `fetch`, conferindo cada salto e tirando credenciais ao trocar de origem; `isFixedBlock(address, own?)` com loopback, privado, link-local, metadados, reservado (198.18/15, IPv4 mapeado, NAT64, 6to4) e os endereços da própria máquina; a fábrica `createSafeFetch({ resolve, isBlocked })` para os testes; `serverFetch(env)` devolve `safeFetch` no modo servidor e `fetch` no local.
  2. Usam `safeFetch` no modo servidor: o padrão do `RemoteMcpClient`, o de `withoutRedirects` em `mcp-url-checks`, o `fetchImpl` da Higgsfield **e o OAuth do MCP** (`mcp-oauth.ts`: descoberta e endpoints vindos dos metadados do servidor remoto, que são vetor direto de SSRF), que entra na posse da trilha C para a 14b. Um `fetch` passado explicitamente (o do broker) não muda. Ficam para a nova **2026-12-14-24** (correção, depois da 05): `mcp-public-url`, e-mail, vídeos e `connector-files` (e `remote-teammates`, se a 2026-12-14-11 ainda não o tiver retirado).
  3. No modo servidor, `botPort`, `localNetwork` e `allow` não abrem nada no gate do navegador (`EgressRules.fixedBlocks`), e o preview do servidor de desenvolvimento do bot por `localhost` no navegador fica fechado ali.
  4. `openCredentialBroker({ fixedBlocks, resolve })` resolve o host do grant, recusa com 403 `blocked_upstream` e fixa a conexão no endereço conferido; `openBoxEgressGate({ fixedBlocks })` ignora os conectores de rede e confere os bloqueios fixos antes de qualquer política (a da Tarefa 15 não os abre); `boxGateOptions(env)` puro e testado.
  5. **Divisão:** 14a (bloqueios fixos nos três gates) e 14b (`safeFetch`, `serverFetch` e os pontos do item 2), cada uma com commit e revisão.

<a id="14-19-c-e-job-de-caixa-real"></a>

## 2026-12-14 — 2026-12-14-19 reconfirmada e job de caixa real na 2026-12-13-05

- **Pergunta:** (1) com a [premissa corrigida](#correcao-da-premissa-da-14-19), manter a opção C da 2026-12-14-19 e fazer o merge do PR #47 depois da nova aprovação do Code Review, ou trocar pela A; (2) aprovar na 05 uma tarefa nova da trilha C com um job de CI que rode de verdade os testes de caixa real, bloqueando o merge desde o início.
- **Citação:** "Prossiga com as recomendações".
- **Escopo:** 2026-12-14-19 e 2026-12-13-05.
- **Validade:** até a entrega de cada uma.
- **Efeito:**
  - **2026-12-14-19:** opção C mantida; o PR #47 vai a merge pela ADR 0006 depois da aprovação do Code Review.
  - **Tarefa 13c da 05 (trilha C, depois da Tarefa 14 e antes da 15):** um job no `ci.yml`, em `ubuntu-24.04`, com o preparo do job `browser-driver` (`kernel.apparmor_restrict_unprivileged_userns=0`, `bubblewrap` e `socat`), que roda os `*.linux.test.ts` de caixa real da trilha C (`server-mode-box`, `command-line-paths`, `hardlink`, `retained-upload`, `self-check`, `sign-in-masks`, `tool-caches`, `credential-ratchet.linux`) e o `launch.linux` com `DMZ_CDP_E2E=1`; o job bloqueia o merge desde o início (entra no resumo do CI que o merge exige) e prova que os testes rodaram com caixa, não pularam. O `ci.yml` entra na posse da trilha C para essa tarefa; o que falhar ao rodar de verdade é corrigido na própria 05. O plano da 05 recebe esta emenda no próximo intervalo da trilha A.

<a id="grilling-da-14-11"></a>

## 2026-12-14 — Rodada 1 da 2026-12-14-11

- **Pergunta:** as Q239 a Q249 da 2026-12-14-11 (retirar o Tailscale), com alternativas e recomendação.
- **Citação:** "Todas recomendações".
- **Escopo:** 2026-12-14-11; a Q246 também a 2026-12-13-06.
- **Validade:** até a entrega da 2026-12-14-11.
- **Efeito:** [grilling](../../.superpowers/sdd/2026-12-14-11-retirar-tailscale/grilling.md) com todas as recomendações. **Para a 2026-12-13-06 (Q246):** a Tarefa 1 dela inclui no inventário a retirada do handler `workspaces:tailscale-peers` com `electron/cloud-rail.mjs` e do uso dele no `PlaceAddSheet`, que passa a pedir o endereço; o plano da 13-06 recebe esta emenda antes da execução.

<a id="token-classico-do-ghcr"></a>

## 2026-12-14 — Token clássico do GHCR sem conta técnica (2026-12-12-09)

- **Pergunta:** depois da pesquisa da Tarefa 0 da 2026-12-12-09 (o GHCR só aceita token clássico com `read:packages` para pacote privado fora do Actions), os prós e contras do token clássico e as alternativas: conta técnica com acesso só aos dois pacotes (recomendada), nenhuma credencial na VM, registro próprio ou imagens públicas.
- **Citação:** "Vamos por enquanto utilizar token clássico sem conta técnica".
- **Escopo:** 2026-12-12-09 (Q226).
- **Validade:** até nova decisão do usuário ou a 2026-12-12-06.
- **Efeito:** a credencial de cada VM é um token clássico da conta do usuário, só com `read:packages`, um por VM, com expiração definida e revogado ao desativar a VM; o restante da Q226 continua (arquivo só de root, `--password-stdin`, nunca em argumento nem em log). Risco aceito e registrado na spec: o escopo vale para todo pacote que a conta enxerga, sem restrição por IP. A spec e o grilling da 09 foram emendados.

<a id="dependencias-da-12-09"></a>

## 2026-12-14 — Dependências da 2026-12-12-09, spec e plano da 2026-12-14-11, e as correções 14-20 e 14-21

- **Pergunta:** (1) as versões das dependências da 2026-12-12-09 levantadas na pesquisa da Tarefa 0, com `go.mod`/`go.sum` no repositório, o grype como scanner e a conferência do IP do cliente no e2e; (2) a [spec](../contexts/distribuicao-e-operacao/specs/2026-12-14-retirar-tailscale.md) e o [plano](../contexts/distribuicao-e-operacao/plans/2026-12-14-retirar-tailscale.md) da 2026-12-14-11; (3) a cota de disco, que a Q219 mandou para a 2026-12-12-09 e que a spec aprovada não tinha: emendar a 09 (A) ou mudança própria (B); (4) executar a 2026-12-14-21 agora com plano curto; (5) a 2026-12-14-20 só com os textos, depois da 2026-12-13-06.
- **Citação:** "Prossigs" (às cinco recomendações listadas).
- **Escopo:** 2026-12-12-09, 2026-12-14-11, 2026-12-14-20 e 2026-12-14-21.
- **Validade:** até a entrega de cada uma.
- **Efeito:**
  1. **Dependências aprovadas para a 2026-12-12-09** (fontes no ledger da Tarefa 0): imagem `caddy:2.11.9` e `caddy:2.11.9-builder` por digest de `linux/amd64`; xcaddy v0.4.7; coraza-caddy/v2 v2.7.0 (commit `989e2a80`, CRS v4.30.0 embutido, Coraza v3.8.1); caddy-ratelimit na pseudo-versão do commit `5625512f`; cosign v3.1.6 (sha256 do binário `318a99ad…94c6`) com `sigstore/cosign-installer` v4.1.4 por SHA e `cosign-release: v3.1.6`; `anchore/sbom-action` v0.24.4 e `anchore/scan-action` v7.4.3 por SHA (grype, só vulnerabilidade crítica com correção); `age` do Ubuntu (`universe`). Os módulos do Caddy entram com `go.mod` e `go.sum` versionados. O Trivy fica fora (action comprometida em 03/2026). O e2e confere que o Caddy vê o IP real do cliente em IPv4 e IPv6. O plano da 09 foi emendado.
  2. **2026-12-14-11:** spec e plano aprovados como escritos (commit `1cb9427e22`).
  3. **Cota de disco (A):** a 2026-12-12-09 é emendada (abaixo); a emenda volta ao usuário para aprovação.
  4. **2026-12-14-21:** [plano curto](#plano-da-14-21) abaixo, para aprovação.
  5. **2026-12-14-20:** só os textos (“Clouds e seus próprios servidores” e o título “Migrar do Grok Bot”), depois da 2026-12-13-06, que mexe nas mesmas telas e catálogos; a migração local fica.

<a id="emenda-da-12-09-e-14-21"></a>

### Emenda da 2026-12-12-09: cota de disco (para aprovação)

- A pasta de dados fica num sistema de arquivos próprio de tamanho fixo (`DATA_QUOTA_GB`): disco dedicado, se o operador indicar, ou imagem ext4 em `/var/lib/dmzbot/data.img` montada pelo systemd; o kernel garante o teto.
- O `install.sh` confere que o disco livre comporta a cota, a cópia de volta do `update.sh` e as cópias locais do backup, e recusa se não couber.
- O servidor lê o espaço da pasta de dados (`statfs`): em 80 % avisa `server.manage` (traduzido, uma vez por subida de faixa); em 95 % recusa uploads com frase traduzida.
- Entra na Tarefa 1 (pilha) e no e2e da Tarefa 8; spec e plano emendados no commit desta entrada.

<a id="plano-da-14-21"></a>

### Plano curto da 2026-12-14-21 (para aprovação)

- **Por quê:** o texto de privacidade ainda cita o @devs, que saiu na 2026-12-09-10, e o do modo “fora da rede” cita o check-in diário, que também não existe mais. A conferência só de leitura achou os pontos e não viu colisão com a 2026-12-13-06; com a trilha B da 05, só textual nos catálogos.
- **Pontos:** `server/app-settings/registry-window.ts:47-49`; as chaves `settings.privacy.usageData.subtitle` e `settings.privacy.offTheGrid.subtitle` em todos os catálogos; os sinônimos de busca em `src/components/settings/settings-index.ts:296`; `docs/analytics.md`; `apps/docs/.../analytics.mdx`.
- **Tarefas:**
  1. Worktree `.claude/worktrees/2026-12-14-21-privacidade-devs` e branch `dev/2026-12-14-21-privacidade-devs` da `main`; linha `em andamento`.
  2. Conferir no código o que o produto de fato coleta e envia hoje (e se o check-in existe), e reescrever os textos para dizer só isso, em `en` e `pt-br`, sem @devs nem check-in; `node scripts/generate-locale.mjs --record-hashes` e `pnpm i18n:check`.
  3. Teste que trava o texto: nenhum catálogo nem página de privacidade cita `@devs` ou o check-in.
  4. `pnpm lint`; os testes focados com `--maxWorkers=2`; ledger curto e relatório; linha `entregue`; PR com `full-ci`; Code Review do #8; merge pela ADR 0006.

<a id="cota-da-12-09-e-14-21-aprovadas"></a>

## 2026-12-14 — Emenda da cota de disco da 2026-12-12-09 e plano curto da 2026-12-14-21 aprovados

- **Pergunta:** a [emenda da cota de disco](#emenda-da-12-09-e-14-21) da 2026-12-12-09 e o [plano curto da 2026-12-14-21](#plano-da-14-21), com o #6 executando a 14-21 agora.
- **Citação:** "Todas recomendações".
- **Escopo:** 2026-12-12-09 e 2026-12-14-21.
- **Validade:** até a entrega de cada uma.
- **Efeito:** a emenda da cota de disco entra na spec e no plano da 09 como escritos (commit `52e5ec50d2`); a 14-21 executa agora pelo plano curto, com o #6, e vai a merge pela ADR 0006 depois do Code Review.

<a id="14-21-opcao-a-e-14-17-rodada-1"></a>

## 2026-12-14 — 2026-12-14-21 pela opção A (premissa do check-in corrigida) e rodada 1 da 2026-12-14-17

- **Pergunta:** (1) o #6 parou a 2026-12-14-21 antes do teste vermelho: a premissa do [plano curto](#plano-da-14-21) de que “o check-in diário não existe mais” é falsa. O interruptor “Check-in diário” existe em Configurações → Privacidade (`PrivacyRows.tsx`, `privacy.dailyCheckin`, `DMZ_DAILY_CHECKIN`, `server/daily-checkin.ts`) e só não envia nada porque `ANALYTICS_TARGET` é `null`. Opções: (A) só o @devs, com textos verdadeiros e o check-in citado porque existe; (B) também tirar o interruptor da tela; (C) remoção completa do check-in, como mudança própria. E se o @devs dos sinônimos de busca (`settings-index.ts:119`) e da mensagem de `server/host/mcp-config.ts:86` entra. (2) As perguntas Q250 a Q254 e Q258 a Q260 do [grilling da 2026-12-14-17](../../.superpowers/sdd/2026-12-14-17-limites-de-recursos-por-pessoa/grilling.md), já sem turnos.
- **Citação:** "Todas recomendações".
- **Escopo:** 2026-12-14-21 e 2026-12-14-17.
- **Validade:** até a entrega de cada uma.
- **Efeito:**
  1. **2026-12-14-21, opção A:** o @devs sai de `usageData.subtitle`, `offTheGrid.subtitle`, `registry-window.ts:47-49`, dos sinônimos (`settings-index.ts:119` e `:296`), de `docs/analytics.md`, de `analytics.mdx` e da mensagem de `mcp-config.ts:86`. A documentação diz o que vale hoje: nada é enviado; o interruptor de dados de uso governa os ícones de sites e o pedido de não telemetria às CLIs Gemini, Qwen e Kimi; o check-in é um interruptor que nesta versão não envia nada. O teste trava o @devs e qualquer texto de privacidade que diga que algo é enviado; o check-in continua citado. A frase do plano curto “sem @devs nem check-in” fica substituída por esta.
  2. **2026-12-14-17:** Q250 (teto de conexões só em `/api/events`, por pessoa), Q251 (fecha a mais antiga com motivo; a aba mostra “Aberto em outra janela” e religa ao ganhar o foco), Q252 (`usageCaps.resources` por perfil e pessoa, na tela da 2026-12-14-02, com Atividade), Q253 (dono isento de upload, teto de segurança de 50 conexões), Q254 (conexões com padrão seguro ajustável, perto de 10; upload sem limite até configurar), Q258 (bytes e arquivos por dia, opcionais, nas rotas de anexos, arquivos e `browser/upload`; recusa cedo pelo tamanho declarado e confere pelos bytes; a recusa diz quando volta), Q259 (no máximo 2 uploads simultâneos por pessoa em `browser/upload`), Q260 (depois da 2026-12-14-02, antes da 2026-12-13-06).

<a id="spec-e-plano-da-14-17"></a>

## 2026-12-14 — Spec e plano da 2026-12-14-17 aprovados

- **Pergunta:** a [spec](../contexts/provedores-e-ferramentas/specs/2026-12-14-limites-de-recursos-por-pessoa.md) e o [plano](../contexts/provedores-e-ferramentas/plans/2026-12-14-limites-de-recursos-por-pessoa.md) da 2026-12-14-17 (conexões e upload por pessoa, sem turnos), com as decisões do orquestrador: `stream_replaced` e 4001, dia UTC, dois envios do navegador também para o dono, token de script conta para a pessoa dona.
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-14-17.
- **Validade:** até a entrega.
- **Efeito:** spec e plano aprovados como escritos (commit `341974b3da`); executa depois da 2026-12-14-02 e antes da 2026-12-13-06.

<a id="14-11-sem-compatibilidade"></a>

## 2026-12-14 — 2026-12-14-11 sem compatibilidade com dados antigos

- **Pergunta:** como o projeto está em desenvolvimento e não tem nenhuma instalação funcionando (lembrete do usuário), cortar da [spec](../contexts/distribuicao-e-operacao/specs/2026-12-14-retirar-tailscale.md) e do [plano](../contexts/distribuicao-e-operacao/plans/2026-12-14-retirar-tailscale.md) da 2026-12-14-11 o tratamento de dados antigos (tabela de compatibilidade: `cliStartup.access: "tailscale"`, marcas `tailscale-serve.marker` e `tailnet-serve.marker`, `desktopCompanionRemote`, rota `tailscale` do `companion-settings.json`, `routes: "local"`, kind `tailnet` aceito na leitura, recusa com frase de `--tailscale`), e abrir o grilling da 2026-12-14-22.
- **Citação:** "Pode".
- **Escopo:** 2026-12-14-11 (revê a Q244 e a Q245 e a decisão 1 da spec) e o grilling da 2026-12-14-22.
- **Validade:** até a entrega da 2026-12-14-11.
- **Efeito:** a spec e o plano da 14-11 perdem a seção de compatibilidade e os testes dela; o código só remove o que existe. Fica a salvaguarda da origem local do preload (Tarefa 4). A emenda dos documentos e o grilling da 14-22 são feitos na sessão seguinte do orquestrador.

<a id="05-sem-compatibilidade"></a>

## 2026-12-14 — 2026-12-13-05 sem compatibilidade com dados antigos

- **Pergunta:** nenhuma; aplicação da regra do usuário à 2026-12-13-05, como na [14-11](#14-11-sem-compatibilidade).
- **Citação:** "O projeto não tem nenhuma instalação funcionando: não planeje migração nem compatibilidade com dados antigos."
- **Escopo:** 2026-12-13-05 e as specs e planos novos.
- **Validade:** enquanto não houver instalação funcionando.
- **Efeito:** a Tarefa 15 da 05 executa sem o teste “a versão anterior lê `config.json` e o registro do bot com os campos novos”; os campos seguem aditivos e opcionais. A spec e o plano da 05 são emendados no próximo intervalo da trilha A, com as outras emendas pendentes.

<a id="contratos-da-tarefa-15-da-05"></a>

## 2026-12-14 — Detalhes de contrato da Tarefa 15 da 2026-12-13-05 (trilha C)

- **Pergunta:** o gate da caixa tem um `egress.sock` só para todas as caixas e não sabe de que bot nem de que pessoa vem cada conexão (`server/bot-box/box.ts:194-196` e `:421-424`, `egress-gate.ts:22`), então não há como aplicar a lista por bot nem gravar bot e pessoa no registro de destinos. Opções do executor: (A) credencial do processo no proxy; (B) um socket por caixa; (C) só a política do servidor, contra a spec.
- **Citação:** decisão do orquestrador, a pedido do executor, dentro da spec da 05.
- **Escopo:** 2026-12-13-05, Tarefa 15, e a ligação nas tarefas 16 e 17.
- **Validade:** até o merge da 05.
- **Efeito:**
  1. **Caixa, opção A:** no modo servidor o `BoxRunner` põe em `HTTP_PROXY` e `HTTPS_PROXY` `http://dmz:<token>@127.0.0.1:3128`, com o token de processo que o broker já cunha (`mintForProcess`, com `botId` e `threadId`). O gate lê `Proxy-Authorization` (Basic), resolve bot e conversa pelo `lookup` do broker e **recusa a conexão sem identidade válida**. Nunca repassa `Proxy-Authorization` ao destino (nem no HTTP simples nem no `CONNECT`) e nunca o grava em log nem no registro. A catraca das credenciais da Tarefa 12 aceita esse token no `HTTP_PROXY`, com teste. O modo local não muda: sem credencial no proxy e sem consulta à política.
  2. **Pessoa:** vem da conversa por um resolvedor injetado (`personOf(threadId) → string | null`), que a trilha A liga ao `turn-actor` na 16 ou na 17. Um processo sem conversa (`threadId` nulo) grava `person: null` e continua sujeito à política do servidor e à lista do bot.
  3. **Navegador:** `EgressSetup` ganha `who(session) → { bot: string; person: string | null } | null`, injetado pela trilha A. `person` é a pessoa do turno que usa a sessão naquele momento, ou `null`. Sem `who` no modo servidor, a conexão é recusada.
  4. **Divisão entre tarefas:** a Tarefa 15 entrega `policy.ts`, `destinations-log.ts`, a chave `agentNetwork` em `config.ts`, `networkAllow` no esquema do bot, os gates com a decisão e a identidade injetadas (lidas a cada conexão nova) e os testes. A leitura de `config.json` e do registro do bot até os gates e a ligação do `personOf` e do `who` ficam em `server/index.ts`, na 16 ou na 17 (trilha A).
  5. **Risco aceito:** uma ferramenta dentro da caixa que ignora usuário e senha na URL do proxy fica sem rede no modo servidor (falha fechada). O e2e da Tarefa 20 confere `curl`, `git` e o `fetch` do Node; se um motor quebrar, volta como achado.

<a id="contratos-da-tarefa-4-da-05"></a>

## 2026-12-14 — Detalhes de contrato da Tarefa 4 da 2026-12-13-05 (trilha A)

- **Pergunta:** três premissas do plano que não fecham com o código, levantadas pelo executor antes dos testes: (1) `dmzbot serve` só dá o servidor como pronto quando `GET /api/health` devolve o `pid` do filho (`server/cli.ts:245`), que o loopback só recebe pela confiança `service`, e essa resposta hoje traz a versão; (2) `dmzbot doctor` (`server/headless/commands.ts:23`) só recorre a `health/engines` com 403, e o loopback anônimo passa a receber 401; (3) `server/cli.ts` e `server/phones/owner.ts` não estão na lista da tarefa, mas a dica “dmzbot pair” e os telefones do dono dependem de `loopbackTrust()`.
- **Citação:** decisão do orquestrador, a pedido do executor, dentro da spec da 05.
- **Escopo:** 2026-12-13-05, Tarefa 4.
- **Validade:** até o merge da 05.
- **Efeito:**
  1. No modo servidor, a resposta pública direta de `GET /api/health` (sem proxy) é `{ app: "dmzbot", pid }`, sem versão; pelo proxy continua `{ ok: true }`. Mora em `beforeGate` (`server/identity/service.ts`).
  2. `commands.ts` aceita 401 além de 403 para recorrer a `health/engines` (uma linha, com teste em `doctor.test.ts`); no modo local, um 401 com `health/engines` também recusado devolve a recusa original. O plano listava o arquivo como só leitura; esta é a única mudança nele.
  3. `server/cli.ts` não mostra a dica de pareamento no modo servidor, e `server/phones/owner.ts` trata `"none"` como trata `"service"`; os dois entram na lista da tarefa.

<a id="14-26-rodada-1-e-pausa"></a>

## 2026-12-14 — Rodada 1 da 2026-12-14-26 e pausa das mudanças em execução

- **Pergunta:** as perguntas Q295 a Q299 do [grilling da 2026-12-14-26](../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md) (trilha, destino do desktop, a 05 em andamento, desenvolvimento só no modo servidor, mudanças na espera).
- **Citação:** "Todas recomendações, então podemos dar uma pausa em todas as mudanças que estão em execução para forcarmos nessa remoção, que pode até facilitar a execução das proximas mudanças".
- **Escopo:** 2026-12-14-26; pausa da 2026-12-13-05 (trilhas A e C) e da 2026-12-14-21; a rodada 1 da 2026-12-14-22 fica suspensa.
- **Validade:** até a rodada do grilling da 14-26 que decidir a retomada de cada mudança.
- **Efeito:** as recomendações valem, com a Q297 trocada pela pausa. Os executores param onde estão, sem commit, descarte nem stash; o estado de cada worktree fica na nota do canvas. O PR da 14-21 não recebe push nem merge. O inventário da 14-26 continua.

<a id="14-26-rodada-2"></a>

## 2026-12-14 — Rodada 2 da 2026-12-14-26: retomada da 05, ordem, descartes e provedores

- **Pergunta:** Q300 a Q310 do [grilling da 2026-12-14-26](../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md), a partir do inventário geral.
- **Citação:** "Q306 sobre os provedores o modo servidor deve suportar todos normalmente / restante todas opções recomendadas".
- **Escopo:** 2026-12-14-26, 2026-12-13-05, 2026-12-13-06, 2026-12-14-11, 2026-12-11-06, 2026-12-14-21 e a ordem das demais.
- **Validade:** até a entrega da 2026-12-14-26.
- **Efeito:**
  1. **A 05 volta a andar já** (Q300), como está; a pausa da Q297 continua para as demais mudanças. Os executores retomam as tarefas 4 (trilha A) e 15 (trilha C) do ponto em que pararam.
  2. **Ordem da raia do servidor** (Q301): 05 → 13-06 → 14-26; depois, 14-13, 14-02 e as demais, replanejadas sem o modo local. A 13-06 recebe emenda tirando dos critérios o que mantinha o modo local.
  3. **Descartadas:** 2026-12-14-11 (absorvida pela 14-26) e 2026-12-11-06 (Q304).
  4. **2026-12-14-21:** merge liberado pela ADR 0006 com o APROVADO do #8.
  5. **Provedores (Q306, escolha do usuário):** o modo servidor deve suportar todos os provedores normalmente. Isso contraria a ADR 0012 (§4) e a recusa da Tarefa 12 da 05; a forma volta ao usuário na rodada 3 (Q311), antes da Tarefa 16 da 05, que liga a recusa.

<a id="14-26-rodada-3"></a>

## 2026-12-14 — Rodada 3 da 2026-12-14-26: testes, desenvolvimento, partes, desktop e provedores

- **Pergunta:** Q311 a Q327 do [grilling da 2026-12-14-26](../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md), a partir dos inventários de testes e desenvolvimento e do desktop.
- **Citação:** "Q311 o Owner que define o modelo de LLM com possibilidade de modelo de fallback / Q312 o Owner que que configura a conta e não precisa definir de que é a conta pois a conta pode ser da DMZBot ou do cliente / restante todas opções recomendadas".
- **Escopo:** 2026-12-14-26, 2026-12-14-22 e 2026-12-12-09.
- **Validade:** até a entrega da 2026-12-14-26.
- **Efeito:** as recomendações valem, menos a Q311 e a Q312, que ficam como escolhas do usuário: o Owner define o modelo e o modelo reserva de cada provedor e configura uma conta por provedor, sem registrar de quem ela é. Onde essa credencial fica (broker ou ambiente do processo do bot) volta ao usuário na Q328. A 2026-12-14-22 é descartada como linha própria e absorvida pela 14-26 (Q321). A 2026-12-12-09 volta depois da 05, em paralelo à 13-06 (Q327). O experimento da Q313 começa quando uma vaga de teste ficar livre.

<a id="14-26-q328"></a>

## 2026-12-14 — Q328: credenciais dos provedores sempre no broker e a 2026-12-14-27

- **Pergunta:** a [Q328](../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md): onde fica a credencial que o Owner configura (Q311 e Q312): (A) sempre no broker, que passa a cobrir os provedores que faltam numa mudança nova; (B) no processo do bot para os que o broker não cobre; (C) B agora e A depois.
- **Citação:** "Q328 sim, e os motores de llm por assinatura como que vai ser configurado ?"
- **Escopo:** 2026-12-14-26 e a nova 2026-12-14-27.
- **Validade:** até a entrega da 2026-12-14-27.
- **Efeito:** opção A. A ADR 0012 fica como está e a 05 não muda. A 2026-12-14-27 (feature) é registrada para levar ao broker todos os provedores que ele não cobre, com conta, modelo e modelo reserva configurados pelo Owner; executa logo depois da 05. A forma de configurar as assinaturas é decidida no grilling dela, depois de um inventário que confira, motor a motor, se a CLI aceita o broker.

<a id="14-26-confirmada"></a>

## 2026-12-14 — Entendimento da 2026-12-14-26 confirmado

- **Pergunta:** o resumo do entendimento da 2026-12-14-26 depois das rodadas 1 a 3 e da Q328.
- **Citação:** "Confirmo".
- **Escopo:** 2026-12-14-26.
- **Validade:** até a entrega.
- **Efeito:** o [grilling](../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md) autoriza a ADR, a spec e o plano. A ADR é escrita agora; a spec e o plano esperam o experimento da Q313 e voltam ao usuário para aprovação antes de qualquer código.

<a id="q329-divisao-da-05"></a>

## 2026-12-14 — Q329: a 2026-12-13-05 dividida e o modo local removido antes do resto dela

- **Pergunta:** a [Q329](../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md): entregar agora o que a 05 já fez e remover o modo local antes do resto dela, que seria replanejado sem o modo local; ou manter a 05 inteira antes da 13-06 e da 14-26.
- **Citação:** "Sim gostei da recomendação".
- **Escopo:** 2026-12-13-05, a nova 2026-12-14-28, 2026-12-13-06, 2026-12-14-26 e 2026-12-14-27.
- **Validade:** até a entrega da 2026-12-14-28.
- **Efeito:**
  1. A **2026-12-13-05** termina com as tarefas 0 a 4 (trilha A) e 11 a 15 (trilha C), juntadas na branch da A, e vai a PR, CI, Code Review do #8 e merge pela ADR 0006. Os módulos da caixa e da rede entram sem efeito até a ligação. A spec e o plano dela são emendados para esse escopo no intervalo da trilha A, depois da Tarefa 4.
  2. A **2026-12-14-28** (feature) recebe o resto: tarefas 5 a 10, 16, 17 e 20 a 23, mais as telas da trilha B (commits `dcfbd5a4ff` e `ea45ca97ab` na branch `dev/2026-12-13-05-autoridade-dos-agentes-interface`), replanejadas sem o modo local depois da 14-26. As decisões de contrato já tomadas (#contratos-da-tarefa-15-da-05 e outras) valem para ela.
  3. Ordem: 05 → 13-06 → 14-26 → 14-28 → 14-27 (o inventário da 14-27 também espera a 14-26). A 12-09 segue em paralelo, na raia da distribuição.
  4. Com isso, o modo servidor fica sem a caixa obrigatória até a 14-28, o que deixa a 14-26 ser desenvolvida no Windows. Não há instalação exposta.

<a id="ligacao-minima-da-rede-na-05"></a>

## 2026-12-14 — Tarefa 15 da 2026-12-13-05 aprovada e ligação mínima da rede na 05 reduzida

- **Pergunta:** nenhuma ao usuário; ajuste do orquestrador à [Q329](#q329-divisao-da-05), dentro do plano aprovado da 05.
- **Citação:** decisão do orquestrador na revisão do commit `3968a03ec1`.
- **Escopo:** 2026-12-13-05 (escopo reduzido) e 2026-12-14-28.
- **Validade:** até o merge da 05.
- **Efeito:**
  1. A Tarefa 15 (`3968a03ec1`) está aprovada pelo orquestrador; o Code Review do #8 vem no PR da 05.
  2. Sem a ligação das tarefas 16 e 17, o gate da caixa e o do navegador recusam toda conexão no modo servidor (`no-policy` e `no-identity`), o que seria regressão em relação à `main`. A 05 reduzida ganha a **ligação mínima da rede** em `server/index.ts`, trecho das tarefas 16 e 17 já aprovado: `botBox.governNetwork({ source, personOf })` e `browserEgress.configure({ who, agentNetwork })`, com a política de `config.json` (Livre por padrão), a lista `networkAllow` do bot, o registro de destinos (`openDestinationsLog` na pasta de dados, com `prune`) e a pessoa pelo `turn-actor`. Ficam para a 2026-12-14-28: as rotas `GET`/`PUT /api/agent-network` e `GET /api/agent-network/destinations`, o `denied` para a Auditoria, `networkAllow` no fio e o resto das tarefas 16 e 17.
  3. Risco levado à 14-28: no modo Livre o registro grava uma linha por conexão e `list()` relê até 90 dias a cada página; medir e, se pesar, agregar.

<a id="q330-e-q331"></a>

## 2026-12-14 — Q330 (motor reinicia quando muda quem pede) e Q331 (escopo da 2026-12-14-21)

- **Pergunta:** (Q330) aceitar o efeito do commit `03f9a63db7` da 2026-12-13-05: a credencial do motor fica presa à pessoa que pediu o turno, e o processo do motor reinicia quando a próxima mensagem vem de outra pessoa; (Q331) incluir na 2026-12-14-21 os três textos achados pelo Code Review (`README.md:396-401`, `security/index.mdx:19`, `docs/contexts/interface-e-desktop/context.md:56`) e abrir correção própria para `troubleshooting/index.mdx:18-30` e `connected-servers.mdx:150`.
- **Citação:** "Todas as recomendações".
- **Escopo:** 2026-12-13-05, 2026-12-14-21 e a nova 2026-12-14-29.
- **Validade:** até a entrega de cada uma.
- **Efeito:** (Q330) aceito; o ledger da 05 cita esta entrada. (Q331) a 2026-12-14-21 recebe os três textos, a `main` atual na branch e um novo Code Review do #8 antes do merge pela ADR 0006; a 2026-12-14-29 fica `aberta`.

<a id="turno-com-trust-service"></a>

## 2026-12-14 — Auth do turno ainda com `trust: "service"` (achado do Code Review na Tarefa 4 da 2026-12-13-05)

- **Pergunta:** o Code Review apontou (nit) que `server/request-auth.ts:858-861` dá à rota de regra `turn`, no modo servidor, `{ kind: "loopback", scopes: SERVICE_SCOPES, trust: "service" }`, contra a ADR 0012 §2.3. O executor mostrou que essa marca é o que impede o turno de ser tratado como dono em sete pontos (`ownerOrAdmin`/`may`, `department-access`, `boat-sign-in-host`, `claude-sign-in-viewer`, `git-credential`, `place-inbox`) e em `viewerFor`. Opções: (A) marca própria do turno; (B) `kind: "turn"` novo; (C) registrar e levar adiante.
- **Citação:** decisão do orquestrador, a pedido do executor, dentro da spec da 05.
- **Escopo:** 2026-12-13-05, 2026-12-14-26 e 2026-12-14-28.
- **Validade:** até a entrega da 2026-12-14-26.
- **Efeito:** opção C. O comportamento atual já falha fechado (o turno nunca é dono). A 2026-12-14-26, que retira o loopback, a confiança `service` e `ownerOrAdmin` (Q308), define na spec a representação própria do auth do turno (um `kind` ou equivalente) e fecha o achado com teste; o ledger da 05 registra o achado como aberto com esta entrada.

<a id="planos-da-14-24-e-da-14-29"></a>

## 2026-12-14 — Planos curtos da 2026-12-14-24 e da 2026-12-14-29 aprovados

- **Pergunta:** aprovar os planos curtos das duas correções, apresentados no chat.
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-14-24 e 2026-12-14-29.
- **Validade:** até a entrega de cada uma.
- **Efeito:**
  - **2026-12-14-24** (depois do merge da 2026-12-13-05): testes vermelhos primeiro no modo servidor (loopback, rede privada e redirecionamento para eles); `server/connector-files.ts` (upload por `PUT`) e `server/email/discover.ts` (configuração automática) passam a `serverFetch(env)`; o download pelo link que o provedor devolve em `server/video-generation.ts` também; `server/mcp-public-url.ts` decide pela lista única (`isFixedBlock`); a conexão IMAP/SMTP confere o endereço resolvido antes de conectar se der sem dependência nova, senão o executor pergunta; `remote-teammates` fica fora (sai na 2026-12-14-26, Q305); modo local igual; checks rápidos, testes do que foi tocado, commit `fix(servidor)`.
  - **2026-12-14-29** (depois do merge da 2026-12-14-21): os dois trechos entram no teste de privacidade que a 14-21 estende, vermelho, reescrita só com o que vale hoje (regra da opção A), verde, lint, commit `fix(interface)`, PR e Code Review do #8.

<a id="code-review-da-tarefa-15"></a>

## 2026-12-14 — Code Review da Tarefa 15 da 2026-12-13-05: correções

- **Pergunta:** o Code Review reprovou `3968a03ec1` com dois achados: (1) `reached()` e `denied` chamam a fonte sem proteção, e uma falha de disco no registro de destinos derruba o servidor (HTTP simples da caixa) ou pendura o cliente (CONNECT e navegador); (2) no navegador, o caminho pelo computador de casa (`upstream` → `through`, `registry.ts:184`) passa antes do `admit`.
- **Citação:** decisão do orquestrador sobre o relatório do #8.
- **Escopo:** 2026-12-13-05, trilha C.
- **Validade:** até o merge da 05.
- **Efeito:**
  1. `checkAgentConnection` protege `record` e `denied` com try/catch: falha do registro nunca derruba nem pendura a conexão (a conexão já decidida segue); teste com uma fonte que lança, nos dois gates.
  2. No modo servidor, o gate do navegador não oferece o `upstream` pelo computador de casa: mesma regra do gate da caixa, onde os conectores ficam desligados no modo servidor; o empréstimo sai na 2026-12-14-26 (Q305). Teste: no modo servidor, um site de `opensFromHome` passa pelo `admit` e não pelo `through`.
  3. As referências a "tasks 16 and 17" nos comentários novos passam a citar a 2026-12-14-28 (e a ligação mínima da 05). As linhas empacotadas e o teste de "as abertas terminam sozinhas" ficam como nits não obrigatórios.

<a id="14-26-q332-a-q336"></a>

## 2026-12-14 — 2026-12-14-26, rodada Q332 a Q336 (depois dos mapas de remoção)

- **Pergunta:** (Q332) um segundo Code Review; (Q333) o `compose.yaml` da raiz e o `deploy/local/`; (Q334) as telas que importam módulos do desktop que saem; (Q335) a janela sem desktop entre o passo 4 e o 6a; (Q336) a ordem com a 2026-12-12-09.
- **Citação:** "Q332 não precisa / restante todas opções recomendadas".
- **Escopo:** 2026-12-14-26 e 2026-12-12-09.
- **Validade:** até a entrega da 2026-12-14-26.
- **Efeito:** registrado no [grilling](../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md). Sem segundo Code Review. Saem no passo 5 o `compose.yaml` da raiz e o `deploy/local/`. As telas que importam o que sai do desktop saem no 6a. A ordem dos passos passa a ser 1, 2, 3, 4 (em 4a e 4b), 6a, 5, 6b e 7, sem release entre o 4 e o 6a. A 12-09 tem prioridade em `deploy/`; o passo 5 e o 6b esperam as tarefas dela.

<a id="spec-da-14-26-aprovada"></a>

## 2026-12-14 — Spec da 2026-12-14-26 aprovada e ADR 0016 aceita

- **Pergunta:** aprovar a [spec](../contexts/servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) da retirada do modo local, com a ADR 0016 aceita junto.
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-14-26.
- **Validade:** até a entrega.
- **Efeito:** a ADR 0016 passa a `accepted`. O plano é escrito a partir da spec; os inventários, o experimento da Q313 e os mapas de remoção ficam em `.superpowers/sdd/2026-12-14-26-retirar-modo-local/`, como insumo citado pelo plano. A execução segue a ordem da Q329: depois do merge da 2026-12-13-05 e da 2026-12-13-06.

<a id="plano-da-14-26-aprovado"></a>

## 2026-12-14 — Plano da 2026-12-14-26 aprovado

- **Pergunta:** aprovar o [plano](../contexts/servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md) da retirada do modo local.
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-14-26.
- **Validade:** até a entrega.
- **Efeito:** a execução começa depois do merge da 2026-12-13-05 e da 2026-12-13-06, na ordem 1 (com o 2 em paralelo), 3, 4a, 4b, 6a, 5, 6b e 7; os mockups do 6b voltam ao usuário antes do código.

<a id="q337-passo-2-em-paralelo"></a>

## 2026-12-14 — Q337: passo 2 da 2026-12-14-26 em paralelo com a 2026-12-13-06

- **Pergunta:** começar o passo 2 da 2026-12-14-26 (fixture no modo servidor e `pnpm dev` logado) logo depois do merge da 2026-12-13-05, em paralelo com a 2026-12-13-06, adiando o começo da 2026-12-12-09 para o fim do passo 2; e três frentes só de leitura: Code Review antecipado dos commits da 05 (#8), impacto da ADR 0016, da Q333 e da Q336 no plano da 2026-12-12-09 (#3) e triagem das observações do experimento da Q313 (#5).
- **Citação:** "Pronto, tem meu ok".
- **Escopo:** 2026-12-14-26, 2026-12-13-06, 2026-12-12-09 e 2026-12-13-05.
- **Validade:** até a entrega da 2026-12-14-26.
- **Efeito:** registrado no [grilling da 14-26](../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md). Depois do merge da 05, as vagas de teste vão às duas trilhas da 13-06 e ao passo 2 da 14-26 (a 14-24 entra na primeira vaga livre); a 12-09 começa ao fim do passo 2.

<a id="triagem-das-observacoes-q313"></a>

## 2026-12-14 — Triagem das observações do experimento da Q313

- **Pergunta:** nenhuma ao usuário; triagem só de leitura pedida pelo orquestrador com o ok da Q337 (relatório em scratch local, fora do Git pelo AGENTS.md: `.superpowers/sdd/2026-12-14-26-retirar-modo-local/triagem-observacoes-q313.md`).
- **Citação:** decisão do orquestrador sobre a triagem.
- **Escopo:** 2026-12-14-30 (nova) e 2026-12-14-26.
- **Validade:** até a entrega da 2026-12-14-30.
- **Efeito:**
  1. **(a)** O bot da pessoa na barra lateral do dono e o 404 ao escrever são o esperado (ADR 0011 §3.1 e §3.3); o defeito é a interface oferecer composer e “Nova conversa” a quem não lê as conversas, contra `DESIGN.md:548`. Registrada a correção **2026-12-14-30** (`aberta`); o plano curto decide se o contrato do bot muda (nesse caso, vira ajuste) e vem ao usuário. Executa depois da 2026-12-14-26, que muda `src/` no passo 7.
  2. **(b)** As leituras repetidas de `/api/auth/session` são releituras por evento, iguais às do modo local; sem regra que as limite, não é defeito.
  3. **(c)** A chamada a `/api/auth/cli-login` (rota `off`) não tem efeito visível; o passo 7.3 da 2026-12-14-26 retira a tela e a rota.

<a id="insumos-da-14-26-sao-scratch"></a>

## 2026-12-14 — Correção: os insumos da 2026-12-14-26 são scratch local

- **Pergunta:** nenhuma; correção do orquestrador.
- **Citação:** AGENTS.md: em `.superpowers/sdd/<mudança>/` versionam-se só `grilling.md`, `ledger.md` e `report.md`; o resto é scratch.
- **Escopo:** 2026-12-14-26.
- **Validade:** até a entrega.
- **Efeito:** o commit `ae609da7b2` e a entrada [#spec-da-14-26-aprovada](#spec-da-14-26-aprovada) diziam que os inventários, o experimento da Q313 e os mapas de remoção estavam guardados junto do grilling; eles não foram versionados (o `.gitignore` da pasta os recusa, como deve). Ficam como scratch local em `.superpowers/sdd/2026-12-14-26-retirar-modo-local/`, legíveis por todo executor desta máquina; o plano passa a citá-los por esse caminho. O que deles o plano usa como decisão já está na spec e no plano; o resto é localização de arquivos e linhas, que o executor confere com `git grep`.

<a id="plano-da-14-31"></a>

## 2026-12-14 — Correção 2026-12-14-31 registrada, com plano curto aprovado

- **Pergunta:** registrar a correção do texto de `apps/docs/content/docs/self-hosting/index.mdx` (l. 62 e 64), achada pelo Code Review do PR #49, com o plano curto: estender `PRIVACY_PASSAGES` ao trecho, ver o vermelho, reescrever as duas linhas com o que vale hoje (coerente com `docs/analytics.md`), gate, PR e Code Review.
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-14-31.
- **Validade:** até a entrega.
- **Efeito:** a 14-31 fica `aberta` e começa depois do merge da 2026-12-14-29, com o #6. As menções ao @devs em documentos internos (`docs/design/self-hosted-design.md:209`, `docs/verification/browser-live.md:142`) e em comentários de código ficam só como nota; a 2026-12-14-26 revê esses documentos no passo 7.

<a id="q338-a-q348"></a>

## 2026-12-14 — Q338 a Q348: VM de teste, ordem com a 12-09 e dúvidas do inventário da 13-06

- **Pergunta:** Q338 a Q340 (release de teste por verificação na VM, destino de “Baixar o app” no 6b.5, passo 4a.8 depois do merge da 2026-12-12-09) e Q341 a Q348 (as oito dúvidas do inventário da 2026-12-13-06).
- **Citação:** "Todas recordações" (todas as recomendações).
- **Escopo:** 2026-12-14-26, 2026-12-12-09 e 2026-12-13-06.
- **Validade:** até a entrega de cada uma.
- **Efeito:** Q338 a Q340 no [grilling da 14-26](../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md); Q341 a Q348 no grilling da 13-06 (branch `dev/2026-12-13-06-retirar-cloud`). O orquestrador emenda o plano da 12-09 (emendas do levantamento de impacto e a tarefa “VM de teste”), o plano da 14-26 (Podman no `update.sh` no passo 5.2, `importExistingPeople` no 4a.8, `DMZ_MODE=server` ignorado no 4b.1, Q340) e o plano da 13-06 (correções do inventário e Q341 a Q348). As tarefas de remoção da 13-06 seguem depois do merge da 2026-12-13-05.

<a id="plano-da-14-32"></a>

## 2026-12-14 — Correção 2026-12-14-32 registrada, com plano curto aprovado

- **Pergunta:** registrar a correção dos dois achados do Code Review do PR #51, com o plano curto: reescrever a linha dos avisos em `apps/docs/content/docs/security/index.mdx:18` com o que vale hoje (esta versão não baixa avisos); completar a lista “What is still third party” de `self-hosting/index.mdx` com os hosts de `docs/analytics.md`; ver se o teste `analytics-docs` pode afirmar a coerência com a tabela de hosts (vermelho e verde) ou registrar por que não; gate, PR e Code Review do #8; executa o #6.
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-14-32.
- **Validade:** até a entrega.
- **Efeito:** a 14-32 fica `aberta` e começa já. As outras linhas de `security/index.mdx` (celular, computador local, backends do Cloud) ficam para a 2026-12-13-06 e o passo 7 da 2026-12-14-26.

<a id="job-bot-box-da-05"></a>

## 2026-12-14 — Testes da caixa que o job novo da 05 expôs

- **Pergunta:** o job `bot-box` (novo na 2026-12-13-05) roda pela primeira vez com caixa real duas suítes vindas do OpenMausBot que nunca rodaram no CI e falham: `tool-caches.linux.test.ts` (a pasta `workspaces/bot-a` que o plano monta não existe no teste) e `self-check.linux.test.ts` (o teste espera que a mutação `share-net` reprove `host-loopback-unreachable` e `no-direct-internet`, mas `self-check.ts:132` desliga essas duas checagens quando a mutação é `share-net`). O executor recomendou ajustar só os testes; no segundo caso, o ajuste faria a mutação esperar nada.
- **Citação:** decisão do orquestrador.
- **Escopo:** 2026-12-13-05.
- **Validade:** até a entrega.
- **Efeito:**
  1. `tool-caches`: o teste cria a pasta (só teste).
  2. `self-check`: não se enfraquece o teste. A mutação existe para provar que cada checagem consegue reprovar uma caixa fraca; esperar nada deixaria sem prova as duas checagens de rede isolada. Corrige-se o `self-check`: as duas checagens rodam sempre (`isolatedNet` deixa de depender da mutação, que só existe em teste; a partida real já roda com rede isolada), e o comentário contraditório do teste sai. Se o CI mostrar que a rede compartilhada quebra outras checagens, o executor para e a escolha volta ao usuário.
  3. Desvio aceito, registrado no ledger da 05.

<a id="q349-e-q350"></a>

## 2026-12-15 — Q349 e Q350: mutação de rede compartilhada e correção 2026-12-14-33

- **Pergunta:** Q349: com as duas checagens de rede isolada rodando sempre ([#job-bot-box-da-05](#job-bot-box-da-05)), a mutação `share-net` as reprova, e reprova também `harness-other-refused`, `egress-loopback-refused`, `egress-metadata-refused` e `egress-private-refused`, porque a caixa perde as próprias pontes. (A) o teste espera as seis; (B) o probe pula as checagens dos gates na mutação. Q350: registrar a correção 2026-12-14-33 (linha do GitHub em `docs/analytics.md` e `self-hosting/index.mdx:63` contra `UPDATE_SOURCE` `none`; `api.github.com` na importação de skills), com plano curto: alinhar as duas páginas, teste vermelho e verde se couber amarrar o texto a `UPDATE_SOURCE` (senão, motivo no PR), gate, PR e Code Review do #8; executa o #6.
- **Citação:** "Prossiga com as recomendações".
- **Escopo:** 2026-12-13-05 e 2026-12-14-33.
- **Validade:** até a entrega de cada uma.
- **Efeito:** Q349 (A): em `self-check.linux.test.ts`, a expectativa de `share-net` passa a listar as seis, com um comentário que diz por que as quatro dos gates reprovam; nada deixa de ser checado; desvio registrado no ledger da 05. Q350: a 14-33 fica `aberta` e começa já, com o #6. Uma mudança que religar as atualizações atualiza essas páginas junto.

<a id="q353-trilha-da-14-30"></a>

## 2026-12-15 — Q353: a 2026-12-14-30 vira feature

- **Pergunta:** a proposta do executor ([scratch local](../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/proposta-2026-12-14-30.md), fora do Git) recomenda acrescentar ao contrato do bot um sinal opcional (`settingsOnly`) para quem gerencia sem ler as conversas, em vez de mudar `yourAccess`, que também alimenta os portões do servidor. Isso toca `shared/` e expõe à interface um dado do servidor. Trilha: (A) feature; (B) ajuste; (C) correção sem mexer no contrato, com a regra duplicada no cliente.
- **Citação:** "Opção recomendada".
- **Escopo:** 2026-12-14-30.
- **Validade:** até a entrega.
- **Efeito:** a 2026-12-14-30 passa a feature, com a opção B da proposta como ponto de partida. Grilling curto, spec e plano em arquivo quando a 2026-12-14-26 chegar ao passo 7; a conferência do executor sobre tarefas e rotinas criadas por quem gerencia sem ler entra no mesmo grilling, salvo se mostrar divergência do prometido, que vira correção à parte.

<a id="q351-a-q358"></a>

## 2026-12-15 — Q351, Q352 e Q354 a Q358: permissões do 4b.4 e ordem da 14-28

- **Pergunta:** Q351 e Q352 (resumo da manhã e login do GitHub do servidor com `server.manage`), da tabela do 4b.4; Q354 a Q358, do insumo para replanejar a 2026-12-14-28 (Tarefa 7 da 05 no 4b.4; retirar “age como o dono”; trilhas A e C da 14-28 depois do 4b; assinaturas recusadas até a 14-27; verificação da 14-28 na VM da 12-09).
- **Citação:** "Todas recomendações".
- **Escopo:** 2026-12-14-26 e 2026-12-14-28.
- **Validade:** até a entrega de cada uma.
- **Efeito:** respostas no [grilling da 14-26](../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md). O plano da 14-26 ganha no 4b.4 as permissões, a Tarefa 7 da 05 e a retirada de “age como o dono”, e no 4a.8 `share-computer.ts` e `lan-share.ts`; a catraca `admin` espera a segunda passada da tabela. A ADR 0016 §4.3 registra o começo das trilhas A e C da 14-28 depois do 4b (Q356). O plano da 14-28 é escrito pelo orquestrador com o insumo do executor antes do merge do 4b.

<a id="plano-da-14-34"></a>

## 2026-12-15 — Correção 2026-12-14-34 registrada, com plano curto aprovado

- **Pergunta:** registrar a correção do achado da conferência do executor ([scratch local](../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/conferencia-4.5-2026-12-14-30.md), fora do Git), com o plano curto: testes vermelhos primeiro no e2e por pessoa (quem gerencia sem ler recebe 404 em `POST /api/bots/:id/tasks` e em `POST /api/groups` com o bot); o servidor recusa com o mesmo 404 das mensagens, pela mesma regra de leitura, sem contrato nem interface novos; gate, PR e Code Review do #8.
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-14-34 e 2026-12-13-10.
- **Validade:** até a entrega da 2026-12-14-34.
- **Efeito:** a 14-34 fica `aberta` e começa depois do merge da 2026-12-13-05, na primeira vaga de teste. A rotina apontada para um bot que quem a cria não lê não tem promessa escrita: é insumo da 2026-12-13-10 (quem cria rotina). A 2026-12-14-30 (feature) esconde na interface o que esta correção recusa no servidor.

<a id="q359-e-q360"></a>

## 2026-12-15 — Q359 e Q360: últimas permissões do 4b.4

- **Pergunta:** da segunda passada da tabela do 4b.4: Q359, quem muda um app salvo por outra pessoa; Q360, quem aprova o cartão de configuração de equipe (a Q119 da 05 tinha posto `connectors.manage`, mas o cartão atualiza e apaga bots).
- **Citação:** "Todas recomendações".
- **Escopo:** 2026-12-14-26 e 2026-12-14-28.
- **Validade:** até a entrega da 2026-12-14-26.
- **Efeito:** Q359 `bots.manage`; Q360 `bots.manage`, e também `bots.trust` nos campos de confiança, com o cartão de MCP em `connectors.manage`. Decisões do orquestrador no mesmo plano: o campo `scopes` fica no fio, calculado das permissões, até o passo 7.3, que o tira junto com os leitores do cliente; `token create` é reescrito no passo 5.1 sobre `POST /api/identity/me/tokens`. O plano da 2026-12-14-28 registra que a Q119 mudou no cartão de equipe.

<a id="14-27-q361-a-q369"></a>

## 2026-12-15 — 14-27: Q361 a Q369, primeira rodada do grilling

- **Pergunta:** primeira rodada do grilling da 2026-12-14-27 (escopo, credencial a cada requisição, quem renova, Qwen/Hermes/Kimi/ACP, modelo interno, modelo reserva, uma conta por instância, onde a credencial fica, termos de uso).
- **Citação:** "Todas recomendações".
- **Escopo:** 2026-12-14-27.
- **Validade:** até a entrega.
- **Efeito:** respostas no [grilling da 14-27](../../.superpowers/sdd/2026-12-14-27-assinaturas-no-broker/grilling.md). Segunda rodada (Q370 a Q374, "Todas recomendações"): login do Claude por `claude setup-token`; login do ChatGPT decidido por experimento; três experimentos com conta real aprovados em princípio, na VM de teste; Grok Build condicionado ao experimento; verificação com falsos no CI.

<a id="q375-a-q377"></a>

## 2026-12-15 — Q375 a Q377: PRs e `local-inject` da 14-28; correção 2026-12-14-35

- **Pergunta:** Q375, dois PRs na 2026-12-14-28 (P1 trilhas A e C, P2 telas, documentos e fechamento); Q376, retirar `server/drivers/local-inject.ts` na trilha C em vez de desligá-lo por constante; Q377, registrar a correção 2026-12-14-35 com a varredura da documentação do usuário (scratch local `.superpowers/sdd/2026-12-14-26-retirar-modo-local/varredura-documentacao.md`), com o plano curto: estender `PRIVACY_PASSAGES` e `analytics-docs` aos trechos que eles travam, vermelho, reescrita com o que o código faz, tabela de hosts do `analytics.md` completa, gate, PR e Code Review do #8; executa o #9 depois do merge da 2026-12-14-33.
- **Citação:** "Sim".
- **Escopo:** 2026-12-14-28, 2026-12-14-35 e 2026-12-12-09.
- **Validade:** até a entrega de cada uma.
- **Efeito:** o plano da 14-28 registra Q375 e Q376 em “Decisões da revisão” e vai ao usuário para aprovação. A 14-35 fica `aberta`. Os achados de `deploy-vps.mdx` (canal stable, lista de releases, `--email`) são insumo da Tarefa 9 da 2026-12-12-09.

<a id="mapa-de-conflitos-13-06-e-passo-2"></a>

## 2026-12-15 — Mapa de conflitos entre a 13-06 e o passo 2 da 14-26

- **Pergunta:** nenhuma ao usuário; leitura aprovada pelo usuário (scratch local `.superpowers/sdd/2026-12-14-26-retirar-modo-local/mapa-conflitos-1306-x-passo2.md`).
- **Citação:** decisão do orquestrador.
- **Escopo:** 2026-12-13-06, 2026-12-14-26 e 2026-12-14-17.
- **Validade:** até a entrega da 13-06 e do passo 2.
- **Efeito:**
  1. A linha da 13-06 e a Tarefa 0 dela deixam de pedir a 2026-12-14-02, e a linha da 14-17 deixa de dizer “antes da 13-06”: a Q301 pôs a ordem 05 → 13-06 → 14-26 e só depois a 14-02. Era divergência documental que travaria a Tarefa 0.
  2. Divisão de arquivos: fixture, `scripts/control-dmz*` e `preview-fixture.ts` são do passo 2; a 13-06 não cria teste novo que suba servidor.
  3. Passo 2: `mcp-server.ts` não cresce (teto da catraca); `fixture-mode-ratchet` não conta `cloud-home.test.ts`; o terceiro piloto da 2.7 passa a um e2e por `launchRestartableServer`, porque não há teste por `useIndexServer` fora do lote L1.
  4. 13-06: a Tarefa 11 leva também quatro receitas de verificação que citam arquivos removidos; a Tarefa 12 espera o merge do passo 2 e não roda junto com a verificação real da 2.5.

<a id="plano-da-14-28-aprovado"></a>

## 2026-12-15 — Plano da 14-28 aprovado e nova execução dos jobs que falharam na 05

- **Pergunta:** aprovar o [plano da 2026-12-14-28](../contexts/provedores-e-ferramentas/plans/2026-12-15-resto-da-autoridade-dos-agentes.md) (commit `06fb0e7ff9`), e pedir a nova execução só dos jobs que falharam na execução `49452300177` do PR #50 da 2026-12-13-05 (vermelho único em `server/cloud-browser/cloud-browser.test.ts`, teste de prazo do Cloud, classificado como instável e anterior à mudança).
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-14-28 e 2026-12-13-05.
- **Validade:** o plano até a entrega da 14-28; a nova execução só para essa execução.
- **Efeito:** o plano da 14-28 está aprovado como escrito; as trilhas A e C começam depois do merge do 4b da 2026-12-14-26 (Q356). O #2 roda `gh run rerun 49452300177 --failed`. Se o teste falhar de novo, ele para e reporta; o teste sai com a 2026-12-13-06, e nenhuma correção própria é aberta para ele.

<a id="spec-da-14-27-aprovada"></a>

## 2026-12-15 — Spec e ADR 0017 da 14-27 aprovadas (Q378 a Q380)

- **Pergunta:** aprovar a [spec](../contexts/provedores-e-ferramentas/specs/2026-12-15-assinaturas-no-broker.md) e a [ADR 0017](../architecture/decisions/0017-assinaturas-pelo-broker.md) da 2026-12-14-27, com Q378 (Bedrock por chave entra; perfil, SSO e Vertex recusados), Q379 (plano C do ChatGPT pelo CLI na máquina do Owner, sem canal novo) e Q380 (falha do experimento do Claude deixa a assinatura do Claude fora e volta ao usuário).
- **Citação:** "Todas recomendações".
- **Escopo:** 2026-12-14-27.
- **Validade:** até a entrega.
- **Efeito:** spec aprovada e ADR 0017 `accepted`. O plano é escrito depois do experimento E1 (login do ChatGPT), que roda na VM de teste da 2026-12-12-09 com a conta do usuário, depois de ele confirmar a conta.

<a id="tres-executores-com-testes"></a>

## 2026-12-15 — Até três executores rodando testes ao mesmo tempo

- **Pergunta:** a fila de execução estava presa às duas vagas de teste (a regra de memória da máquina de [#paralelo-da-05](#paralelo-da-05)); o usuário decidiu subir o limite.
- **Citação:** "Vamos aumentar o limite para 3".
- **Escopo:** todas as mudanças em execução e as próximas.
- **Validade:** até nova decisão do usuário.
- **Efeito:** no máximo três executores rodando testes ao mesmo tempo, cada um com `--maxWorkers=2` e um servidor por vez. Os planos da 2026-12-14-26 e da 2026-12-14-28 passam a dizer três; a divisão do passo 3b da 14-26 em dois lotes não muda.

<a id="plano-da-15-01"></a>

## 2026-12-15 — Plano curto da 2026-12-15-01 aprovado: fila de merge no fluxo, nova execução automática e dois revisores

- **Pergunta:** a fila de merge do GitHub só existe em repositório de organização, e o DmzBot é de conta pessoal; aprovar a trilha `ajuste` e o plano curto: (A) a aprovação do Code Review vale para o diff da mudança (`git diff origin/main...HEAD`) e sobrevive a um merge da `main` sem resolução manual (`git show --remerge-diff` vazio), que só pede o CI verde de novo; outro commit, ou merge com resolução manual, volta ao mesmo revisor, só no que mudou; o orquestrador mantém a fila dos PRs aprovados e faz um merge por vez; a ADR 0006 passa a exigir o APROVADO de um agente de Code Review válido para o diff atual; (B) com o CI vermelho só em testes que a mudança não toca (nem o arquivo de teste nem o módulo que ele cobre), o agente roda `gh run rerun <id> --failed` uma vez, sem pedido, e registra no PR; o mesmo teste falhando de novo para e vai ao orquestrador, e a entrada em `ci-retry-list.json` é uma correção à parte, só de teste; teste tocado pela mudança nunca é re-executado; disparar workflow novo continua a pedido; (C) dois agentes de Code Review (#8 e #10), em alternância, com a nova revisão no mesmo revisor. Arquivos: ADR 0006, `AGENTS.md`, `docs/changes/pull-requests.md`, `docs/ci.md` e esta entrada; um PR só de documentação, com as regras novas valendo a partir do merge dele; o item C vale já.
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-15-01; o item C, todas as mudanças em execução.
- **Validade:** até a entrega da 2026-12-15-01; depois, o que ela escrever na ADR 0006 e no `AGENTS.md`.
- **Efeito:** a 15-01 fica `em andamento` e vai ao #6 depois do merge da 2026-12-14-33. Até o merge dela, valem as regras de hoje: commit novo invalida a aprovação, e re-executar workflow é a pedido. Distribuição inicial do Code Review: #10 com o passo 1 da 2026-12-14-26 e a 2026-12-14-24; #8 com a 2026-12-14-33 e a 2026-12-13-06.

<a id="d-t2a-da-13-06"></a>

## 2026-12-15 — D-T2a da 2026-12-13-06: a lista de tokens de `cloud-secrets.ts` fica

- **Pergunta:** o inventário da 13-06 (ledger, §2.1) marca `server/cloud-secrets.ts` e `server/cloud-secrets-boot.ts` como "sai" na Tarefa 2, mas `server/index.ts:731-732` sempre usa `CLOUD_HOME_SECRET_KEYS` para tirar do `process.env` os tokens dos serviços incluídos (`INCLUDED_TOKEN_ENV`, entre eles o do Boat, que fica), protegendo os processos filhos. (A) `cloud-secrets.ts` fica parcial, só com a lista e a limpeza do ambiente; saem o ramo do descritor (`takeCloudSecrets`, `CLOUD_SECRETS_FD_ENV`) e `cloud-secrets-boot.ts`; (B) a lista vai para `included-services.ts`; (C) adiar para a Tarefa 4 ou 7.
- **Citação:** "Fica só a lista (Recomendado)".
- **Escopo:** 2026-12-13-06, Tarefa 2.
- **Validade:** até a entrega da 13-06.
- **Efeito:** opção A, sem renomear nada: na Tarefa 2 saem o ramo do descritor e `cloud-secrets-boot.ts` (`CLOUD_ENV` passa a ser o `process.env`), e `cloud-secrets.ts` fica com `CLOUD_HOME_SECRET_KEYS` e o que a limpeza do ambiente ainda usa; o quadro do ledger da 13-06 é corrigido para "fica (parcial)". Os testes de módulos da Tarefa 4 que importam `cloud-home-start.ts` e `cloud-clock-keeper.ts` perdem só esses casos e imports no mesmo commit, sem apagar arquivo de teste.

<a id="caminhos-locais-15-02"></a>

## 2026-12-15 — Correção 2026-12-15-02: caminhos da máquina fora dos documentos, com novo CI do PR #54

- **Pergunta:** o PR #54 (passo 1 da 2026-12-14-26, só documentação) ficou vermelho só por estouro de tempo em `server/bot-link/link.test.ts`, que a branch não toca, e carrega da `main` local documentos do orquestrador com caminhos absolutos da máquina do mantenedor, num repositório público. (A) limpar os caminhos e fazer novo push, que roda o CI inteiro sem nova execução; (B) só re-executar o shard 4; (C) os dois, com a limpeza depois.
- **Citação:** "Limpar caminhos e novo push (Recomendado)".
- **Escopo:** 2026-12-15-02 e o PR #54 da 2026-12-14-26.
- **Validade:** até o merge do PR #54.
- **Efeito:** os caminhos absolutos viram caminhos relativos ao checkout (scratch local `.superpowers/sdd/...`), sem mudar o que os documentos dizem; os arquivos de código que usam caminhos sintéticos (`C:/Users/Maus`, `Ada`, `someone`) ficam. A branch do PR #54 traz a `main` local e faz um push; a falha do shard 4 não ganha nova execução. O que já foi publicado continua no histórico do Git.

<a id="quadro-dos-bots-na-t3"></a>

## 2026-12-15 — 13-06, Tarefa 3: o lado dos bots do quadro do Team sai junto (Q348)

- **Pergunta:** o inventário não listava o lado dos bots do quadro que a Q348 tirou (`drivers/agents-board-tools.ts` com `board_add`, `board_list` e `board_update`, a flag `board` do catálogo dos agentes e `DMZ_TEAM_BOARD`), sempre desligado hoje (`board: Boolean(CLOUD_TEAM)`) e chamando rotas internas que saem na mesma tarefa. (A) sai na Tarefa 3; (B) fica morto até outra tarefa.
- **Citação:** "Sai junto na T3 (Recomendado)".
- **Escopo:** 2026-12-13-06, Tarefa 3.
- **Validade:** até a entrega da 13-06.
- **Efeito:** sai na Tarefa 3; os testes de agentes que ligam `DMZ_TEAM_BOARD` perdem só os casos e a flag do quadro, sem apagar arquivo de teste. Decisões de ordem do orquestrador, dentro do plano: o que um arquivo da Tarefa 4 importa fica até a Tarefa 4; `memoryLayerRecords` passa para `host/delete-leftovers.ts`; `remoteAccessPaths(team)` mantém o parâmetro até a Tarefa 7; `host/team-routines.ts` perde só o `satisfies` do tipo que sai.

<a id="verificadas-em-lote-15-12"></a>

## 2026-12-15 — 61 mudanças marcadas como verificadas em lote e recomendações da limpeza de disco

- **Pergunta:** o disco da máquina encheu; o `clean-branches` só apaga branch e worktree de mudança `verificada`, e o levantamento só de leitura (scratch local) deixou pendentes: marcar as entregues como verificadas; registrar a correção dos testes que deixam pastas temporárias; e o destino do que o script não apaga (`release/` da 2026-12-13-02, `apps/docs/.next` em três worktrees, um arquivo ignorado da 2026-12-13-04, as branches `13-05-caixa`, `13-05-interface` e `14-26-experimento`, outros stores do pnpm e o remoto `upstream`).
- **Citação:** "Pode marcar todas como verificada e todas recomendadas".
- **Escopo:** as 61 mudanças `entregue` do registro em 2026-12-15 (de 2026-12-09-01 a 2026-12-14-33) e as recomendações abaixo.
- **Validade:** só para essas mudanças e esta limpeza.
- **Efeito:**
  1. As 61 passam a `verificada` por delegação do usuário, **sem teste no ambiente funcional**: dispensa de teste não é teste aprovado (AGENTS.md). O `clean-branches` lê o registro da `origin/main`, então a marcação vale depois do próximo merge de PR que leve esta entrada.
  2. Registrada a correção 2026-12-15-03 (testes que deixam pastas temporárias), `aberta`.
  3. Recomendações do orquestrador, valendo como aprovadas: sai a branch e o worktree `13-05-caixa` (todos os commits já estão na `main` pelo PR #50; confere-se com `git merge-base --is-ancestor` antes); saem as pastas de build `apps/docs/.next` e `apps/docs/next-env.d.ts` dos worktrees da 14-04, 14-07 e 14-09 (recriáveis), para o script poder limpá-los; o arquivo ignorado `orquestracao.md` da 2026-12-13-04 é copiado para o scratch do checkout principal antes. **Ficam:** `release/` da 2026-12-13-02 (o `.zip` não está publicado e não é recriável igual); `13-05-interface` (a trilha B da 05, que a 2026-12-14-28 usa); `14-26-experimento` (o molde do passo 2.5 da 2026-12-14-26); os stores de outras versões do pnpm (outros projetos) e o remoto `upstream` (referência da ADR 0013).

<a id="fec0-na-14-24"></a>

## 2026-12-15 — 14-24: o site-local `fec0::/10` entra na lista única (achado do Code Review do PR #55)

- **Pergunta:** o Code Review (#10) do PR #55 achou que a lista única de endereços bloqueados (`electron/egress-addresses.mjs`, da 2026-12-13-05) não fecha o site-local IPv6 `fec0::/10` (RFC 3879, obsoleto mas configurável; o Windows usa `fec0:0:0:ffff::1-3` como DNS): com a 14-24, `mcp-public-url` passa a aceitá-lo como público, e o `safeFetch`, os gates da caixa e do navegador e o guard do e-mail já o deixavam passar. (A) pôr `fec0::/10` em `PRIVATE`, com casos vermelhos, na própria 14-24; (B) aceitar o risco e abrir correção à parte.
- **Citação:** decisão do orquestrador, dentro do escopo da 14-24 (a busca recusa a rede privada pela lista única); só endurece a regra.
- **Escopo:** 2026-12-14-24.
- **Validade:** até a entrega da 14-24.
- **Efeito:** opção A: um commit na 14-24 põe `fec0::/10` em `PRIVATE`, com um caso vermelho em `mcp-public-url.test.ts` e outro no teste da lista; o corpo do PR deixa de dizer que nada do que passa a contar como público alcança a máquina ou a rede local e lista as faixas que passam a públicas (inclusive `2001::/23` fora do Teredo e `100::/64`). O commit volta ao mesmo revisor, só no que mudou.

<a id="levantamentos-15-12"></a>

## 2026-12-15 — Levantamentos só de leitura da 2026-12-15-03, da 2026-12-13-13 e da 2026-12-14-23

- **Pergunta:** com as vagas de teste tomadas e as demais mudanças presas à 2026-12-13-06, à 2026-12-14-26 ou à 2026-12-14-28, que planejamento só de leitura adiantar com os executores livres: o plano curto da 15-03, o preparo do grilling da 13-13, o preparo da spec da 14-23 e o registro de três achados dos revisores.
- **Citação:** "15-03: plano curto,13-13: preparar grilling,14-23: preparar spec".
- **Escopo:** 2026-12-15-03, 2026-12-13-13 e 2026-12-14-23.
- **Validade:** até cada levantamento voltar ao orquestrador.
- **Efeito:** três levantamentos só de leitura na `origin/main` (`6e7a90baf3`), sem worktree, commit, vitest ou vaga de teste, com o resultado em scratch local. O plano curto da 15-03 e as perguntas do grilling da 13-13 voltam ao usuário; a spec da 14-23 só começa com o grilling dela. Os três achados dos revisores não foram registrados.

<a id="plano-da-15-03"></a>

## 2026-12-15 — Plano curto da 2026-12-15-03, limpeza dos worktrees da 12-08 e da 12-19 e três achados registrados

- **Pergunta:** (1) o plano curto da 15-03, do levantamento só de leitura ([#levantamentos-15-12](#levantamentos-15-12), `origin/main` `6e7a90baf3`), com as decisões Q1 a Q7: só a correção central; apagar só `dv-*`; vitest e evals; a falha de remoção só avisa; `claude-sign-in.ts` fora; executar já; catraca contra `mkdtemp` adiada; (2) o worktree da 2026-12-12-08, com alteração não commitada, e o da 2026-12-12-19, com mídia só local; (3) três achados dos revisores, a registrar como correção.
- **Citação:** "Todas recomendações".
- **Escopo:** 2026-12-15-03, 2026-12-15-04, 2026-12-15-05 e 2026-12-15-06; os worktrees da 2026-12-12-08 e da 2026-12-12-19.
- **Validade:** até a entrega de cada uma.
- **Efeito:**
  - **Fatos:** `server/testing/setup.ts:14,63-66` cria e remove uma casa por arquivo (funciona); além dela, 1.095 testes, 23 helpers e o código de produto criam pastas direto no `tmpdir()` do sistema (1.972 chamadas de `mkdtemp`, 1.302 arquivos, 1.650 prefixos), 118 arquivos com helper próprio, ~220 arquivos com menos remoções que criações (80 sem nenhuma), 34 chamadas de `removeTempDir` sem `await` (`server/bot-link/link.test.ts:240`) e `removeTempDir` que desiste só no stderr (`server/testing/cleanup.ts:64`). O `afterAll` não roda quando a execução é morta; no Windows, banco e cwd presos (`bot-link-*` fica só com `runtime.db`) impedem a remoção dentro do processo. `vite.config.ts:80-105` não tem `globalSetup` nem `test.env`.
  - **Mudança:** (1) raiz por execução: `test.env` de `vite.config.ts` e de `evals/vitest.config.ts` põe `TEMP`, `TMP` e `TMPDIR` numa pasta curta e própria dentro do que já valia (`dv-<pid>` sob o `TMPDIR`/`TEMP` do ambiente); (2) `globalSetup` novo (`server/testing/global-setup.ts`): cria a raiz, varre raízes de pid morto, e no `teardown` imprime o relatório do que os testes deixaram (contagem e MB por prefixo, até 10 linhas) e remove a raiz com retentativa, só avisando se um órfão a segura; (3) `setup.ts` e os arquivos de teste não mudam; (4) nada é apagado fora da raiz `dv-*`; as pastas antigas da temporária continuam como estão (limpeza única à parte, a pedido).
  - **Testes vermelhos:** (a) unidade do `global-setup` com pasta base temporária própria: cria a raiz com o pid; a varredura apaga a de pid morto e mantém a de pid vivo e a que não é `dv-*`; o `teardown` apaga a raiz mesmo com um arquivo preso que é solto depois; o relatório lista os prefixos; (b) um teste que roda no vitest e falha hoje: `tmpdir()`, `process.env.TEMP`, `TMP` e `TMPDIR` e `dmz-test-home-*` estão dentro da raiz da execução, e um filho com `env: process.env` enxerga o mesmo; (c) o caso de `TMPDIR` já definido (como em `ci.yml:206-209`): a raiz nasce dentro dele.
  - **Verificação:** os dois testes novos, mais `bot-link/link.test.ts`, `host/team-connections-host.test.ts` e `media-router.test.ts` (três que vazam hoje) com a pasta temporária conferida antes e depois, `pnpm lint`, `pnpm typecheck`; no Windows (`AGENTS.md:70`) e o CI (cgroup `ci.yml:206-209`, shards Windows e macOS).
  - **Fora:** editar arquivo de teste ou trocar `mkdtemp` por helper; `claude-sign-in.ts:76,108`; `node --test` do Electron e scripts de smoke e bench; qualquer limpeza das pastas que já estão na temporária; catraca contra novo `mkdtemp`; a causa do `runtime.db` preso em `bot-link-*` (o relatório do teardown a mostra, e a correção é de teste à parte, depois da 13-06 e do passo 3).
  - **Ordem:** agora, antes e independente da 2026-12-13-06 e do passo 3 da 2026-12-14-26 (nenhum arquivo em comum); branch `dev/2026-12-15-03-limpar-temporarios` a partir da `main` atual.

---
  - **Decisões Q1 a Q7:** como recomendadas acima.
  - **Worktrees:** a alteração não commitada da 12-08 já está na `main` (o campo `permission` de `sse-replay.ts` e o caso "the event stream follows the permissions"); foi guardada como patch no scratch local e descartada. A mídia e os scripts locais da 12-19 (108 arquivos) foram copiados para o scratch do checkout principal. Os dois worktrees saem pelo `clean-branches`.
  - **Achados registrados:** 2026-12-15-04, 2026-12-15-05 e 2026-12-15-06.

<a id="paralelo-15-12-tarde"></a>

## 2026-12-15 — Trilha B da 2026-12-13-06, 2026-12-15-06 (retirar) e 2026-12-15-04 em paralelo

- **Pergunta:** o que mais disparar em paralelo, com as vagas de teste tomadas: (1) a trilha B da 2026-12-13-06 (Tarefas 8 e 9, desktop e cliente), que o plano dela já prevê em worktree próprio; (2) a 2026-12-15-06 como retirada do `ModelCatalogStore`, com plano curto e execução pequenos; (3) a 2026-12-15-04, uma linha em `apps/docs`.
- **Citação:** "13-06 trilha B (Recomendado),15-06: retirar o código morto,15-04: texto da página".
- **Escopo:** 2026-12-13-06 (trilha B), 2026-12-15-06 e 2026-12-15-04.
- **Validade:** até a entrega de cada uma.
- **Efeito:** a trilha B abre `dev/2026-12-13-06-retirar-cloud-cliente` a partir da branch da A, como no plano, e cada tarefa passa pela revisão do orquestrador. Na 15-06 e na 15-04, o usuário decidiu o destino e aprovou a execução; o executor escreve o plano curto e o orquestrador o confere contra essa decisão antes de liberar o código. Se o levantamento achar algo além (um uso vivo do `ModelCatalogStore`, ou outra página com a mesma afirmação), a questão volta ao usuário. As três pedem vaga antes de rodar testes.

<a id="escopo-da-15-04"></a>

## 2026-12-15 — Escopo da 2026-12-15-04: as páginas do usuário

- **Pergunta:** o levantamento da 15-04 achou a mesma afirmação de builds para macOS e Ubuntu (ou de app assinado) além de `features/index.mdx:45`: a nota do Ubuntu na mesma página (`:51`), `computers/local-computer.mdx` (`:11` e `:25`), `connected-apps/index.mdx:13` e, para desenvolvedores, `docs/browser-packaging.md:290-338` e `docs/ci.md:24` e `:64`; também `installation.mdx:9`, que diz que o instalador traz o servidor. (A) as páginas do usuário em `apps/docs`; (B) só a linha 45; (C) tudo.
- **Citação:** "Páginas do usuário (Recomendado)".
- **Escopo:** 2026-12-15-04.
- **Validade:** até a entrega da 2026-12-15-04.
- **Efeito:** a 15-04 cobre `features/index.mdx:45` e `:51`, `computers/local-computer.mdx` e `connected-apps/index.mdx`, com um teste que trava a afirmação. Ficam para o passo 7 da 2026-12-14-26, que já revisa a documentação: `docs/browser-packaging.md`, `docs/ci.md` e `installation.mdx:9`.

<a id="siit-na-14-24"></a>

## 2026-12-15 — 14-24: o IPv4 traduzido `::ffff:0:0:0/96` desembrulhado, como o `fec0::/10`

- **Pergunta:** o executor achou que `addressClass` dá `public` para `::ffff:0:0:0/96` (SIIT, RFC 2765) com qualquer IPv4 dentro (`::ffff:0:127.0.0.1`, `::ffff:0:10.0.0.1`, `::ffff:0:169.254.169.254`); com a 14-24 o `mcp-public-url` passa a aceitá-los, e o navegador, a caixa e o `safeFetch` já os aceitavam desde a 2026-12-13-05.
- **Citação:** decisão do orquestrador, no precedente de [#fec0-na-14-24](#fec0-na-14-24): mesma classe, só endurece a regra.
- **Escopo:** 2026-12-14-24.
- **Validade:** até a entrega da 14-24.
- **Efeito:** a lista única desembrulha `::ffff:0:0:0/96` em `embeddedIPv4`, como o NAT64 e o 6to4, com casos vermelhos em `policy.test.ts` e `mcp-public-url.test.ts`; o commit volta ao mesmo revisor, junto do `fec0`.

<a id="escopo-da-15-04-e-novas"></a>

## 2026-12-15 — 15-04 só na distribuição; três correções novas registradas

- **Pergunta:** (1) ao conferir contra o código, o executor da 2026-12-15-04 achou que `connected-apps/index.mdx` descreve um serviço gerenciado de apps conectados que a 2026-12-09-10 retirou (`2c582bcbf6`; só um log em `electron/main.mjs:2634-2637`), e que a nota de que o controle local no Ubuntu está "temporariamente desligado" (`features/index.mdx:51`, `local-computer.mdx:25`) diverge do código, que o liga no Linux como beta opt-in (`electron/cua-linux-runtime.cjs`; Wayland ainda desligado), sem verificação numa máquina Linux. (A) a 15-04 fica na distribuição e as duas viram correções novas; (B) ampliar a 15-04; (C) só "signed" e "packaged" ao pé da letra. (2) No levantamento da 2026-12-15-06, o catálogo de modelos embutido inteiro (presets, snapshot do models.dev, `trim.ts`, `scripts/build-model-catalog.mjs` e `catalogEntries`) não tem leitor no produto: registrar como mudança nova?
- **Citação:** "A: só a distribuição (Recomendado)"; "Registrar como aberta (Recomendado)".
- **Escopo:** 2026-12-15-04, 2026-12-15-07, 2026-12-15-08 e 2026-12-15-09. Substitui o escopo de [#escopo-da-15-04](#escopo-da-15-04) quanto a `connected-apps`.
- **Validade:** até a entrega de cada uma.
- **Efeito:** a 15-04 cobre `features/index.mdx:45` e `:51` (sem "Cloud" e sem a frase da trava), `local-computer.mdx:11` e `:25` (sem "packaged"); `connected-apps` sai da 15-04. Registradas, `aberta`: 2026-12-15-07 (a página `connected-apps` sem o serviço gerenciado nem o Cloud), 2026-12-15-08 (o estado real do controle local no Linux nas páginas, a conferir numa máquina Linux) e 2026-12-15-09 (o catálogo de modelos embutido sem leitor: retirar ou ligar).

<a id="ambiente-na-vm"></a>

## 2026-12-15 — O desenvolvimento passa para uma VM; sem vagas de teste

- **Pergunta:** com a mudança do ambiente para uma VM Linux (16 CPUs, 30 GB), (1) os agentes usam as mesmas 4 contas do Claude de antes ou uma só; (2) qual limite de executores rodando testes vale na VM, no lugar de [#tres-executores-com-testes](#tres-executores-com-testes), que veio da falta de memória da máquina anterior.
- **Citação:** "As mesmas 4 contas (Recomendado)"; "Sem vagas".
- **Escopo:** a operação dos agentes; todas as mudanças em andamento.
- **Validade:** enquanto o desenvolvimento rodar na VM. A VM é descartável e será apagada quando o projeto ficar pronto: nada pode existir só nela.
- **Efeito:** substitui [#tres-executores-com-testes](#tres-executores-com-testes). Acaba o pedido de vaga: cada executor roda os testes quando precisa, com `--maxWorkers=2` e um servidor por vez. Os agentes rodam na VM, cada um com a sua conta; o orquestrador continua fora dela, com o canvas do Maestri. Sem o CLI `maestri` na VM, os agentes reportam em `.superpowers/sdd/relatorios/<nome>.md` (fora do Git) e o orquestrador lê de lá. O checkout canônico passa a ser o da VM.

<a id="t8-vermelha-ate-t9"></a>

## 2026-12-15 — 2026-12-13-06, trilha B: a Tarefa 8 pode deixar `src/` sem compilar até a Tarefa 9

- **Pergunta:** o commit da Tarefa 8 (desktop) quebra o typecheck de `src/` até a Tarefa 9 (cliente), porque `src/` importa tipos dos arquivos retirados de `electron/`. (A) um commit por tarefa, com o typecheck verde só na T9; (B) trazer o mínimo de `src/` para a T8.
- **Citação:** "T8 e T9 num commit cada, typecheck verde só na T9 (Recomendado)".
- **Escopo:** 2026-12-13-06, trilha B (branch só local `dev/2026-12-13-06-retirar-cloud-cliente`).
- **Validade:** até a junção da trilha B na A.
- **Efeito:** a T8 sai com `src/` vermelho, dito no corpo do commit e no ledger, desde que `electron/` compile e o `pnpm test:electron` fique verde; a T9 deixa o typecheck inteiro verde. Exceção à regra de que cada commit compila, válida só porque a branch é local e passa pela junção antes de chegar à main.

<a id="windows-no-ci"></a>

## 2026-12-15 — O Windows passa a ser verificado no CI (`CI_WINDOWS=on`)

- **Pergunta:** com o desenvolvimento numa VM Linux e o checkout do Windows congelado, nada verificava o Windows quando o CI pedia `verify Windows locally` (docs/ci.md, "Windows is verified locally"); o produto só tem instalador para Windows. (A) ligar `CI_WINDOWS` no repositório (público: os runners de Windows não custam); (B) usar a máquina Windows do mantenedor, só testes focados; (C) aceitar o risco por PR.
- **Citação:** "Ligar o Windows no CI (Recomendado)".
- **Escopo:** o CI de todos os PRs.
- **Validade:** enquanto o desenvolvimento rodar na VM; ao voltar a ter uma máquina Windows de desenvolvimento, rever.
- **Efeito:** variável `CI_WINDOWS=on` em 2026-12-15. Os jobs de Windows (shards, servidor empacotado, CUA, identidade e driver do navegador) rodam no CI quando a mudança os seleciona, e o pedido `verify Windows locally` deixa de aparecer; o rótulo `windows` passa a valer. docs/ci.md já descreve o interruptor; não muda.

<a id="browser-identity-windows-vermelho"></a>

## 2026-12-15 — O job `browser identity (windows-latest)` vermelho não trava o merge até a 2026-12-15-10

- **Pergunta:** com `CI_WINDOWS=on` ([#windows-no-ci](#windows-no-ci)), o job `browser identity (windows-latest)` falha sempre, antes de qualquer mudança: o Chrome baixado pelo agent-browser sai logo ("Chrome exited early (exit code: 1) without writing DevToolsActivePort") e caem 2 testes de `browser-identity.e2e` e 1 de `browser-passkey.e2e`, também no retry e em PRs que não tocam o navegador (#60, #62). Não se sabe ainda se é só do runner ou também de um Windows real. (A) registrar uma correção e, até ela, permitir o merge de PRs em que esse é o único job vermelho; (B) segurar os merges até a correção; (C) decidir caso a caso.
- **Citação:** "Correção nova + merge com esse job vermelho (Recomendado)".
- **Escopo:** o merge de todos os PRs (ADR 0006); a 2026-12-15-10.
- **Validade:** até o merge da 2026-12-15-10.
- **Efeito:** registrada a correção 2026-12-15-10. Até o merge dela, um PR pode ser mergeado com `browser identity (windows-latest)` vermelho se: for o único job vermelho; as falhas forem as 3 conhecidas (mesma mensagem do Chrome); o PR não tocar o navegador, o agent-browser nem esses testes; e o corpo do PR trouxer a classificação. Exceção ao "CI verde" da ADR 0006 só nesses termos.

<a id="teste-da-raiz-na-15-03"></a>

## 2026-12-15 — 15-03: um teste que supunha a pasta temporária na raiz é ajustado

- **Pergunta:** com a raiz dos testes em `<tmp>/dv-<pid>` (plano da 15-03, [#plano-da-15-03](#plano-da-15-03)), `scripts/linux-after-install.test.mjs` ("resolves the test root before applying the temporary-directory boundary") sobe um só `..` a partir de `os.tmpdir()` esperando chegar a `/` e falha no CI. O plano dizia que os arquivos de teste não mudam.
- **Citação:** decisão do orquestrador: o ajuste é consequência direta da mudança aprovada e não muda o que o teste prova; o hook de instalação não muda.
- **Escopo:** 2026-12-15-03.
- **Validade:** até a entrega da 15-03.
- **Efeito:** o teste passa a resolver a raiz a partir do caminho real, em 2 linhas, no mesmo PR; qualquer outro teste com a mesma suposição volta ao orquestrador antes de mudar.

<a id="t7-revisao-do-8"></a>

## 2026-12-15 — 2026-12-13-06, T7: o que fazer com o REPROVADO do Code Review (32929cd735..b2be019874)

- **Pergunta:** o Code Review reprovou os grupos A a E da T7 com cinco não conformidades: NC-1, dois commits intermediários (`80de6b1a`, `b55cd621`) sem compilar, só em testes de `src/`; NC-2, a catraca `admin-scope` vermelha desde `dde4ce1f`; NC-3, `server/routes/bot-skills.test.ts` em CRLF; NC-4, a cadeia do GitHub perdeu o ramo por pessoa, marcado "fica (12)"; NC-5, exclusões fora do quadro (`host/no-terminal.ts`, `host/access-requests.ts`, `routine-script-place.ts` e testes) sem registro.
- **Citação:** decisão do orquestrador nas NC-1 a NC-4; a NC-5 vai ao usuário.
- **Escopo:** 2026-12-13-06, trilha A.
- **Validade:** até a junção das trilhas.
- **Efeito:**
  - NC-1: sem reescrever a história (a trilha B saiu de `70837e02e4`, depois dos dois commits, e a reescrita desalinharia a junção). Exceção à regra "cada commit compila" só para `80de6b1a` e `b55cd621`, porque a branch é local e o commit seguinte de cada um compila; nenhum outro commit da trilha A pode ficar vermelho.
  - NC-2 e NC-3: corrigidas em commits próprios antes do resto do grupo G.
  - NC-4: o plano vale ("os ramos marcados fica (12) ficam como estão"): o parâmetro e os ramos por pessoa da cadeia do GitHub voltam, com o `index.ts` passando o literal, como nos outros módulos 12.
  - NC-5: as três exclusões de produção entram na tabela de decisão do usuário da T7 para confirmar ou devolver; as exclusões de testes e a correção da linha 158 vão ao ledger da T7.

<a id="paralelo-15-12-noite"></a>

## 2026-12-15 — Mais mudanças em paralelo com a 13-06 e a 14-26

- **Pergunta:** quais abertas correm junto com o que está em execução (13-06 nas duas trilhas, 14-26 PR 2b, 15-03, 15-06, 15-10), sem tocar os mesmos arquivos.
- **Citação:** "14-16 agora, com o #5 (Recomendado), 15-07: página de apps conectados, 14-18: mensagens em inglês, 15-11 e 15-09 nos merges".
- **Escopo:** 2026-12-14-16, 2026-12-15-07, 2026-12-14-18, 2026-12-15-11, 2026-12-15-09.
- **Validade:** até a entrega de cada uma.
- **Efeito:**
  - a 14-16 começa já, pelo plano curto [#plano-da-14-16](#plano-da-14-16) depois da aprovação do usuário, com os fatos atualizados contra a `main` atual. A 13-06 mantém `cloud-sharing.ts` e as chaves marcadoras e não toca `audience.ts` nem `thread-starters.ts`; o conflito possível fica em `server/index.ts`, resolvido quando a 13-06 trouxer a `main`;
  - a 15-07 e a 14-18 vão aos próximos executores livres. Nem as branches da 13-06 nem o plano da 14-26 tocam os seus arquivos;
  - a 15-11 começa depois do merge da 15-10 (mesmo `wrapper.ts`), e o levantamento da 15-09 depois do merge da 15-06 (mesmo `server/model-catalog/`), com a decisão entre retirar e ligar indo ao usuário;
  - o Code Review das novas é do #10.

<a id="t9-vermelhos-e-duvidas"></a>

## 2026-12-15 — 2026-12-13-06, T9: dois testes vermelhos de outras tarefas e as dúvidas fora do quadro

- **Pergunta:** a T9 da trilha B (`fdf4554b`, com a correção da T8 em `6e5ca4e6`) deixou vermelhos dois testes de tarefas posteriores: `src/locales/native-keys.test.ts` (10 chaves `native.files.*`, `native.teamMove.*` e `native.teamLink.*` sem uso desde a T8; catálogo da T10) e `scripts/testing/analytics-docs.test.ts` (`docs/analytics.md` ainda descreve os eventos `cloud_*` que o cliente não envia; documentação da T11). O executor também deixou intocados componentes de `src/` fora do quadro que servem só ao Cloud ou ficaram sem entrada, e apontou que a ida para o My Cloud (`electron/bot-move-main.mjs:215`) pode não ter mais destino no servidor desde `939a606988`.
- **Citação:** decisão do orquestrador.
- **Escopo:** 2026-12-13-06, trilha B.
- **Validade:** até a junção das trilhas.
- **Efeito:**
  - as 10 chaves e os eventos `cloud_*` de `docs/analytics.md` saem na trilha B, num commit à parte depois de `fdf4554b`, porque são consequência direta da T8 e da T9; a T10 e a T11 deixam de tratá-los. Nenhum commit da trilha B depois da T9 fica vermelho;
  - os itens fora do quadro (`bot-access` só do Cloud, `TeamBotStarter`, a tela de arquivos, os modelos do time, os demais `team` e `cloudHome` de `src/`) não mudam na T9: entram na tabela de decisão do usuário da 13-06, com a recomendação do executor por item, como a NC-5 da T7. `TeamSettingsDialog` e `TeamPhoneCard` ficam;
  - a ida para o My Cloud fica como classificada (2026-12-14-26), anotada no ledger como sem destino no servidor desde `939a606988`; o cliente só a oferece com `cloudAccount`, que é sempre nulo;
  - as rotas `/api/board*` da base de permissões vão ao grupo H da trilha A, se o servidor ainda as tiver.

<a id="ci-na-cabeca-da-fila"></a>

## 2026-12-15 — O CI completo roda só na cabeça da fila de merge

- **Pergunta:** com o Windows no CI, uma execução completa leva cerca de 27 minutos, e os jobs esperam de 5 a 13 minutos por runner quando quatro PRs prontos rodam o CI ao mesmo tempo (limite de jobs simultâneos de uma conta pessoal). Cada PR rodava o CI completo duas ou três vezes: ao ficar pronto, depois de cada merge que mudava a `main` e na re-execução. A fila de merge do GitHub não existe para repositório de conta pessoal (ADR 0006, alternativas).
- **Citação:** "Sim agora a 3 para não ficarmos esperando muito tente realizar essa mudança sem PR para que seja o mais rápido possível."
- **Escopo:** o fluxo de todos os PRs (ADR 0006, itens 4 e 6; `docs/changes/pull-requests.md`, passos 6 e 8; `AGENTS.md`, seção Git).
- **Validade:** até nova decisão do usuário.
- **Efeito:**
  - o Code Review revisa o PR em rascunho, depois do gate local e com a `main` na branch; o rascunho roda só o job `static`;
  - com a aprovação, o PR entra na fila do orquestrador; só a cabeça da fila traz a `main` nova, é marcada pronta (com o label `full-ci` em feature e remoção) e roda o CI completo; os requisitos do merge (ADR 0006, item 1) não mudam;
  - CI vermelho pela mudança: a correção volta ao mesmo revisor, só no que mudou, e o PR volta à cabeça da fila; a re-execução única continua;
  - a mudança cuja evidência só o CI produz (Windows, instalador, empacotamento, o próprio CI) pode, por decisão do orquestrador, rodar o CI completo antes da revisão, com o label `full-ci` no rascunho;
  - os PRs já prontos (#60, #62 e #64) seguem como estão;
  - registrada direto na `main` local, sem PR, a pedido do usuário; sobe com o próximo merge da `main` numa branch de PR.

<a id="sem-maestri"></a>

## 2026-12-16 — O Maestri sai do fluxo de desenvolvimento

- **Pergunta:** o usuário deixou de usar o Maestri como orquestrador e quer tirar do fluxo o que ele introduziu.
- **Citação:** "Não vou usar mais o maestri e quero tirar todas as alterações que ele implementou no nosso fluxo de desenvolvimento".
- **Escopo:** `AGENTS.md` (seção Git), `docs/changes/pull-requests.md`, `docs/ci.md` e a ADR 0006.
- **Validade:** até nova decisão do usuário.
- **Efeito:**
  - saem a aprovação obrigatória de um agente de Code Review para o merge, a fila de merge do orquestrador, a regra de marcar pronto só na cabeça da fila e o CI completo só nela; o merge continua pelo agente, com os requisitos do item 1 da ADR 0006;
  - a re-execução única continua, e quando o mesmo teste falha de novo o agente leva ao usuário, não ao orquestrador;
  - substitui, no que conflita, as entradas [plano da 15-01](#plano-da-15-01) e [CI na cabeça da fila](#ci-na-cabeca-da-fila), e a divisão de papéis orquestrador, executor e Code Review do canvas; as entradas antigas ficam como histórico;
  - a pasta `.maestri/` (só os papéis do canvas, nunca versionada) é apagada do checkout.
- **Entrega:** direto na `main`, sem PR, a pedido do usuário em 2026-12-16: "Pode já executar direto sem pr a de tirar o maestri".

<a id="uma-conta-e-ssh"></a>

## 2026-12-15 — Os agentes numa conta só e o SSH da VM sem penalidade para a origem dos agentes

- **Pergunta:** (1) usar só uma conta do Claude para os agentes; (2) o SSH da VM recusava conexões ("Connection closed") porque o OpenSSH aplica `PerSourcePenalties` ao IP de origem, que é o mesmo para todos os agentes e o monitor.
- **Citação:** pedido do usuário de usar uma conta só, por enquanto, e "Sim" às perguntas sobre a conta e o SSH.
- **Escopo:** o ambiente de desenvolvimento ([#ambiente-na-vm](#ambiente-na-vm)).
- **Validade:** até nova decisão do usuário; o SSH, até a VM ser apagada.
- **Efeito:** todos os agentes passam à mesma conta; os dois que estavam em outras contas mudam com `--resume` num ponto seguro do trabalho. No `sshd_config` da VM, `MaxStartups 100:30:300` e a origem dos agentes isenta de `PerSourcePenalties`. Risco aceito: com uma conta só, um limite de uso para todos os agentes ao mesmo tempo.

<a id="plano-da-15-11"></a>

## 2026-12-15 — Plano curto da 2026-12-15-11 (reserva `.cmd` do lançador do Chrome no Windows)

- **Pergunta:** quando o lançador `.exe` não compila no Windows, o `ChromeLauncher` entrega ao agent-browser 0.45.0 o `chrome-launcher.cmd`, que o motor roda por `CreateProcessW` com o caminho `\\?\…`; não se sabe se o `.cmd` abre assim, nem se, aberto, mostra uma janela de console em headed.
- **Citação:** decisão do orquestrador sobre o plano curto do executor; a correção que muda o comportamento vai ao usuário.
- **Escopo:** 2026-12-15-11.
- **Validade:** até a entrega da 15-11.
- **Efeito:**
  - teste primeiro: `scripts/verify-browser-identity.ts` aceita `buildLauncher`, e um caso só do Windows em `scripts/testing/browser-identity.e2e.test.ts` força a reserva `.cmd` e abre a página de prova como o bot;
  - o vermelho roda num workflow temporário de diagnóstico no rascunho (só `windows-latest` e esse arquivo), removido antes da revisão, como no PR #63;
  - se o caso falhar, o executor para e o orquestrador leva ao usuário a correção proposta (sem o `.exe`, o lançador fica `failed` e o bot usa o navegador do motor, sem as flags de identidade);
  - se passar, a mudança fica só de teste, e a janela de console em headed é registrada como risco;
  - a branch sai depois do merge da 2026-12-15-10; o Code Review é do mesmo revisor do PR #64.

<a id="tabela-da-13-06"></a>

## 2026-12-15 — 2026-12-13-06: o que a retirada do Cloud deixou sem uso (tabela da T7 e itens da trilha B)

- **Pergunta:** a T7 (trilha A) e a T9 (trilha B) deixaram módulos sem chamador ou desligados, e três retiradas feitas fora do quadro (NC-5 do Code Review). Para cada um: retirar, deixar como está ou religar no modo servidor numa mudança própria. A tabela completa está no ledger da 13-06 (seção da T7 e "Trilha B: para a tabela do usuário").
- **Citação:** "Alguma dessas há a necessidade de religar ?" e, à proposta de religar só a limpeza ao apagar a conversa com as duas varreduras seguras, "SIm".
- **Escopo:** 2026-12-13-06; 2026-12-14-26 (itens 3 e 14); novas 2026-12-15-12 e 2026-12-15-13.
- **Validade:** até a entrega da 2026-12-13-06 e das mudanças novas.
- **Efeito:**
  - **retirar na 13-06:** 1 (`idle-reclaim`, `orphan-sweep`), 4 (`server/trial-credit.ts`), 5 e 6 (`perf/diagnose-walk.ts`, `perf/storage-history.ts`), 7 (`routes/browser-sign-in-backups.ts`, com o cliente na trilha B), 9 (`first-hour*`; o `value-ledger` fica), 10 (`no-ai-notice`, `team-ai-owner`), 11 (`share-notice`), 12 (`team-welcome`), 13 (`team-templates`) e 17 (os estados de time do movimento de bot, na trilha A, e `electron/team-move.mjs` e `team-move-main.mjs`, na trilha B; a linha `/api/team-move-in/*` e o 404 saem na junção);
  - **retirar com a 2026-12-14-26:** 3 (`computer-asks`, `ask_for_computer`) e 14 (`home-sites`);
  - **confirmadas** as retiradas 16a (`host/no-terminal.ts`), 16b (`host/access-requests.ts`) e 16c (`routine-script-place.ts`);
  - **fica como está:** 15 (a checagem de fundo da saúde das conexões nunca rodou no modo servidor; decide-se com a 12);
  - **religar:** só o item 2 com as varreduras `tool-results-sweep` e `engine-session-sweep` do item 8, na correção nova 2026-12-15-12, porque apagar uma conversa deixa no disco dados dela; o teto dos logs (`thread-log-sweep`) fica fora; os módulos dos itens 2 e 8 não saem na 13-06;
  - **trilha B:** como recomendado pelo executor; na 13-06 saem os itens nomeados (o ramo do time de `ShareBotButton`/`useTeamName`, `HeaderShare`, `AskToChat`, `TeamBotStarter`, a tela de arquivos do Cloud, o ramo do time dos modelos, de `setupSteps`/`introChips`, de `settings-context`, de `AppNotices` e do `App.tsx`, as regras de CSS e `[data-team-side]`); `ShareBotDialog`, `VisibilitySection` e `AccessOverview` ficam; a varredura dos demais `config.team` e `cloudHome` de `src/` vira a remoção nova 2026-12-15-13;
  - sem migração nem compatibilidade: não há instalação em uso.

<a id="achados-da-15-07"></a>

## 2026-12-15 — Achados da 2026-12-15-07: restos do serviço gerenciado e a chave da Composio no app instalado

- **Pergunta:** a 2026-12-15-07 reescreve só a página de apps conectados. O executor e o Code Review acharam, fora do escopo: a interface e outras páginas ainda apontam para o serviço gerenciado ou para um rótulo que não existe; o modo `managed` ficou como código morto; e o app instalado apaga a chave pessoal da Composio na partida.
- **Citação:** "Não quero registrar mais mudanças agora, realmente é obrigátorio fazer isso agora ?"
- **Escopo:** os dois achados; as chamadas do X de `server/included-services.ts` (`DMZ_CLOUD_X_URL`/`TOKEN`) ficam com a 2026-12-13-06 (T10), que retira o que só serve ao Cloud.
- **Validade:** até a entrega de cada uma.
- **Efeito:** os dois achados não entram no registro agora: ficam anotados aqui como candidatos (restos do serviço gerenciado na interface, nas páginas `self-hosted-composio.mdx`, `troubleshooting/connected-apps.mdx` e `github-sign-in.mdx` e no código morto do modo `managed`; e a chave pessoal da Composio apagada na partida do app instalado por `secureComposioConfig()`), para registro quando o usuário pedir. A página da 15-07 deixa de prometer guarda segura da chave.

<a id="versao-de-teste"></a>

## 2026-12-15 — Versão de teste do modo servidor, aberta na internet antes da 2026-12-12-09

- **Pergunta:** o usuário precisa de uma versão funcional hoje para a equipe interna testar. O instalador documentado não funciona no modo servidor (sem imagem publicada, compose no modo local, primeiro admin por `dmzbot pair`), e a ADR 0005 §5 proíbe expor uma instalação na internet antes da 2026-12-12-09 (WAF, limite por IP, backup, imagens assinadas).
- **Citação:** "Precisa subir hoje"; "E não vamos focar agora no client windows, vamos deixar ele por ultimo"; à pergunta de quem acessa, "Qualquer pessoa".
- **Escopo:** a instalação de teste, na mesma VM do desenvolvimento; a ordem do roadmap (o cliente Windows por último).
- **Validade:** até a 2026-12-12-09 ou até o usuário encerrar o teste.
- **Efeito:**
  - exceção à ADR 0005 §5 só para esta instalação: aberta na internet, com a proteção da aplicação (senha, código por e-mail, bloqueio após dez senhas erradas em quinze minutos), HSTS e TLS;
  - instalada pelo código-fonte num commit fixo da `main`, como serviço de um usuário de sistema próprio, com pasta de dados, pasta temporária e porta próprias, limite de memória e CPU, e a caixa dos bots obrigatória;
  - e-mail de login por uma caixa local (os códigos são lidos e repassados pelo dono), sem entrega real, até a troca por um SMTP com domínio verificado;
  - uma atualização pode exigir recriar a pasta de dados, porque a 2026-12-14-26 retira o que a instalação de hoje usa; sem migração nem compatibilidade;
  - fora do teste por ora: limites por pessoa (2026-12-14-02, 2026-12-14-17), agent-browser (2026-12-14-23), rotinas com a autoridade de quem as criou (2026-12-13-10) e o controle de computador, que ainda não foi provado no modo servidor; o cliente Windows fica por último.

<a id="versao-de-teste-sem-caixa"></a>

## 2026-12-15 — Versão de teste sem a caixa dos bots, para a assinatura do Claude conversar

- **Pergunta:** no modo servidor, um bot só parte quando a caixa dele não mostra credencial além da do broker (ADR 0012 §3, `server/bot-box/brokered-spawn.ts`); o login por assinatura grava `.claude/.credentials.json`, e o bot recusa. A assinatura passa pelo broker só com a 2026-12-14-27. O usuário não tem chave de API agora e quer conversar com os bots hoje.
- **Citação:** "Não tenho api key agora"; à proposta de desligar a caixa só nesta instalação e registrar a exceção, "Prossiga".
- **Escopo:** só a instalação de [`#versao-de-teste`](#versao-de-teste); o produto e a ADR 0012 não mudam.
- **Validade:** até a 2026-12-14-27 entrar ou até haver uma chave de API; aí a caixa volta como obrigatória e a instalação é refeita.
- **Efeito:**
  - exceção à ADR 0012 §3 nesta instalação: a caixa dos bots fica desligada, e o processo de cada bot roda com o usuário do serviço, vendo a pasta de dados, as sessões e as chaves;
  - o acesso continua aberto (decisão de `#versao-de-teste`), sem dados nem chaves reais da empresa nesse ambiente;
  - a exceção estreita do AppArmor para o Chrome da caixa pode ficar carregada, para a caixa voltar sem refazê-la.

<a id="emendas-e14-a-e16-da-12-09"></a>

## 2026-12-15 — Emendas E14 a E16 do plano da 2026-12-12-09 e a execução em duas trilhas

- **Pergunta:** a versão de teste (`#versao-de-teste`) mostrou fatos que o plano aprovado da 2026-12-12-09 não cobre; a 12-09 é a única mudança grande fora da raia do servidor, e o passo 4a.8 da 2026-12-14-26 espera o merge dela.
- **Citação:** "Precisamos definir o roadmap de execuções das mudanças essenciais pois preciso já subir uma versão funcional desse sistema para iniciar os testes".
- **Escopo:** o plano da 2026-12-12-09; a ordem de execução dela.
- **Efeito:**
  - **E14:** as Tarefas 6 ou 8 provam o navegador dos bots, dentro da caixa, numa VM Ubuntu 24.04 com `kernel.apparmor_restrict_unprivileged_userns=1`; a solução entra em `deploy/box/prepare-host.sh` e na documentação da Tarefa 9. Num host com `bwrap-userns-restrict`, a transição no perfil `unpriv_bwrap` sozinha não basta, porque o perfil `bwrap` volta a empilhá-lo.
  - **E15:** a documentação do modo servidor ensina os motores só pela tela do app ou por um prefixo de root sob `/usr`, nunca `~/.local`, porque com a caixa o servidor não roda programas da HOME do serviço.
  - **E16:** o healthcheck afirma cada lado (`GET /api/health` direto e atrás do proxy); nenhum script usa `HEAD` nessa rota; o e2e da Tarefa 8 usa uma caixa de e-mail local em loopback; o autoteste da caixa dá 34 de 34 no contêiner.
  - A publicação das imagens com o repositório público (E13) é decisão do usuário e fica pendente; até ela, a Tarefa 4 não começa.
  - Duas trilhas sem arquivo em comum: a trilha A (Tarefas 0, 2, 4, os arquivos novos da 7 e a 9 em rascunho; o healthcheck do `Dockerfile` e o smoke do `docker.yml`, depois do merge da 2026-12-13-06) e a trilha B (Tarefas 1, 3, 5, 6 sem o `Dockerfile`, a ligação da 7 no `install.sh` e a 8). A Tarefa 5 espera a 4; a 8 junta as duas; as Tarefas 10 e 11 esperam a VM 24.04, a release de teste, o token e a chave `age` do usuário.
  - **Ajuste da divisão:** o job `tenant stack` do `docker.yml` (E6) fica com a trilha B, no mesmo commit do `DMZ_MODE=server` no compose; a trilha A fica com o `publish`, a imagem do Caddy e o smoke. Entre a Tarefa 1 e a 6, o `install.sh --email` recusa com mensagem, sem fallback.

<a id="plano-da-15-09"></a>

## 2026-12-15 — Plano curto da 2026-12-15-09: retirar o catálogo de modelos embutido

- **Pergunta:** a 2026-12-15-09 pede decidir entre ligar e retirar o catálogo embutido (`server/model-catalog/`, o snapshot do models.dev e `scripts/build-model-catalog.mjs`).
- **Citação:** "O desenvolvimento desse projeto deve ser algo rápido e eficiente e com qualidade".
- **Escopo:** a 2026-12-15-09.
- **Efeito:**
  - retirar, como a 2026-12-15-06 fez com o `ModelCatalogStore`: nenhum código do produto importa `server/model-catalog/`, o snapshot não entra no pacote e nenhum script ou workflow chama o build; ligar seria desenhar a tela de provedores da 2026-12-14-27 antes do grilling dela;
  - apagar `server/model-catalog/`, `scripts/build-model-catalog.{mjs,test.mjs}` e `third_party/models-dev/`; editar `.gitattributes`, `electron-builder.yml`, `third_party/openmausbot/NOTICE` (sai o parágrafo do models.dev, que o instalador não leva) e `docs/contexts/provedores-e-ferramentas/context.md`;
  - um teste trava a volta: nada fora de `docs` cita `server/model-catalog` nem `models-dev.snapshot`;
  - os presets e as regras do Codex ficam no histórico (4854a985) para a 2026-12-14-27, se ela quiser um catálogo;
  - o único conflito novo com a 2026-12-13-06 é uma linha vizinha em `.gitattributes`; a 15-09 pode entrar antes ou depois dela. Code Review pelo #10.

<a id="15-05-descartada"></a>

## 2026-12-15 — Mudança 2026-12-15-05 descartada: não se reproduz

- **Pergunta:** a 2026-12-15-05 dizia que a linha de atualização automática aparece com o atualizador em modo `manual`. O plano curto, só de leitura, mostrou que `AutoUpdatesRow` (`src/components/AppSettingsRows.tsx`) devolve `null` com o estado `manual` desde a 2026-12-09-04 (`45b25a9a`), e que `AutoUpdatesRow.dom.test.ts`, `SettingsModal.updates.test.ts` e `electron/updater.test.mjs` já travam isso. O achado leu só a montagem em `AppPages.tsx`.
- **Citação:** à pergunta "Posso marcar a 15-05 como descartada, apontando o commit `45b25a9a` e os testes que já a cobrem?", o usuário respondeu "Sim".
- **Escopo:** a 2026-12-15-05.
- **Efeito:** a mudança fica `descartada`, sem código; se a opção existe quando o app ganhar uma fonte de atualização é decisão da 2026-12-12-06.

<a id="e13-e-validacao-da-12-09"></a>

## 2026-12-15 — E13 da 2026-12-12-09: imagens privadas no GHCR a partir do repositório público; validação sem VM 24.04 limpa

- **Pergunta:** com o repositório público, o job `publish` do `docker.yml` recusa publicar, e sem imagem o `install.sh` não instala (opções a, b e c em [`#emendas-e14-a-e16-da-12-09`](#emendas-e14-a-e16-da-12-09)). A Tarefa 10 pede uma VM Ubuntu 24.04 limpa, que o usuário não tem.
- **Citação:** "6 não tenho como providenciar essa vm ubuntu limpa"; "restante todas recomendações".
- **Escopo:** o plano da 2026-12-12-09 (Tarefas 4, 5, 8 e 10).
- **Efeito:**
  - **E13 (opção b):** o job `publish` deixa de exigir repositório privado; as imagens `dmz` e `caddy` vão ao GHCR como pacotes **privados**, assinadas com cosign, com SBOM e scanner, e cada VM as baixa com o próprio token (Q226). A Tarefa 4 começa depois do merge da 2026-12-13-06, que também toca o `docker.yml`.
  - **Validação sem VM 24.04 limpa:** a VM de desenvolvimento não tem virtualização aninhada (sem `/dev/kvm`). O e2e da Tarefa 8 roda num runner `ubuntu-24.04` do GitHub, que é uma VM 24.04 de verdade; a Tarefa 10 roda num contêiner de sistema LXD Ubuntu 24.04 nessa VM, com Docker dentro, e registra o que um contêiner não prova (kernel e AppArmor do host, que é 26.04). A prova numa VM 24.04 de cliente fica para a primeira instalação real.
  - A renovação do certificado curinga fica com o usuário, na manhã de 16/12.
  - Começar pelo grilling da 2026-12-14-23; a verificação das entregues começa pela 2026-12-15-04 e pela 2026-12-14-35; mockups do 6b, a conta da 2026-12-14-27 e o plano da 2026-12-14-30 esperam a raia do servidor chegar a elas.

<a id="nc-6-da-13-06"></a>

## 2026-12-15 — NC-6 da 2026-12-13-06: três commits da trilha A com o teste de vocabulário vermelho

- **Pergunta:** o Code Review aprovou o grupo H da T7 (`7b7f05d593..62d40af9`) e apontou que `2695dfcd2f`, `8199829f50` e `3c448442b1` ficaram com um teste de vocabulário vermelho, corrigido em `62d40af9`; a NC-1 (`#t7-da-13-06`) disse que nenhum outro commit da trilha A podia ficar vermelho.
- **Citação:** decisão do orquestrador, como na NC-1.
- **Escopo:** 2026-12-13-06, trilha A.
- **Efeito:**
  - exceção à regra "cada commit verde" só para esses três commits, sem reescrever a história: a branch é local, a trilha B e a junção já partem dela, e `62d40af9` fecha o vermelho;
  - daqui até o PR, nenhum commit das duas trilhas fica vermelho; o próximo caso volta ao executor para corrigir antes do relatório;
  - os itens 10 e 11 da tabela saem na 13-06, como o usuário decidiu em [`#tabela-da-13-06`](#tabela-da-13-06) (retirar), apesar de a tabela do executor recomendar religar; o item 17 fica só com `electron/team-move.mjs`, porque `team-move-main.mjs` já saiu na T8 da trilha B.

<a id="14-23-adiada"></a>

## 2026-12-15 — 2026-12-14-23 adiada: sem grilling agora

- **Pergunta:** o grilling da 2026-12-14-23 (agent-browser no modo servidor) estava como o próximo da lista de decisões do usuário.
- **Citação:** "Não quero implementar navegador de bot agora".
- **Escopo:** a 2026-12-14-23 e a ordem das decisões pendentes.
- **Validade:** até o usuário pedir.
- **Efeito:** a 2026-12-14-23 continua aberta, sem grilling nem execução; os levantamentos ficam guardados. No modo servidor os bots seguem com o motor Chrome que já existe; a versão de teste usa esse motor, fora da caixa enquanto valer [`#versao-de-teste-sem-caixa`](#versao-de-teste-sem-caixa). A emenda E14 da 2026-12-12-09 (provar o navegador dos bots dentro da caixa no Ubuntu 24.04) não muda, porque trata do Chrome que já existe, não do agent-browser.

<a id="nc-7-e-nc-8-da-13-06"></a>

## 2026-12-15 — NC-7 e NC-8 da 2026-12-13-06: reescrever a trilha B depois de `e949a59c`

- **Pergunta:** o Code Review reprovou a trilha B (`e949a59c..9c5dea54`): a catraca `per-person-surfaces.dom.test.ts` fica vermelha em seis commits (NC-7) e `server/app-settings/places.test.ts` fica vermelho de `a1d3d57b` até a ponta, por uma chave `teamNews.*` que cita um lugar das Configurações que saiu (NC-8).
- **Citação:** decisão do orquestrador, aplicando [`#nc-6-da-13-06`](#nc-6-da-13-06) ("o próximo caso volta ao executor").
- **Escopo:** 2026-12-13-06, trilha B.
- **Efeito:**
  - sem nova exceção: a branch é local e sem push, e nada depois de `e949a59c` foi aprovado nem serve de base a outra branch, então o executor reescreve só `e949a59c..ponta` (fixup e reordenação, sem editor interativo);
  - as chaves `teamNews.*` órfãs saem na trilha B, no commit que tira o último leitor delas ou antes do primeiro vermelho; a trilha A não as toca;
  - critério: cada commit depois de `e949a59c` com typecheck, lint, `per-person-surfaces.dom.test.ts` e `places.test.ts` verdes; a árvore final igual à ponta atual menos as chaves órfãs; o Code Review confere pelo `git range-diff`.

<a id="juncao-da-13-06-pelo-ci"></a>

## 2026-12-15 — Junção da 2026-12-13-06: a prova dos testes é o CI completo do PR

- **Pergunta:** o `vitest related` da junção das trilhas A e B arrasta quase toda a suíte (o diff toca `request-auth` e os drivers) e roda há mais de 40 min com 2 workers na VM; o CI completo faz o mesmo em paralelo, em menos tempo.
- **Citação:** decisão do orquestrador, [`#ci-na-cabeca-da-fila`](#ci-na-cabeca-da-fila) e a regra de velocidade com qualidade.
- **Escopo:** só o PR da 2026-12-13-06.
- **Efeito:**
  - localmente, a junção passa por typecheck, lint, catracas, `verification-docs`, `src/locales/`, `generate-locale --check`, `check:electron` e os testes dos arquivos que a junção mudou;
  - a fila está vazia, então o PR já é a cabeça da fila: traz a origin/main, recebe `full-ci`, fica pronto e roda o CI completo enquanto o Code Review revê só a junção;
  - o merge continua pedindo o APROVADO do Code Review e o CI verde (ADR 0006); falha no CI volta ao executor.

<a id="doze-verificadas-em-lote"></a>

## 2026-12-15 — 12 mudanças marcadas como verificadas em lote

- **Pergunta:** as mudanças `entregue` do registro esperam a conferência do usuário.
- **Citação:** "Pode marcar essas 12 aí como verificadas".
- **Escopo:** as 12 `entregue` do registro neste momento: 2026-12-13-06, 2026-12-14-16, 2026-12-14-24, 2026-12-14-35, 2026-12-15-01, 2026-12-15-02, 2026-12-15-03, 2026-12-15-04, 2026-12-15-06, 2026-12-15-07, 2026-12-15-09 e 2026-12-15-10.
- **Validade:** só para essas mudanças.
- **Efeito:** passam a `verificada` por delegação do usuário, **sem teste no ambiente funcional**: dispensa de teste não é teste aprovado (AGENTS.md). O `clean-branches` lê o registro da `origin/main`, então a marcação vale depois do próximo merge de PR que leve esta entrada.

<a id="preparo-3b-3c-da-14-26"></a>

## 2026-12-15 — Pontos do preparo dos PRs 3b e 3c da 2026-12-14-26

- **Pergunta:** os preparos só de leitura dos lotes L2 a L4 (`preparo-3b.md` §7) e L5 a L8 (`preparo-3c.md` §8), refeitos sobre a `main` sem o Cloud, deixaram pontos para o orquestrador.
- **Citação:** decisão do orquestrador, dentro do plano aprovado (Passo 3) e do critério de M1 §3.2 ("não migra quem testa um módulo que sai").
- **Escopo:** 2026-12-14-26, passo 3.
- **Efeito:**
  - **Boat** (`cloud-computer-*.e2e` e `hosted-desktop.e2e` no L2/L4, `openai-boat.e2e` no L5): o Boat fica (Q341 a Q348), então migram no lote. Se o Boat não subir no modo servidor, o arquivo passa a `serverMode: false` explícito com o motivo, e o achado vem ao orquestrador; não se esconde a falha.
  - **Candidatos a não migrar** (`cli-service-trust.e2e`, `bot-link-servers.e2e`, a parte local de `cli.test`, `host-lazy-claim.e2e`, `hosted-workspace-refused`, `speech-generation.e2e`, `self-hosted-speaker-labels.e2e`): vale o critério de M1 §3.2, aplicado pelo executor arquivo a arquivo; quem testa módulo que sai nos passos 4 a 6 não migra e entra no ledger com o passo que o leva; o resto migra.
  - **Arquivos mistos** (`request-auth.e2e`, `headless/connect-existing-file.e2e`): a parte que vale no modo servidor migra no lote; a parte local fica num bloco próprio com `serverMode: false` até o passo que a retira (4 ou 5).
  - **Equivalentes da Q318:** cada um ganha um e2e no modo servidor, além dos testes de unidade de `request-auth-identity.test.ts`: pareamento e `service` no L2, o token do desktop no L3.
  - **Ajudantes novos da fixture** (pareamento → sessão) e o SSE no modo servidor entram no 3a, que já é o único PR que troca a fixture compartilhada; 3b e 3c não criam ajudante sem passar pelo orquestrador.
  - **Divisão do 3b:** executor A com o L2 e executor B com o L3 e o L4, em paralelo, em branches auxiliares locais; a `STILL_LOCAL` da catraca se regenera na junção.
  - **`runtime-roots.e2e`** vai no commit do L5.

<a id="plano-da-14-18"></a>

## 2026-12-15 — Plano curto da 2026-12-14-18 e a ordem com a 2026-12-14-02

- **Pergunta:** o plano curto só de leitura da 2026-12-14-18 (mensagens de gasto, limite, upload e perfis em inglês fixo ou com nome técnico) deixou oito pontos; o registro diz que ela executa depois da 2026-12-14-02, que está parada atrás da 2026-12-14-13.
- **Citação:** decisão do orquestrador, dentro de [`#trilha-da-14-18-e-roteiro`](#trilha-da-14-18-e-roteiro) ("com plano curto do orquestrador") e de [`#paralelo-15-12-noite`](#paralelo-15-12-noite), em que o usuário mandou a 14-18 ao próximo executor livre.
- **Escopo:** 2026-12-14-18 e 2026-12-14-02.
- **Validade:** até a entrega da 2026-12-14-18.
- **Efeito:**
  - **Ordem:** a 14-18 vai antes da 14-02. A 14-02 parte da `main` com as mensagens e os formatos por idioma prontos, e as frases novas dela (Q214) seguem o mesmo padrão; `personRefusal` usa `capAmount` e `capResets` com o idioma.
  - **Padrão:** sem mecanismo novo. Linhas do servidor por `serverLine` (`spendAlertText` com o idioma do app, como os avisos de teto), recusas HTTP por `userError`/`userErrorFields` com chaves `serverError.*`, linha de turno falho por `failedTurnTool(…, { text })` com `chat.notice.spendLimit`, num ajudante único fora do `server/index.ts`; `capAmount` e `capResets` recebem o idioma por `byLanguage`; `buildSpendNotification` não muda (a 2026-12-12-09 trilha B acrescenta outra função ao lado).
  - **Inglês:** as frases em inglês ficam como estão, exceto o trecho com "admin" ou "owner", para não conflitar com os testes que o lote 3c da 2026-12-14-26 migra; o formato `en` de valores e datas não muda.
  - **Quem decide:** as frases nomeiam a permissão pela tela de perfis: "quem tem Consumo e limites" / "someone with Usage and limits".
  - **Moeda e datas em pt-BR:** `Intl` com USD ("US$ 12,50") e datas pt-BR.
  - **Atalho `spend-limit`:** reconhecido só por `nameCode`, sem compatibilidade com a linha antiga em inglês (não há instalação em uso).
  - **`{permission}`:** o cliente troca um id conhecido de `PERMISSIONS` por `permission.<id>.name` em `serverErrorText`.
  - **Entram** as recusas 400 e 404 de `server/routes/usage-caps.ts`; **ficam fora** a Bot API, as recusas de permissão fora de gasto, limite, upload e perfis, os formatos en-US de outros módulos e as frases de disco da 2026-12-12-09 trilha B.
  - Testes vermelhos primeiro, como no plano; o `source-hashes.json` se regenera com `--record-hashes` se conflitar com a 12-09. Code Review pelo #10.

<a id="15-11-descartada"></a>

## 2026-12-15 — Mudança 2026-12-15-11 descartada: o lançador do Chrome no Windows sai com o modo local

- **Pergunta:** o caso do Windows do plano [`#plano-da-15-11`](#plano-da-15-11) falhou (PR #69, execução 49673599323): sem o lançador `.exe`, a reserva `.cmd` não abre o Chrome pelo agent-browser 0.45.0 e o bot fica sem navegador. A correção proposta era cair no navegador do motor.
- **Citação:** "No caso o modo client utiliza o navegador da maquina"; à pergunta "Posso descartar a 2026-12-15-11 […]? Isso fecha o PR #69 sem merge.", o usuário respondeu "Sim, descartar".
- **Escopo:** a 2026-12-15-11.
- **Efeito:**
  - a mudança fica `descartada`, sem código: com a 2026-12-14-26 o instalador do Windows não leva servidor nem motor de navegador ([spec](../contexts/servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md)), e o navegador dos bots roda no servidor da empresa; o lançador do Windows só serve ao modo local, que sai;
  - o PR #69 fecha sem merge; o teste do Windows e o ajuste de `verify-browser-identity.ts` ficam no histórico do PR;
  - quem desenvolve o modo servidor no Windows sem o `.exe` segue sem navegador do bot até a 2026-12-14-26; não há instalação em uso.

<a id="grok-bot-sai"></a>

## 2026-12-15 — A migração do Grok Bot sai inteira, numa remoção própria (2026-12-15-14)

- **Pergunta:** a 2026-12-14-20 trocaria só o título “Migrar do Grok Bot”, com a migração local ficando ([`#dependencias-da-12-09`](#dependencias-da-12-09), item 5). A sobra apontada na 2026-12-09-10 era o aviso da primeira abertura. O levantamento só de leitura mostrou que a função tem também o conector “DmzBot MCP” (`hand_off_task`, `task_status`), inerte desde a 2026-12-09-10 por depender do serviço de apps conectados, e que a 2026-12-14-26 tira as rotas no passo 4a.5, mas deixa a interface até o 6a ou o 7.
- **Citação:** "Quero remover o aviso e a função de importar do grok bot"; às perguntas de trilha e do conector, "Sim, remoção" e "Sai junto".
- **Escopo:** a nova 2026-12-15-14; a 2026-12-14-20; a 2026-12-14-26 (passo 4a.5).
- **Validade:** até a entrega da 2026-12-15-14.
- **Efeito:**
  - **2026-12-15-14**, remoção, Interface e desktop (toca Integrações e serviços auxiliares): saem o aviso e o anúncio, a importação, as rotas `/api/setup-import/grok*`, o conector e o handoff, as chaves `grokMove.*` e `settings.import.grok*`, a página `move-from-grok-bot` e o evento `grok_move_popup`; a rota genérica `/api/setup-import` fica para o 4a.5 da 14-26;
  - substitui o item 5 de `#dependencias-da-12-09` quanto ao Grok: a 2026-12-14-20 fica com os textos de Cloud do grupo de servidores em Dispositivos;
  - executa antes do passo 4a da 2026-12-14-26, com spec curta e plano em arquivo para aprovação do usuário; o grilling são as perguntas acima e as decisões do orquestrador abaixo;
  - **decisões do orquestrador:** a regra de backup de `grok-connector-key` fica (o arquivo pode existir em dados antigos; apagar dado é mudança separada); o id `grok-move-2026-11` fica em `DESKTOP_NOTICES` como retirado, como o `boat-credit-2026-11`; `removeOldCursorSignIn` sai junto, porque não há instalação em uso; os dados que a importação gravou nos bots ficam como dado comum deles.

<a id="foco-na-14-26"></a>

## 2026-12-15 — Foco na retirada do modo local depois da 12-09, da 14-18 e da 14-20

- **Pergunta:** com 22 mudanças abertas e o time dividido, em que concentrar os executores.
- **Citação:** "Após essas finalizarem 2026-12-12-09 2026-12-14-18 2026-12-14-20 vamos focar só na retirada do modo local"; à pergunta se a 2026-12-15-14 entra no foco, "Entra no foco".
- **Escopo:** 2026-12-14-26, 2026-12-15-14 e as demais abertas.
- **Validade:** até a entrega da 2026-12-14-26 ou até o usuário mudar.
- **Efeito:**
  - a 2026-12-12-09, a 2026-12-14-18 e a 2026-12-14-20 terminam; nenhuma outra mudança começa a execução;
  - a 2026-12-15-14 conta como preparação do passo 4a da 2026-12-14-26 e segue (spec e plano ao usuário, execução antes do 4a);
  - o plano curto da 2026-12-15-12, já feito só de leitura, fica guardado sem execução;
  - os executores que ficam livres vão à 2026-12-14-26: os lotes do passo 3 e o preparo só de leitura dos passos seguintes, sem tocar arquivo de passo em execução.

<a id="spec-e-plano-da-15-14"></a>

## 2026-12-16 — Spec e plano da 2026-12-15-14 aprovados

- **Pergunta:** aprovar a spec curta e o plano em arquivo da retirada do Grok Bot (branch `dev/2026-12-15-14-retirar-grok-bot`, commit `1871d5a9`): quatro commits (interface, servidor e `shared/`, desktop e scripts, documentação), cada um com a guarda `scripts/testing/grok-bot-retired.test.ts` vermelha antes, no molde da 2026-12-15-09; a lista de anúncios embutidos vazia, sem a variante `modal` nem a marca `grok`; a linha do registro ligada à spec no fechamento.
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-15-14.
- **Validade:** até a entrega da 2026-12-15-14.
- **Efeito:** a execução começa pelo plano, antes do passo 4a da 2026-12-14-26; a guarda de ausência é exceção aceita à regra "retirada pura não ganha teste de ausência" dos planos da 13-06 e da 14-26, como na 15-09; gate inteiro de remoção e Code Review pelo primeiro revisor livre.

<a id="preparo-4a-pontos-do-3b"></a>

## 2026-12-16 — Preparo do passo 4a da 2026-12-14-26: o que muda no 3b

- **Pergunta:** o preparo só de leitura do 4a (`preparo-4a.md` §6, scratch) achou testes que o preparo do 3b conta como migrantes, mas cujo módulo sai no 4a, e oito testes que usam o `SessionRegistry` de `server/sessions.ts`, que sai na 4a.8.
- **Citação:** decisão do orquestrador, dentro de [`#preparo-3b-3c-da-14-26`](#preparo-3b-3c-da-14-26) e do critério de M1 §3.2.
- **Escopo:** 2026-12-14-26, PRs 3b e 3c.
- **Validade:** até a entrega da 2026-12-14-26.
- **Efeito:**
  - `bot-move-places.e2e` (L2, sai com a 4a.5) e `email-signin` (L3, sai com a 4a.8) não migram: entram no ledger com o passo que os leva, como manda `#preparo-3b-3c-da-14-26`;
  - os oito testes de L2, L3, L6 e L7 que usam o `SessionRegistry` passam ao ajudante de sessão da fixture que o 3a cria (pareamento → sessão); o que não couber nele volta ao orquestrador, sem ajudante novo;
  - os demais pontos do preparo (divisão do 4a em fases e executores, folhas que se reduzem, `pair`, `desktopMainMover`, `desktop-viewer`, `cli-reach`) se decidem quando o 4a começar, contra a `main` de então.

<a id="14-18-installation"></a>

## 2026-12-16 — 2026-12-14-18: "installation" no inglês do limite de gasto

- **Pergunta:** as chaves novas `chat.notice.spendLimit` e `serverError.spend.limitReached` levam ao catálogo o inglês de sempre de `server/spend.ts` ("this workspace has reached its monthly spend limit…"), e o catálogo proíbe "workspace" (`words.test.ts`, `everyday-words.test.ts`). O executor também perguntou se `chat.error.askOwnerSpendLimit` ("Ask the owner…") entra.
- **Citação:** decisão do orquestrador, dentro de [`#plano-da-14-18`](#plano-da-14-18) e da regra de vocabulário do catálogo.
- **Escopo:** 2026-12-14-18; uma linha de `server/incidents.e2e.test.ts` (lote L4 do 3b da 2026-12-14-26).
- **Validade:** até a entrega da 2026-12-14-18.
- **Efeito:**
  - o inglês passa a "this installation has reached its monthly spend limit of {limit} — someone with Usage and limits can raise it under Settings → Spending", igual no catálogo, no `error` e na linha guardada; sem exceção na regra de vocabulário;
  - a 14-18 ajusta a linha de `server/incidents.e2e.test.ts` que espera o texto antigo; o 3b parte da `main` com ela, ou resolve o conflito de uma linha ficando com o texto novo;
  - `chat.error.askOwnerSpendLimit` muda só o texto, para quem tem Consumo e limites; o critério do botão em `FailedTurnFix.tsx` (`useOwnerOrAdmin`) fica, porque sai no passo 7.3 da 2026-12-14-26.

<a id="vermelho-herdado-da-12-09-a"></a>

## 2026-12-16 — 2026-12-12-09, trilha A: o vermelho herdado de `verification-docs` fica sem reescrever

- **Pergunta:** o Code Review aprovou `6df283a3..d2f9904f` da trilha A e apontou que o caso "docs/verification recipes cite things that exist" ficou vermelho de `82699cd7` (Tarefa 9, num intervalo já aprovado) até `a8342de8`, que o corrige; a branch já está no GitHub. Apontou também que uma imagem reprovada pelo scanner fica no pacote privado sem assinatura até a Tarefa 5 verificar a assinatura na VM.
- **Citação:** decisão do orquestrador, como em [`#nc-6-da-13-06`](#nc-6-da-13-06).
- **Escopo:** 2026-12-12-09, trilha A; a release.
- **Validade:** até a entrega da 2026-12-12-09.
- **Efeito:**
  - exceção à regra "cada commit verde" para os commits de `82699cd7` a `fd0fe75f`, sem reescrever: a branch foi empurrada e a correção está no próprio intervalo; o APROVADO do Code Review vale com ela;
  - nenhum outro commit das duas trilhas fica vermelho; o próximo caso volta ao executor antes do relatório, e o gate de cada tarefa inclui `verification-docs`;
  - nenhuma release é publicada antes da Tarefa 5 (o `install.sh` e o `update.sh` verificam a assinatura);
  - a trilha A não vira PR sozinha: o smoke do `docker.yml` precisa do `dbb82edf` da trilha B, e as duas se juntam na Tarefa 8.

<a id="plano-da-16-01"></a>

## 2026-12-16 — Plano curto da 2026-12-16-01: prompt volátil por seção

- **Origem:** análise de consumo de tokens no ambiente de teste (VM, 2026-12-15, 14:54–23:29 UTC, só leitura de `usage/2026-12.jsonl` e `native/*.ndjson`): ~91M tokens de entrada no Sonnet, 68% em turnos disparados por bots, limite de 5 horas atingido 20 vezes; 191 de 204 mensagens aos bots levaram o bloco volátil inteiro (70% dos bytes enviados), e cópias antigas dele ocupam ~11k tokens por chamada na mediana (p90 39k, máx. 70k); a skill `dmzbot-docs` (~7 KB) entrou em 154 delas porque o termo `dmzbot` casa com o nome do bot; o registro de uso grava `cacheWrite` e `reasoning` sempre 0.
- **Citação:** “Quero que estejam todos em uma mudança só” e “Confirmo” (trilha ajuste, registro e delegação a um executor), em 2026-12-16.
- **Trilha:** ajuste; o campo novo de `SendTurnInput` é opcional e interno, sem tabela, tela nem fronteira nova.
- **Escopo, em três partes, commits separados, nesta ordem:**
  1. medição: `server/drivers/claude.ts` e `server/usage-ledger.ts` repassam ao registro `cache_creation_input_tokens` e os tokens de raciocínio;
  2. skill: `server/skill-library.ts` e/ou `skills/dmzbot-docs/manifest.json` — menções e nomes de bots não ativam a `dmzbot-docs`; perguntas sobre o app continuam ativando;
  3. seções: `server/system-prompt.ts` e `server/index.ts` passam a lista das seções voláteis (`id`, rótulo, texto) num campo opcional de `SendTurnInput` (`server/contracts.ts`); `server/drivers/claude.ts` e `server/drivers/prompt-split.ts` guardam a impressão digital de cada seção na sessão viva e, num processo quente, enviam só as seções alteradas, com rótulo e a regra de que substituem a cópia anterior, e um aviso para a seção retirada.
- **Fica como hoje (bloco completo):** processo novo, depois de compactação, sessão reiniciada e turno sem a lista de seções.
- **Fora do escopo:** os demais drivers (Codex, ACP, Pi, OpenAI-chat) e levar as impressões digitais através de um relançamento do processo.
- **Critérios de aceite:**
  1. o registro de uso grava cache escrito e raciocínio de um turno do Claude;
  2. recado entre bots com “@DmzBot” não carrega a skill; “como configuro o DmzBot?” carrega;
  3. processo quente: só a disponibilidade mudou → a mensagem leva só essa seção; nada mudou → sem lembrete; turno de menção → só as menções; seção removida → aviso de retirada;
  4. processo novo e pós-compactação enviam o bloco completo e o prefixo cacheado não muda;
  5. verificação ponta a ponta na fixture isolada (`verify-dmz`): conversa entre dois bots com motor falso;
  6. gate local (`pnpm lint`, `pnpm typecheck`, testes focados) e CI verdes.
- **Depois do merge e da atualização do ambiente de teste:** o orquestrador repete a análise e compara com 2026-12-15; meta: lembrete médio de ~13 KB para ~1–2 KB nas conversas entre bots.
- **Execução:** um executor, branch `dev/2026-12-16-01-prompt-volatil-por-secao` em worktree próprio, um PR, aprovação do Code Review antes do merge; efeitos externos só push da branch, PR e CI.

<a id="escopo-da-16-01-todos-os-providers"></a>

## 2026-12-16 — 2026-12-16-01 vale para todos os providers

- **Citação:** “Quero que seja em todos os providers”, em 2026-12-16, depois de o orquestrador recomendar manter só o Claude.
- **Escopo:** 2026-12-16-01; substitui o “Fora do escopo: os demais drivers” do [plano curto](#plano-da-16-01). Continua uma mudança só, trilha ajuste, um executor, um PR.
- **Efeito no plano:**
  - parte 1 (medição): cada driver que recebe do engine cache escrito ou raciocínio passa a gravá-los; o que o engine não informa fica sem valor, sem estimativa;
  - parte 3 (seções) em todos os drivers que recebem `systemVolatile`: a comparação por seção fica num ponto comum em `server/drivers/prompt-split.ts`, usado pelo Claude (`claude.ts`), pelo ACP (`acp/session-system.ts`), pelo Pi (`pi-prompt.ts`), pelo Muse (`muse-code.ts`), pelo Codex (`codex-instructions.ts`/`codex.ts`) e pelo OpenAI-chat (`openai-chat.ts`/`openai-chat-replay.ts`); Antigravity e Grok são conferidos e entram se entregarem o bloco volátil;
  - os recibos e impressões digitais guardados em disco passam a ser por seção; um recibo antigo, só com o bloco inteiro, vale como ausente e leva ao bloco completo uma vez;
  - ordem dos commits: medição, skill, seções no Claude, helper comum com ACP/Pi/Muse, Codex, OpenAI-chat, Antigravity/Grok;
  - critério de aceite 3 e 4 valem para cada driver, com a CLI ou o servidor falso dele; o `verify-dmz` continua com o motor falso.

<a id="medicao-da-16-01"></a>

## 2026-12-16 — 2026-12-16-01: medição pelo registrador e campo `cacheWrite` no evento de uso

- **Origem:** relatório do executor (`relatorios/2026-12-16-01-executor.md`): o `cacheWrite` zerado vem de `server/usage-trace/recorder.ts`, que conhece o provider `claude` e não `claudeAgent`, e não conhece Pi, ACP, Muse nem Antigravity; o raciocínio do Claude é só estimativa do CLI.
- **Citação:** “Siga com a melhor opção para a solução”, em 2026-12-16, sobre o campo no evento de uso.
- **Escopo:** 2026-12-16-01, parte 1 (medição).
- **Efeito:**
  - o Claude grava o cache escrito e fica sem `reasoning`; o critério 1 passa a ser “cache escrito do Claude e raciocínio de quem o informa”;
  - a correção é em `server/usage-trace/recorder.ts`, com as chaves de provider erradas ou ausentes (decisão do orquestrador, dentro do plano);
  - campo opcional `cacheWrite?: number` em `thread.token-usage.updated` (`packages/phone-protocol/src/runtime-events.ts`, reexportado por `shared/runtime-events.ts`), aditivo: quem não o conhece ignora; cada driver que recebe o cache escrito do engine o preenche, e o recorder grava; sem derivar de `contextTokens`.

<a id="plano-da-16-04"></a>

## 2026-12-16 — Plano curto da 2026-12-16-04: ferramentas nativas na seleção dos bots Claude

- **Citação:** "Vamos prosseguir com ela, como ela vai funcionar ?" e "Aprovo", em 2026-12-16, ao plano abaixo. Abre uma exceção ao [foco na retirada do modo local](#foco-na-14-26) e passa à frente da 2026-12-12-09.
- **Trilha:** ajuste; sem rota, tabela nem campo novo.
- **Fato de base:** a documentação do Claude Code diz que um nome sem parênteses em `--disallowedTools` tira a ferramenta do contexto do modelo, e que `--tools` deixa só as nativas listadas (`[]` tira todas); as ferramentas MCP não mudam. O driver já usa os dois (`server/drivers/claude.ts`, `server/drivers/claude-unusable-tools.ts`).
- **Escopo:**
  1. `shared/tool-scope-support.ts`: `claudeAgent` passa a aceitar a seleção de nativas e de MCP;
  2. driver do Claude: excluir `native:<nome>` acrescenta o nome às ferramentas negadas; permitir só algumas nativas, ou nenhuma, vira a lista de `tools`; excluir `native:*` vira a lista vazia; a exclusão sempre vence;
  3. a seleção só restringe: a lista de um turno de convidado (`GUEST_CLAUDE_TOOLS`) e a da conta (`config.tools`, `config.disallowedTools`) continuam valendo, por interseção; as ferramentas que nenhum bot usa continuam fora;
  4. tela (`ToolSelectionCard`): some o aviso de que o Claude não limita nativas, o exemplo passa a ser do Claude, e um nome nativo não reconhecido gera um aviso que não impede salvar;
  5. `docs/tool-selection.md` e os textos nos catálogos de idioma.
- **Fora do escopo:** Codex e os demais motores, escolha por caixas de seleção, catálogo e perfis (2026-12-16-03).
- **Critérios de aceite:**
  1. com `native:WebSearch` excluída, o CLI recebe a ferramenta como negada; com só `native:Read` permitida, recebe só ela; com `native:*` excluída, nenhuma nativa, e as MCP permitidas continuam;
  2. um bot sem seleção lança o CLI com os mesmos argumentos de hoje;
  3. turno de convidado e conta com lista própria nunca ganham ferramenta pela seleção;
  4. mudar a seleção vale no turno seguinte, com o processo da conversa relançado e a conversa retomada;
  5. a tela avisa do nome não reconhecido;
  6. tokens do prompt medidos antes e depois com o CLI real, e o resultado no PR;
  7. gate local e CI verdes.
- **Execução:** depois do merge da 2026-12-16-01, que toca `server/drivers/claude.ts`; Sonnet 5.5 em sessão separada, teste primeiro, branch `dev/2026-12-16-04-nativas-no-claude`, um PR; o agente principal planeja, revisa, mede e faz o merge.

<a id="toolsearch-na-16-04"></a>

## 2026-12-21 — 2026-12-16-04: o ToolSearch fica na seleção de nativas (Q399)

- **Citação:** "Aprovo", em 2026-12-21, à opção B: o ToolSearch é o carregador, não uma capacidade.
- **Decisão:** o driver do Claude mantém o `ToolSearch` em `--tools` sempre que a seleção listar nativas ou excluir `native:*`; ele só sai com `native:ToolSearch` excluída explicitamente; a lista de um turno de convidado e a da conta ficam como hoje. A tela e `docs/tool-selection.md` explicam que o `ToolSearch` fica e por quê, e que o ganho vem de permitir só as nativas usadas.
- **Fato medido:** Claude Code 2.1.353 contra servidor falso local, primeiro pedido de um bot com os servidores agents, browser e data, em bytes. Sem `ToolSearch` em `--tools`, a CLI envia todas as ferramentas MCP.

| Seleção | Pedido | Ferramentas |
| --- | --- | --- |
| nenhuma (como antes) | 56.551 | 11 (16.523) |
| excluir `native:WebSearch` | 56.540 | 11 (16.523) |
| `--tools Bash,Read,Edit,Write`, sem `ToolSearch` | 105.329 | 59 (69.091) |
| `--tools Read`, sem `ToolSearch` | 99.818 | 56 (64.223) |
| `--tools ""` | 97.779 | 55 (62.184) |
| `--tools Read,ToolSearch` | 42.430 | 6 (5.204) |

- **Critério 1 emendado:** com `native:WebSearch` excluída, o CLI a recebe como negada; com só `native:Read` permitida, recebe `Read` e `ToolSearch`; com `native:*` excluída, só o `ToolSearch`; as ferramentas MCP permitidas continuam, adiadas.

<a id="descarte-da-16-02"></a>

## 2026-12-16 — 2026-12-16-02 descartada

- **Citação:** "Quero remover essa mudança 16-02".
- **Escopo:** 2026-12-16-02; nada dela chegou à `main` nem ao GitHub.
- **Efeito:**
  - as entradas [plano](#plano-da-16-02), [MCP na 16-02](#mcp-na-16-02) e a parte da 16-02 em [impedimentos](#impedimentos-da-16-02) ficam só como histórico;
  - um bot continua sem restringir as ferramentas de outros pela `app_settings`; a pessoa faz isso na tela;
  - a 2026-12-16-03 e a 2026-12-16-04 continuam abertas; a 16-03 dependia da 16-02, e essa dependência se revê no grilling dela.

<a id="plano-da-16-02"></a>

## 2026-12-16 — Plano curto da 2026-12-16-02 e registro da 2026-12-16-03

- **Origem:** pedido do usuário de delimitar as ferramentas de cada bot e de ter uma ferramenta para um bot configurar as de outros, “isso se já não existir”. Levantamento do orquestrador: a tela já tem a seleção de ferramentas (`toolScope`, Allow/Exclude com `native:*`, `mcp:<servidor>:<ferramenta>`) e as skills nativas por bot; a `app_settings` só alcança os 5 grupos de `toolsOff` (`bots.tools`), `bots.settings` e `bots.skills`, com `bots.manage` e `bots.trust` para ampliar. A 2026-12-13-12 cobre só recursos externos (Q262), sem sobreposição.
- **Citação:** “Prossiga”, em 2026-12-16, às recomendações: um bot restringe livremente e amplia só com `bots.trust`; registrar a 16-02 como ajuste, já, e a 16-03 como feature, começando pelo grilling.
- **2026-12-16-02 (ajuste), escopo:**
  - duas entradas novas por bot na `app_settings` (`server/app-settings/`), em um ou vários bots de uma vez, como `bots.tools`: a seleção de ferramentas (`toolScope`, validada como na tela, `shared/tool-scope.ts`) e as skills nativas do Claude Code (`server/native-skill-choices.ts`);
  - permissão: `bots.manage`; um valor que amplia o que o bot alcança (tirar de Exclude, pôr em Allow, voltar a “todas as ferramentas”, religar uma skill nativa) também exige `bots.trust` (`settingNeeds` em `server/app-settings/permissions.ts`);
  - aplica na hora, com Desfazer e a linha em Atividade, como as entradas existentes; o efeito vale a partir do próximo turno do bot;
  - um valor que deixaria o bot sem conseguir rodar (motor que não confirma a configuração MCP estrita exigida por `toolScope` em `server/drivers/claude.ts`) é recusado com o motivo;
  - documentação: `docs/tool-selection.md` ganha como pedir a um bot; sem tool nova e sem mudar o schema de `app_settings` (o `tools/list` dos agentes é fixado por `server/drivers/agents-catalog-wire.test.ts`).
- **Critérios de aceite:**
  1. com `bots.manage`, um bot exclui `native:edit` de outro bot pela `app_settings` e o próximo turno do outro bot sai sem Edit (CLI falso do Claude);
  2. a mesma chamada sem `bots.manage` é recusada; ampliar sem `bots.trust` é recusado, restringir não;
  3. desligar uma skill nativa pela `app_settings` vale no próximo turno; religar exige `bots.trust`;
  4. vários bots numa chamada; Desfazer volta o valor anterior; a linha aparece em Atividade;
  5. valor inválido (seletor desconhecido, curinga parcial) é recusado com a mensagem da tela;
  6. gate local e CI verdes; verificação na fixture isolada (`verify-dmz`).
- **Execução:** executor #2, branch `dev/2026-12-16-02-ferramentas-por-app-settings`, um PR, revisão do Code Review; independente da 2026-12-16-01 (arquivos diferentes).
- **2026-12-16-03 (feature):** perfis de ferramentas por papel e sugestões pelo uso; grilling com o usuário antes da spec; levantamento só de leitura pelo executor #5 enquanto isso; avaliar a relação com a 2026-12-13-11 (estrutura da empresa).

<a id="mcp-na-16-02"></a>

## 2026-12-16 — 2026-12-16-02 inclui os servidores MCP do bot

- **Citação:** “Nessa mudança de ferramentas deve incluir mcps também”, em 2026-12-16.
- **Escopo:** 2026-12-16-02.
- **Efeito no plano:**
  - além dos seletores `mcp:<servidor>:<ferramenta>` do `toolScope`, que já fazem parte da seleção, a `app_settings` passa a cobrir quais servidores MCP o bot recebe (`Bot.mcpServers`, o cartão Servidores MCP do bot; ausente = todos), em um ou vários bots;
  - tirar um servidor restringe (`bots.manage`); dar um servidor ao bot, ou voltar a “todos”, amplia e exige também `bots.trust`;
  - fica fora: criar, configurar, autenticar ou remover servidores MCP, que seguem pela ferramenta `mcp_server`;
  - critério de aceite novo: um bot tira um servidor MCP de outro pela `app_settings` e o próximo turno do outro sai sem esse servidor; dar o servidor sem `bots.trust` é recusado.

<a id="impedimentos-da-16-02"></a>

## 2026-12-16 — Impedimentos da 2026-12-16-02, catálogo na 16-03 e registro da 16-04

- **Origem:** relatório do executor #2 (`relatorios/2026-12-16-02-executor.md`): (1) o Claude só aceita seleção de MCP (`shared/tool-scope-support.ts:7`); excluir `native:` faz o turno falhar em `assertToolScopeSupported`; (2) `server/routes/bot-patch.ts` recusa com 409 toda ampliação de `toolScope` e `mcpServers` vinda de loopback sem Origin enquanto algum bot trabalha, o que inclui a `app_settings` e o Desfazer de uma restrição. E o pedido do usuário: “a seleção tem que ficar em um catálogo estruturado e organizado”.
- **Citação:** “Todas recomendações”, em 2026-12-16.
- **Efeito:**
  - impedimento 1, opção A: a 16-02 mantém o escopo; nos motores com seleção nativa a exclusão de `native:` vale; num bot Claude ela é recusada com o motivo da tela, e o critério 1 passa a ser: num bot Claude, excluir uma ferramenta MCP (`mcp:<servidor>:<ferramenta>`) tira-a do próximo turno; num motor com seleção nativa (Pi, driver falso), excluir `native:edit` a tira; o mesmo valor num bot Claude é recusado;
  - o suporte a nativas no Claude vira a 2026-12-16-04 (ajuste), depois do merge da 2026-12-16-01;
  - impedimento 2, opção B: pela `app_settings` um bot só restringe (`toolScope`, `mcpServers`, skills nativas); ampliar e desfazer uma restrição ficam na tela, com a pessoa; a invariante da rota não muda; os critérios 2, 3 e 4 e o da `mcp-na-16-02` passam a exigir a recusa de toda ampliação vinda da `app_settings`, com o motivo apontando a tela, e o Desfazer da entrada é recusado do mesmo modo quando amplia; `bots.trust` não entra nesta mudança;
  - catálogo: a 2026-12-16-03 cria o catálogo estruturado (nativas do motor, ferramentas do DmzBot por grupo, servidores MCP e suas ferramentas, skills; descrição e custo aproximado em tokens), base dos perfis por papel; a relação com o catálogo de recursos externos da 2026-12-13-12 se decide no grilling dela; na 16-02, o `get` das entradas novas devolve as opções disponíveis para o bot agrupadas por essas origens, sem dado novo.

<a id="windows-fora-do-ci"></a>

## 2026-12-16 — O Windows sai do CI até o fim das mudanças (`CI_WINDOWS=off`)

- **Pergunta:** como deixar o gate completo mais rápido. Nas execuções medidas, o CI levou de 12 a 13 minutos sem Windows e 23 e 34 minutos com ele, porque os shards do Windows são mais lentos e ocupam a cota de jobs simultâneos.
- **Citação:** "Eu quero tirar o windows pois não vamos usar client windows por agora isso será lá pro final de todas as mudanças".
- **Escopo:** o CI de todos os PRs, e a verificação do Windows antes de marcar pronto.
- **Validade:** até o trabalho do cliente Windows começar, no fim das mudanças; aí `CI_WINDOWS` volta a `on` e uma execução completa mostra o que quebrou no intervalo.
- **Efeito:**
  - substitui [#windows-no-ci](#windows-no-ci): variável `CI_WINDOWS=off` em 2026-12-16; nenhum job do Windows do `ci.yml` roda, e o rótulo `windows` deixa de valer;
  - o aviso `verify Windows locally` do job `static` não trava o PR: a verificação local do Windows fica dispensada, e o corpo do PR registra "Windows não verificado" com o motivo do aviso. Dispensa de teste não é teste aprovado;
  - a exceção de [#browser-identity-windows-vermelho](#browser-identity-windows-vermelho) fica sem efeito enquanto o job não roda.

<a id="plano-da-16-06"></a>

## 2026-12-16 — Plano curto da 2026-12-16-06: doze shards Linux no CI

- **Pergunta:** aprovar o plano curto para encurtar o gate completo depois de [#windows-fora-do-ci](#windows-fora-do-ci). Com os tempos de três execuções reais, a simulação leva o shard mais longo de 461 s para 340 s de testes; atualizar os pesos não ajuda.
- **Citação:** "Prossiga dispare outro sonnet 5.5 medium para executar".
- **Escopo:** 2026-12-16-06; uma sessão separada com o Sonnet 5.5, em esforço médio, executa, e o orquestrador planeja e revisa antes do push.
- **Validade:** até a entrega da 2026-12-16-06.
- **Efeito:**
  - `VITEST_SHARDS["ubuntu-latest"]` passa de 8 para 12; Windows, macOS e os subconjuntos não mudam;
  - os testes que fixam o número mudam primeiro; `docs/ci.md`, o modelo de PR e os comentários acompanham; `pull-requests.md` deixa de chamar o repositório de privado e com cota paga;
  - fora: dividir os testes mais lentos e atualizar os pesos;
  - aceite: o CI completo do próprio PR abaixo de 11 minutos, contra 12 a 13 de antes; se não ficar, o resultado volta ao usuário antes do merge.

<a id="testes-da-15-14-no-ci"></a>

## 2026-12-16 — Os testes dos módulos relacionados da 2026-12-15-14 rodam no CI

- **Pergunta:** dispensar, no gate local da 15-14, os testes que importam os módulos mudados e deixar essa cobertura para o CI completo do PR. Na VM, uma rodada ampla de cerca de 1 h e outra de cerca de 20 min foram encerradas sem terminar.
- **Citação:** "Esses testes locais está demorando demais rode eles no github actions".
- **Escopo:** 2026-12-15-14.
- **Validade:** até a entrega da 2026-12-15-14.
- **Efeito:** na VM ficam lint, typecheck, catálogos, `check:electron`, os testes alterados pela mudança, `src/locales/` e a guarda; o resto roda no PR com `full-ci`, e o merge segue exigindo o CI verde. Dispensa de teste não é teste aprovado.

<a id="retirada-nao-piora-respostas"></a>

## 2026-12-16 — A retirada do modo local não pode piorar as respostas

- **Pergunta:** nenhuma; requisito trazido pelo usuário durante o passo 3b da 2026-12-14-26.
- **Citação:** "Essa remoção do modo local não deve impactar na qualidade das respostas".
- **Escopo:** 2026-12-14-26.
- **Validade:** até a entrega da 2026-12-14-26.
- **Efeito:** cada achado diz se afeta respostas. O que afeta é levado ao usuário com proposta de correção antes do passo 4b, que apaga o modo local.

<a id="respostas-antes-do-4b"></a>

## 2026-12-16 — Três correções de respostas antes do passo 4b

- **Pergunta:** (1) rotinas e webhooks agem sem pessoa e perdem ferramentas, e a correção está na 2026-12-14-28, planejada para depois da 2026-12-14-26: antecipar só essa parte; (2) o DmzBot da pessoa não nasce Chief e não lê nem marca notificações: liberar as notificações, porque nascer Chief é escolha de produto; (3) o bot só sabe do teto de gasto quando ele já foi atingido: informar a folga.
- **Citação:** "Aprovo", em resposta a "Você aprova as três recomendações?".
- **Escopo:** 2026-12-14-28 (só a Tarefa 10), 2026-12-16-21 e 2026-12-16-22.
- **Validade:** até a entrega das três, antes do passo 4b da 2026-12-14-26.
- **Efeito:**
  - a Tarefa 10 da 2026-12-14-28 (rotinas e webhooks com autor) sai antes do 4b; o resto dela continua depois da 2026-12-14-26;
  - a 2026-12-16-21 corrige só as notificações (B6); o DmzBot da pessoa continua sem nascer Chief (B5);
  - a 2026-12-16-22 faz o bot receber a folga do teto no modo servidor (A1);
  - a aprovação é da direção e da ordem; o plano de cada correção ainda vai ao usuário.

<a id="planos-da-16-21-e-16-22"></a>

## 2026-12-16 — Planos curtos da 2026-12-16-21 e da 2026-12-16-22

- **Pergunta:** aprovar os dois planos, incluindo mostrar só o percentual do teto a quem não tem `usage.manage`.
- **Citação:** "Aprovo, mas isso é totalmente ajustável e escalável depois?"; depois da resposta, "Prossiga".
- **Escopo:** 2026-12-16-21 e 2026-12-16-22, cada uma em PR próprio, depois do merge do PR #77.
- **Validade:** até a entrega das duas.
- **Efeito:**
  - **16-21:** o DmzBot lista e marca só as notificações que a própria pessoa vê no app, com a marca de lida dela; só na conversa privada e em turno pedido por ela; aprovações, perguntas e falhas seguem sem poder ser marcadas pelo chat;
  - **16-22:** em conversa privada, com `usage.manage`, o bot recebe os valores exatos do teto; nos demais casos, só o percentual usado, sem valores; teto atingido segue avisado como antes;
  - teste vermelho antes, no modo servidor, com uma segunda pessoa que não pode ver os dados da primeira; sem migração nem dependência nova;
  - os dois limites de escala já existentes viram a 2026-12-16-24 e a 2026-12-16-25, sem plano aprovado.

<a id="correcoes-antes-do-4b-em-paralelo"></a>

## 2026-12-17 — Correções antes do passo 4b, com executores em paralelo

- **Pergunta:** executar as cinco correções (salas, memória, autoria de rotinas, webhooks e eventos de app, diagnóstico e configurações pelo bot, notas por conversa), tirar o `publish_page` dos bloqueios do 4b e manter como estão o “Sobre você” fora das salas e o token de script agindo como a pessoa.
- **Citação:** "pode orquestrar a execução dessas tarefas e essas correções com diferentes executores em paralelismo, sem conflitos, onde for possível. Os executores deverão estar em seções separadas e com remote control ativo."
- **Escopo:** 2026-12-16-07, 2026-12-16-15, 2026-12-17-01, 2026-12-17-02, o PR P0 da 2026-12-14-28 e os passos restantes do plano aprovado da 2026-12-14-26.
- **Validade:** até a entrega da 2026-12-14-26.
- **Efeito:**
  - **16-07, salas:** o passo de meta age por quem criou a meta, e o trabalho repassado em sala é de quem pediu, inclusive para adiantar e parar; só essa pessoa ou quem gerencia bots para. Meta de rotina fica para depois da autoria;
  - **16-15, memória:** a captura pendente volta depois do reinício, e a arrumação diária alcança a camada de cada pessoa e de cada sala, sem misturá-las; a consolidação entre conversas segue desligada; histórico e desfazer da camada ficam para depois, porque pedem tela;
  - **17-01, diagnóstico e configurações pelo bot:** no modo servidor valem para o turno de quem tem `server.manage`, conferido a cada pedido; rotina, convidado e trabalho de outro bot seguem recusados;
  - **17-02, notas por conversa:** voltam nas conversas privadas, dentro da camada da própria pessoa; conversa principal, salas e rotinas como hoje;
  - **14-28, P0:** aprovada a proposta que está no plano;
  - a 2026-12-16-19 (`publish_page`) deixa de bloquear o 4b: nada no desktop atual envia o acesso, e a ferramenta já não funciona no modo local;
  - cada correção em branch e PR próprios, teste vermelho antes, sem migração nem dependência nova; a 17-02 começa depois da 16-15, porque as duas mexem na memória;
  - o Chief inicial sem dono (E1) e o reenvio do bloco por turno (E2) ainda vão ao usuário.

<a id="retirada-nao-perde-funcionalidade"></a>

## 2026-12-17 — A retirada do modo local não tira funcionalidade

- **Pergunta:** parar de criar a rotina "Keep an eye on my day" no modo servidor, onde ela nasce num bot sem dono, e deixar o resumo por pessoa para uma mudança futura?
- **Citação:** "Sim, basicamente não devemos perder nenhuma funcionalidade de experiência de uso. Toda essa mudança é para exclusivamente tirarmos o modo local."
- **Escopo:** 2026-12-14-26 e as correções que saem antes do passo 4b.
- **Validade:** até a entrega da 2026-12-14-26.
- **Efeito:**
  - amplia `#retirada-nao-piora-respostas`: o que a pessoa usa no modo local e falta no modo servidor precisa de solução antes do 4b, que apaga o modo local;
  - a rotina automática deixa de nascer no bot sem dono. Como o critério não admite perder o resumo do dia, o resumo por pessoa vem antes do 4b, com plano próprio para aprovação;
  - um inventário compara os dois modos; cada falta ganha linha no registro e proposta;
  - o que o usuário já aprovou retirar no grilling da 2026-12-14-26 continua saindo.

<a id="paridade-antes-do-4b"></a>

## 2026-12-17 — Paridade do modo servidor antes do passo 4b

- **Pergunta:** "Você aprova executar A, B e E, preparar os planos de C e D, e aceitar a perda da importação de cookies e do painel nativo do navegador?", sobre as 21 perdas do inventário de paridade.
- **Citação:** "Aprovo".
- **Escopo:** o inventário no [ledger da 2026-12-14-26](../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/ledger.md); as mudanças 2026-12-17-05 a 2026-12-17-17 e as abertas entre a 2026-12-16-08 e a 2026-12-16-20, menos a 2026-12-16-19.
- **Validade:** até a entrega da 2026-12-14-26; tudo isto vem antes do passo 4b.
- **Efeito:**
  - **A, correções pequenas:** 17-05 (conta no desktop e o próprio nome), 17-06 (cartão do X), 17-07 (avisos na sala); conversa apagada em todas as janelas entra na 16-08, e departamento vazio, na 16-12;
  - **B, o que hoje só um administrador consegue:** 17-08 (chamada de voz e transcrição), 17-09 (configurar o próprio bot), 17-10 (salas que a pessoa criou, retornos e limite do provedor), 17-11 (nível de aprovação "Custom", só para quem tem `bots.trust`); cada PR com revisão de segurança;
  - **C e D, só o plano curto por enquanto:** 17-12 (foto), 17-13 (histórico, desfazer e arrumar da memória), 17-14 (um Chief por departamento), 17-15 (chamada pelo Codex), 17-16 (resumo do dia por pessoa) e 17-17 (importar do Claude Code e do Codex); o código espera a aprovação de cada plano;
  - **E, já registradas:** 16-08 a 16-18 e 16-20 que seguem abertas;
  - **perdas aceitas:** importar cookies do navegador da pessoa (C-16) e o painel nativo do navegador no desktop, com passkeys e "meu Chrome" (C-17); fica a tela transmitida do navegador do servidor.

<a id="planos-de-paridade"></a>

## 2026-12-17 — Planos de paridade e conexões próprias antes do passo 4b

- **Pergunta:** "Você aprova executar os planos da foto, do Chief por departamento, do histórico da memória, da importação e do resumo do dia sem e-mail e agenda, preparar o plano das conexões próprias para antes do 4b, deixar só quem gerencia bots desfazer e arrumar a memória da sala, e ficar sem a chamada pelo Codex até a 2026-12-14-27?"
- **Citação:** "Aprovo, mas vamos perder alguma coisa relevante?" (a pergunta foi respondida na conversa).
- **Escopo:** 2026-12-17-12, 13, 14, 16 (opção A), 17 e 21; a 2026-12-17-15 fica para depois da 2026-12-14-27.
- **Validade:** até a entrega da 2026-12-14-26.
- **Efeito:**
  - o código da 17-12, 17-13, 17-14, 17-16 (opção A) e 17-17 está aprovado, conforme cada plano;
  - 2026-12-17-21: só o plano por enquanto; o código espera aprovação própria, e a entrega vem antes do passo 4b;
  - memória da sala: os membros veem o histórico, e só `bots.manage` desfaz e arruma;
  - perda temporária aceita: a chamada de voz pelo plano do Codex, até a 2026-12-14-27.

<a id="conexoes-proprias"></a>

## 2026-12-17 — Conexões próprias da pessoa antes do passo 4b

- **Pergunta:** "Você aprova executar as conexões próprias em 4 PRs antes do 4b, com essas quatro recomendações?", sobre o [plano da 2026-12-17-21](../contexts/provedores-e-ferramentas/plans/2026-12-17-conexoes-proprias.md).
- **Citação:** "Aprovam."
- **Escopo:** 2026-12-17-21, PRs 1 a 4 do plano.
- **Validade:** até a entrega da 2026-12-14-26; os quatro PRs vêm antes do passo 4b.
- **Efeito:**
  - a conexão vale nos bots da própria pessoa e no DmzBot dela; em bot de outra pessoa, só depois de ela liberar aquele bot, com aviso de que o dono o configura;
  - e-mail e agenda são sempre conectados por cada pessoa, nunca pela empresa para todos; caixa compartilhada volta com a 2026-12-13-12;
  - desativar a pessoa revoga as conexões dela;
  - a instalação usa um id próprio, sorteado uma vez e mantido pela 2026-12-13-12 (emenda à Q270);
  - a tela avisa a quem conecta que quem controla a conta Composio da empresa alcança as conexões por fora do DmzBot.

<a id="cinco-pontos-antes-do-4b"></a>

## 2026-12-17 — Cinco pontos de paridade e privacidade antes do passo 4b

- **Pergunta:** "Você aprova esses cinco pontos?", sobre: conexões próprias só com a caixa de isolamento ligada; dono poder apagar o próprio bot quando ninguém mais tiver conversas com ele; quem gerencia bots deixar de ver decisões de conversas privadas alheias; skill em todos os bots da própria pessoa, inclusive os futuros; "lembre disso" de qualquer membro na sala.
- **Citação:** "Aprovo"
- **Escopo:** 2026-12-17-21, 2026-12-17-25, 2026-12-17-27, 2026-12-17-28 e 2026-12-17-29.
- **Validade:** até a entrega da 2026-12-14-26; tudo antes do passo 4b.
- **Efeito:**
  1. **Conexões próprias (17-21):** só funcionam em servidor com a caixa de isolamento (`DMZ_BOT_BOX`) ligada; sem ela, a tela diz o motivo e nada conecta.
  2. **Apagar o próprio bot (17-29):** o dono apaga sem `bots.manage` quando ninguém mais tem conversas com o bot; havendo conversas de outra pessoa, continua exigindo `bots.manage`.
  3. **Atividade do bot (17-25):** quem tem `bots.manage` deixa de ver decisões tomadas em conversas privadas de outras pessoas.
  4. **Skill em todos os bots (17-27):** volta para os bots da própria pessoa, inclusive os que ela criar depois; nunca alcança bot alheio.
  5. **Memória da sala (17-28):** "lembre disso" de qualquer membro que lê a sala grava na memória da sala; desfazer e arrumar seguem com `bots.manage`. Altera, só para a camada de sala, o item 2 da decisão sobre a Q195 (2026-12-13-05, Tarefa 3).

<a id="fim-da-chamada-de-voz"></a>

## 2026-12-17 — A chamada de voz termina na tela quando o bot ou a conversa é excluído

- **Pergunta:** "Você aprova corrigir o fim da chamada de voz quando o bot ou a conversa é excluído, parando o microfone e avisando só quem estava na chamada?"
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-16-23.
- **Validade:** até a entrega da 2026-12-14-26; vem antes do passo 4b.
- **Efeito:** o quadro de fim da chamada chega só à conexão que já recebia aquela chamada; o microfone para também quando o bot some da tela; a mensagem com o motivo volta se o modo local a mostra.

<a id="cofres-por-pessoa"></a>

## 2026-12-17 — Senhas de cartão e caixa de e-mail só de quem as salvou

- **Pergunta:** "Você aprova corrigir já as senhas salvas por cartão, para servirem só a quem as salvou, e corrigir a caixa de e-mail por pessoa logo depois da primeira parte das conexões próprias?"
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-17-34 (senhas por cartão) e 2026-12-17-35 (caixa de e-mail IMAP).
- **Validade:** até a entrega da 2026-12-14-26; as duas vêm antes do passo 4b.
- **Efeito:**
  - **senhas por cartão, já:** a salva numa conversa privada serve só a quem a salvou e só ali; sala, rotina sem pessoa e conversa compartilhada usam só as da empresa; admin não vê as dos outros. As já gravadas sem dono continuam da empresa;
  - **caixa de e-mail, depois do PR 1 da 2026-12-17-21:** um cofre por pessoa, com as regras das conexões próprias (`#conexoes-proprias` e `#cinco-pontos-antes-do-4b`), inclusive a caixa de isolamento ligada. Caixa já gravada sem dono não vai a ninguém; a tela avisa e nada é apagado sozinho. Rotina fica sem essa caixa até o PR 3 da 2026-12-17-21.

<a id="dono-configura-o-proprio-bot"></a>

## 2026-12-17 — O dono configura o próprio bot por inteiro, na tela e conversando

- **Pergunta:** "Você aprova liberar esses ajustes ao dono do bot na tela e na conversa, corrigir a ordem dos bots e manter a busca no X só com quem gerencia bots?"
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-17-32.
- **Validade:** até a entrega da 2026-12-14-26; vem antes do passo 4b.
- **Efeito:**
  - o dono sem `bots.manage` muda, na tela e na conversa: `voiceNotes`, `voiceNoteEveryReply`, `memoryEnabled`, `memoryUpkeep`, `memoryLearnAboutMe`, `browser`, `recordBrowserSteps`, `cacheKeepWarm`, `helperModel` e `parkDirectMessages`;
  - pedindo ao bot, o dono faz o que a tela já permite: skills do próprio bot, aparência, estilo de resposta, arquivar, fixar e os fluxos que ele salvou. Só em pedido dele, na conversa dele e em bots dele; colega, sala, rotina e webhook seguem como antes;
  - a ordem dos bots pedida na conversa passa a ser a de quem pediu;
  - `xResearch` segue em `bots.manage`, por gastar chave paga da empresa;
  - não mudam: modo de aprovação, pasta, computador e `autoStartVps` (`bots.trust`), departamentos e apagar bot pela conversa (Q196).
- **Substituída em parte em 2026-12-28:** o dono continua mudando esses campos, mas não abre além do limite posto por quem gerencia o bot, e não acrescenta exceções a um perfil de capacidades posto por quem gerencia ([2026-12-28-04](registro/2026-12-28-04.md)).

<a id="cli-e-avisos-do-chief"></a>

## 2026-12-17 — O que a linha de comando e os avisos do Chief perdem com a retirada do modo local

- **Pergunta:** "Posso seguir as três recomendações: (1) desenhar `team apply`/`export` dentro do contêiner, (2) retirar os comandos de token do CLI e (3) aceitar a saída dos avisos do Chief?"
- **Citação:** "Pode"
- **Escopo:** 2026-12-14-26 (passo 5) e 2026-12-17-42.
- **Validade:** até a entrega da 2026-12-14-26.
- **Efeito:**
  1. **Equipe por arquivo (2026-12-17-42):** `team apply` e `team export` continuam só dentro do contêiner do servidor, em nome de uma pessoa e com registro na atividade. Está aprovado desenhar; por ser caminho privilegiado novo, o desenho volta ao usuário antes do código. O token de script continua sem permissão administrativa.
  2. **Tokens no CLI:** `token create`, `token list` e `token revoke` saem no passo 5, com mensagem que aponta "Minha conta". Revê o item 5.1 do plano e a lista "Fica" da spec: criar token exige sessão com reautenticação recente, e o `login` do CLI sai no mesmo passo.
  3. **Avisos do Chief:** no modo servidor não voltam as linhas "Waiting on your approval", "got your approval", "request was denied", "Nobody answered" e "needs your input"; o cartão na conversa do Chief mostra o pedido e o desfecho.

<a id="falhas-dos-bots-da-pessoa"></a>

## 2026-12-17 — O DmzBot de cada pessoa cuida das falhas dos bots dela

- **Pergunta:** "Posso abrir essa correção, para entrar antes do passo 4b, com o DmzBot de cada pessoa tentando de novo e avisando sobre falhas só dos bots dela?"
- **Citação:** "Pode"
- **Escopo:** 2026-12-17-43.
- **Validade:** até a entrega da 2026-12-14-26; a correção vem antes do passo 4b.
- **Efeito:**
  - no modo servidor, quando a pessoa não tem Chief, o turno falho de um bot dela ganha a tentativa automática única que o modo local dá, e o DmzBot dela recebe o aviso de como terminou;
  - o DmzBot da pessoa continua sem nascer Chief ([decisão](#respostas-antes-do-4b)) e não ganha outro poder de Chief;
  - vale só para os bots da própria pessoa; o que falhou na conversa de outra pessoa não chega a ele.

<a id="postiz-na-rede-da-empresa"></a>

## 2026-12-17 — O Postiz na rede da empresa, liberado por um administrador

- **Pergunta:** "Posso registrar essa mudança, com a liberação do endereço do Postiz feita só por administrador?"
- **Citação:** "POde"
- **Escopo:** 2026-12-17-44.
- **Validade:** até a entrega da 2026-12-17-44.
- **Efeito:**
  - está aprovado registrar e desenhar; por abrir exceção num bloqueio fixo da ADR 0012, o desenho volta ao usuário antes do código;
  - direção do desenho: só um administrador libera, e só o endereço exato do Postiz da empresa; o resto da máquina e da rede privada segue bloqueado.

<a id="login-da-empresa-so-de-quem-comecou"></a>

## 2026-12-17 — O login de MCP da empresa só termina com quem o começou

- **Pergunta:** "Posso abrir essa correção, para que o login de MCP da empresa só termine no navegador do administrador que o começou?"
- **Citação:** "Pode"
- **Escopo:** 2026-12-17-45.
- **Validade:** até a entrega da 2026-12-14-26; a correção vem antes do passo 4b.
- **Efeito:**
  - no modo servidor, o retorno do login só troca o código na sessão do administrador que o começou; em outra sessão, ou sem sessão, nada é pedido ao provedor nem guardado;
  - quem usa o DmzBot por um endereço diferente do `DMZ_PUBLIC_URL` vê o aviso e refaz o login pelo endereço oficial.

<a id="rotina-so-do-autor-na-lista"></a>

## 2026-12-17 — A rotina num bot compartilhado aparece só ao autor e a quem gerencia bots

- **Pergunta:** "Posso abrir a correção para que a rotina criada num bot compartilhado apareça só ao autor e a quem gerencia bots?"
- **Citação:** "Prossiga com oque for a opção recomendada que atenda os criterios"
- **Escopo:** 2026-12-17-46.
- **Validade:** permanente no modo servidor; a correção vem antes do passo 4b da 2026-12-14-26.
- **Efeito:**
  - o nome, o prompt, a agenda e o estado da rotina deixam de aparecer aos colegas que usam o mesmo bot; o autor sempre a vê, e quem tem `bots.manage` continua podendo pausá-la ou assumi-la;
  - as execuções seguem só do autor (2026-12-17-39), e as rotinas de sala não mudam.
- **Emenda (2026-12-24, 2026-12-13-10, [ADR 0027](../architecture/decisions/0027-quem-ve-cada-automacao.md)):** quem tem `bots.manage` deixa de receber o nome com o prompt: recebe o resumo (nome, quando roda, autor e estado), continua podendo pausar, apagar e assumir, e só lê as instruções depois de assumir.

<a id="logins-do-navegador-por-pessoa"></a>

## 2026-12-17 — Login do navegador salvo por cartão só de quem o salvou

- **Pergunta:** "Você aprova corrigir os logins do navegador salvos por cartão, para servirem só a quem os salvou?"
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-17-38.
- **Validade:** até a entrega da 2026-12-14-26; vem antes do passo 4b.
- **Efeito:** o login salvo numa conversa privada serve só a quem o salvou, nas conversas privadas dessa pessoa; cada um vê e apaga os próprios. Os criados nas Configurações por quem tem `connectors.manage` continuam da empresa, e os já salvos por cartão sem dono também.

<a id="automacao-de-quem-criou"></a>

## 2026-12-17 — Rotina, webhook e gatilho de app rodam na conversa de quem os criou

- **Pergunta:** "Você aprova que, nos bots da organização ou de um setor, cada rotina, webhook ou gatilho de app rode na conversa privada de quem o criou, e não na do admin?"
- **Citação:** "Aprovo".
- **Escopo:** 2026-12-17-39.
- **Validade:** permanente no modo servidor; a correção vem antes do passo 4b da 2026-12-14-26.
- **Efeito:**
  - a conversa de cada execução nasce privada do autor da automação, com a memória, as conversas, os arquivos e o navegador dele; o autor vê o resultado, e o dono do bot deixa de ver o das automações alheias. Salas não mudam;
  - emenda o item 2.7 da ADR 0011, que a punha na conversa do dono do bot.
- **Modelo confirmado pelo usuário na mesma conversa:**
  - "Não existe essa do dono do Bot compartilhar o acesso ao mesmo bot para outra pessoa"; bot usado por várias pessoas é da organização, do setor ou da equipe, e "quem define isso é o admin";
  - o admin "pode permitir que bots pessoais de outras pessoas possam conversar com o bot da organização, do setor". Hoje só o DmzBot de cada pessoa alcança esses bots; para os outros bots pessoais falta plano próprio.

<a id="porta-443-no-ci"></a>

## 2026-12-17 — O teste do instalador libera a porta 443 na máquina do GitHub

- **Pergunta:** "Posso abrir esse ajuste no teste do instalador (2026-12-17-53)?"
- **Citação:** "Pode"
- **Escopo:** 2026-12-17-53.
- **Validade:** enquanto o CI usar máquinas hospedadas pelo GitHub.
- **Efeito:** o teste para o serviço que ocupa a porta 80 ou 443 da máquina temporária e o inicia de novo no fim; o instalador do produto e a conferência de portas dele não mudam.
- **Revisão (2026-12-18):** numa máquina do GitHub (22.04), o serviço na porta 443 (`egress-outbound-proxy`, em `127.0.0.2:443`) é a própria saída de internet, e sem ele a máquina fica sem rede; noutra (24.04) ele não existe e o teste passa inteiro (sonda, run 50187769447). Pergunta: "Posso mudar o teste do instalador para a opção A, em que, nas máquinas com o serviço que controla a saída de internet, ele faz as checagens e para antes da instalação real?" Citação: "Pode". Efeito: nessa máquina o serviço volta na hora; as checagens do instalador rodam e precisam apontar a porta ocupada e o DNS, nada mais; o teste termina com aviso, sem instalar. Se as duas máquinas vierem assim, a rodada não prova a instalação real.

<a id="webhooks-chief-e-sites-internos"></a>

## 2026-12-17 — Webhooks só do autor, tentativas em nome de quem pediu e sites internos no navegador

- **Pergunta:** "Posso seguir com as quatro propostas acima?" As propostas: (1) tirar da tela a opção de sites internos, que não tem efeito, e desenhar a liberação por endereço exato junto com a do Postiz; (2) webhooks e gatilhos de app com a mesma regra das rotinas; (3) a segunda tentativa automática de quem tem Chief próprio em nome de quem fez o pedido; (4) preparar o desenho da tentativa mandada pelo próprio Chief.
- **Citação:** "Sim"
- **Escopo:** 2026-12-17-46 a 2026-12-17-49 e 2026-12-17-44.
- **Validade:** até a entrega de cada uma, todas antes do passo 4b da 2026-12-14-26; a regra dos webhooks e gatilhos é permanente no modo servidor.
- **Efeito:**
  - **2026-12-17-46:** nome, instruções e estado de webhook e gatilho de app aparecem só ao autor e a quem tem `bots.manage`;
  - **2026-12-17-47:** a tentativa automática age por quem fez o pedido que falhou;
  - **2026-12-17-48:** só o desenho está aprovado; ele volta ao usuário antes do código;
  - **2026-12-17-49:** a chave sem efeito sai da tela já; a liberação do endereço exato, inclusive a prévia do site que o bot está montando, é desenhada com a da 2026-12-17-44 e volta ao usuário antes do código. Até lá, o bloqueio dos [contratos da Tarefa 14](#contratos-da-tarefa-14-da-05) continua.

<a id="navegador-e-biblioteca"></a>

## 2026-12-17 — O navegador do bot volta a navegar no modo servidor, e a biblioteca da organização sai

- **Pergunta:** "Posso fazer a correção do navegador como descrita e deixar a biblioteca da organização sair junto com o modo local?"
- **Citação:** "Prossiga com as ecomendações"
- **Escopo:** 2026-12-17-50 e 2026-12-14-26.
- **Validade:** a regra do navegador é permanente no modo servidor, e a correção vem antes do passo 4b; a retirada vale até a entrega da 2026-12-14-26.
- **Efeito:**
  - o portão de rede do navegador e a conferência de quem conecta usam a mesma identificação, a da sessão em uso;
  - sem turno em andamento, quem tem o controle no visor responde pela conexão; só assistir não dá esse direito, e conexão sem dono conhecido continua recusada;
  - as regras de rede de cada bot e os bloqueios fixos não mudam;
  - a biblioteca da organização (`docs/org-library.md`), que só chega pelo aplicativo de computador ligado a um portal de administração externo, sai com o modo local. Importar modelos por arquivo continua.

<a id="chief-e-primeira-mensagem"></a>

## 2026-12-17 — A nova tentativa mandada pelo Chief, e a primeira mensagem a um bot compartilhado

- **Pergunta:** "Posso seguir com o desenho da nova tentativa do Chief e com a correção da primeira mensagem a um bot compartilhado?"
- **Citação:** "Pode"
- **Escopo:** 2026-12-17-48 e 2026-12-17-51.
- **Validade:** permanente no modo servidor; as duas vêm antes do passo 4b da 2026-12-14-26.
- **Efeito (2026-12-17-48):**
  - a tentativa que o Chief manda age por uma pessoa só quando ela fez o pedido que falhou, o Chief age a pedido dela e a conversa é privada dela; faltando uma condição, age por ninguém, e em sala continua recusada;
  - o Chief acordado pelo aviso do servidor sobre aquela conversa conta como agindo por ela, uma vez por falha, repetindo só o pedido original, sem a nota do Chief, e nunca depois de parada pedida, recusa, limite ou travamento;
  - quem é a pessoa vem do registro do servidor, nunca do Chief nem do modelo.
- **Efeito (2026-12-17-51):** o servidor abre a conversa privada da pessoa com o bot, se ela puder usá-lo, e entrega a mensagem nela; se o envio falhar, a tela diz que falhou.

<a id="dmzbot-contido"></a>

## 2026-12-17 — O DmzBot de cada pessoa não gasta um turno quando a tela já diz o que fazer

- **Pergunta:** "Posso seguir com a opção A, em que o DmzBot não gasta um turno quando a tela já diz o que fazer e não repete pedido que já usou ferramenta?"
- **Citação:** "Prossiga"
- **Escopo:** 2026-12-17-43.
- **Validade:** permanente no modo servidor.
- **Efeito:**
  - sem Chief, limite de uso, falta de crédito, login, instalação, recusa e execução que não iniciou geram só a notificação, sem turno do DmzBot; o Chief próprio não muda;
  - o turno que já tinha feito ou respondido algo não é repetido (a mesma régua da recuperação, `nothingRan`);
  - com a recuperação automática desligada, a tentativa única continua;
  - a falha da repetição não conta para a oferta de trocar de modelo.

<a id="controle-do-navegador"></a>

## 2026-12-17 — Só quem conversa com o bot ou o edita controla o navegador dele

- **Pergunta:** "Posso abrir a correção para que só quem pode conversar com o bot ou editá-lo consiga controlar o navegador dele?"
- **Citação:** "Pode"
- **Escopo:** 2026-12-17-52.
- **Validade:** permanente no modo servidor.
- **Efeito:**
  - nos dois visores ao vivo e no visor desktop, tomar o controle, clicar, digitar, navegar, abrir aba, enviar arquivo e responder a login pedem acesso `chat` ou `edit` ao bot, conferido na hora do uso, pela mesma regra do portão de rede da 2026-12-17-50;
  - quem só pode ver assiste, e a tela não oferece o controle e diz o motivo;
  - quem é rebaixado perde o controle e continua assistindo; quem perde o acesso tem o visor fechado.

<a id="enderecos-internos-liberados"></a>

## 2026-12-17 — Endereços internos liberados por um administrador, e a prévia do bot desenhada à parte

- **Pergunta:** "Posso seguir com os três: liberar o Postiz da empresa, liberar sites internos no navegador dos bots e desenhar a prévia à parte?"
- **Citação:** "Oide" (lido como "Pode"); confirmado depois, à pergunta "você confirma que quem cuida da rede dos agentes pode liberar endereços internos exatos, o do Postiz da empresa e uma lista de sites para o navegador dos bots?": "Prossiga"
- **Escopo:** 2026-12-17-44, 2026-12-17-49 e 2026-12-17-54.
- **Validade:** permanente no modo servidor; as três vêm antes do passo 4b da 2026-12-14-26.
- **Efeito:**
  - quem tem `agents.network` libera um endereço exato, nunca faixa nem curinga, e cada liberação fica na Auditoria;
  - duas listas, vazias no começo: a dos aplicativos (o Postiz da empresa, que não vale para o navegador nem para outros apps) e a dos sites para o navegador dos bots;
  - metadados da nuvem, Docker, portas do próprio DmzBot e portas comuns de banco nunca são liberados; o endereço é conferido a cada conexão e a cada redirecionamento;
  - o usuário aceitou o risco de uma página maliciosa da internet tentar agir num site interno liberado no navegador;
  - a ADR 0012 (§5.1, "Nenhuma política abre um bloqueio fixo") é emendada antes do código;
  - a chave sem efeito (`ServerSitesRow`) sai da tela;
  - a prévia do site que o bot está montando só tem o desenho aprovado: cada bot vê só a própria, sem administrador, e o desenho volta ao usuário antes do código.
  - em 2026-12-18, à pergunta "o Postiz da empresa tem https, ou aceitar sem https?": "Sim" (tem https). Fica a regra: http só em loopback; na rede privada, só https, mesmo com o endereço liberado.

<a id="previa-do-bot"></a>

## 2026-12-17 — O navegador do bot vê a prévia do site que o próprio bot monta

- **Pergunta:** "Posso seguir com a prévia do site que o bot está montando? Ela aparece só no painel do DmzBot, fica ligada por até 30 minutos enquanto alguém olha e ainda não funciona em bots que dividem o mesmo navegador, nem em bots com OpenCode usados por várias pessoas."
- **Citação:** "Pode"
- **Escopo:** 2026-12-17-54.
- **Validade:** permanente no modo servidor; antes do passo 4b da 2026-12-14-26.
- **Efeito:**
  - `localhost:porta` no navegador do bot chega à caixa da conversa dele por um canal interno (`server/bot-box/relay.ts`), nunca ao servidor nem à internet; só portas 1024 a 65535 da própria caixa, menos as que a caixa já usa;
  - a prévia aparece só no painel do navegador do DmzBot; o link aberto no navegador da própria pessoa deixa de existir no modo servidor;
  - enquanto o painel mostra a prévia, o bot conta como em uso por até 30 minutos, cedendo quando faltar memória;
  - em sala, os participantes veem a prévia; navegador dividido entre bots e OpenCode usado por várias pessoas ficam sem prévia nesta entrega;
  - antes do código, medir a memória do canal já compilado; se passar muito de 70 MB por bot ligado, usar a alternativa mais leve do desenho (`orquestracao/desenho-17-54.md`).

<a id="duas-orquestradoras"></a>

## 2026-12-17 — Duas orquestradoras, com as demandas em paralelo

- **Pergunta:** abrir uma sessão executora para a caixa de e-mail por pessoa (2026-12-17-35) na próxima vaga e outra para as rotinas e o resumo do dia (2026-12-17-21, PR 3) depois do PR #116, sem passar de três?
- **Citação:** "Se organizando com o outro chefe pode orquestrar as outras demandas em paralelo"
- **Escopo:** 2026-12-17-35, 2026-12-17-21 (PR 3) e as demandas já aprovadas que vêm antes do passo 4b da 2026-12-14-26.
- **Validade:** até a entrega da 2026-12-14-26.
- **Efeito:**
  - as duas orquestradoras combinam a ordem entre si e abrem executoras, no máximo três rodando testes;
  - não aprova desenho que ainda volta ao usuário (2026-12-17-42, 2026-12-17-44 e 2026-12-17-49) nem dispensa requisito de merge.

<a id="mcp-proprio-completo"></a>

## 2026-12-17 — O servidor MCP de cada pessoa com o que o da empresa tem

- **Pergunta:** "Posso registrar e fazer essa correção, para o servidor MCP de cada pessoa ter telas de app, skills, "sempre permitir" por pessoa e entrada na prévia?"
- **Citação:** "Sim"
- **Escopo:** 2026-12-17-55.
- **Validade:** permanente no modo servidor; a correção vem antes do passo 4b da 2026-12-14-26, depois do PR 3 da 2026-12-17-21.
- **Efeito:**
  - as telas de MCP App e as skills de um servidor "de cada pessoa" usam a conta dela, só na conversa privada dela e com a conferência a cada chamada que as ferramentas já têm; outra pessoa que abrir a tela recebe recusa;
  - "sempre permitir" de um servidor "de cada pessoa" vale só para quem o deu;
  - a prévia do prompt lista o servidor como de cada pessoa;
  - o servidor da empresa não muda.
- **Complemento (mesmo dia):** pergunta "Aprova as cinco recomendações, A, B, C, 1 e 2…?", citação "Aprovo" (A a C em `#rotinas-com-a-conta-da-pessoa`):
  - **1:** listar e ler as skills de um servidor "de cada pessoa" vale na conversa privada dela; importar só em bot que só ela usa;
  - **2:** por ora, "sempre permitir" de um servidor "de cada pessoa" só se desfaz desconectando o servidor em Minhas conexões; a lista por ferramenta fica para depois.
- **Complemento (2026-12-18):** pergunta "Aprova que uma skill importada do servidor de uma pessoa fique escondida dos outros enquanto o bot for compartilhado?", citação "Aprovo":
  - **3:** a skill que a pessoa importou do servidor dela, num bot que só ela usava, fica escondida de todos os outros enquanto o bot for compartilhado (com outra pessoa, numa sala ou num setor); volta a aparecer só para ela se o bot voltar a ser só dela. Ela continua vendo e usando a skill nas conversas privadas dela.
- **Complemento (2026-12-18):** pergunta "Aprova que, ao perder a permissão de conectar contas próprias, a pessoa pare na hora de usar todas as contas dela, que ficam guardadas até ela desconectar, e que essa correção entre na 2026-12-17-55?", citação "Aprovo":
  - **4:** sem `connections.own`, nenhum turno, tela, skill, rotina ou relé usa conta própria da pessoa (MCP, apps, GitHub, rascunho e caixa de e-mail), conferido a cada uso; o que ela guardou fica guardado e volta a valer se a permissão voltar; ela pode desconectar a qualquer momento. Defeito da main corrigido na 2026-12-17-55.

<a id="ditado-no-navegador"></a>

## 2026-12-18 — Ditado e conversa por turnos no navegador

- **Contexto:** a exec-passo-6, só lendo o código, viu que o ditado na caixa de texto e a conversa por turnos só aparecem no aplicativo de desktop (`src/lib/desktop.ts:10-14` e `:38-43`). O desktop sai no passo 6 da 2026-12-14-26 (`#sem-desktop-e-celular`). O navegador já grava pelo microfone (`src/lib/fish-speech.ts:200`), e o servidor já transcreve com a chave da pessoa (`POST /api/tts/transcribe`, `server/routes/tts.ts:91`).
- **Pergunta:** "Aprova ligar o ditado e a conversa por turnos no navegador, numa mudança própria depois do passo 6?"
- **Citação:** "Aprovo" (na sessão da Chefe)
- **Escopo:** 2026-12-18-08.
- **Validade:** permanente; o código vem depois do passo 6c da 2026-12-14-26.
- **Efeito:**
  - o ditado e a conversa por turnos passam a funcionar na interface web;
  - o botão só aparece quando há microfone e uma chave de transcrição no servidor;
  - o atalho global de fala, que era do desktop, não volta;
  - nada muda para quem não tem chave.

<a id="sem-desktop-e-celular"></a>

## 2026-12-18 — Sem aplicativo de desktop nem de celular, por enquanto

- **Contexto:** o usuário lembrou que "no DMZ bot por enquanto não vamos ter client android/IOS nem desktop". O plano da 2026-12-14-26 mantinha um desktop Windows como cliente do servidor (passos 6a e 6b), e a 2026-12-12-09 punha o `shellApi` no descritor para ele (Tarefa 6).
- **Pergunta:** "Posso mudar o plano assim: tirar o aplicativo de desktop inteiro num passo só, no lugar dos passos 6a e 6b, e cancelar a parte de desktop da instalação por empresa?"
- **Citação:** "Aprovo"
- **Escopo:** 2026-12-14-26 (passos 4a, 6a, 6b e 7) e 2026-12-12-09 (Tarefa 6).
- **Validade:** até o usuário decidir ter um cliente nativo; o código fica no histórico do git.
- **Efeito:**
  - o produto é o servidor com a interface web; não há cliente Electron, Android nem iOS;
  - os passos 6a e 6b viram um passo só, "6 — retirar o desktop": saem `electron/` inteiro, o empacotamento e o lançamento para Windows (`electron-builder.yml`, `package-win.yml`, `release.yml` no que é do desktop, os jobs `electron-smokes` e `windows-cua`), os testes e as catracas do desktop, a skill `windows-release`, a ponte do desktop em `src/` e as chaves `native.*` do catálogo; as ADRs que descrevem o desktop (inclusive a 0009) são emendadas no mesmo passo;
  - continua depois do 4b, porque até lá o desktop sobe o servidor embutido;
  - nos lotes do 4a e no 4b, o que o plano guardava "até o 6a" ou "até o 6b" só por causa do desktop pode sair no próprio lote; o que a interface web usa fica até o 7;
  - a 2026-12-12-09 não põe `shellApi` no descritor; o smoke confere o servidor por 401 ou 403 em `/api/bots` sem sessão e por `{"ok":true}`;
  - o celular já saía inteiro no lote D do 4a; fica `packages/phone-protocol` só enquanto algo do servidor o importar.

<a id="rotinas-com-a-conta-da-pessoa"></a>

## 2026-12-17 — Rotinas e resumo do dia com a conta da própria pessoa

- **Pergunta:** "Aprova as cinco recomendações, A, B, C, 1 e 2, incluindo puxar a correção da 2026-12-17-30 para dentro das rotinas?" (A, B e C sobre o PR 3 da 2026-12-17-21; 1 e 2 sobre a 2026-12-17-55, registradas em `#mcp-proprio-completo`).
- **Citação:** "Aprovo"
- **Escopo:** 2026-12-17-21 (PR 3) e 2026-12-17-30.
- **Validade:** permanente no modo servidor; as duas vêm antes do passo 4b da 2026-12-14-26.
- **Efeito:**
  - **A:** a rotina criada pela tela, que roda na conversa privada de quem a criou (2026-12-17-39), usa as conexões dessa pessoa como a criada na conversa; rotina nascida em sala ou em conversa com outras pessoas não usa;
  - **B:** o trabalho que a rotina própria repassa a outro bot usa as conexões da autora, como no modo local; a 2026-12-17-30 é corrigida no mesmo PR, para que, depois de um reinício, esse trabalho continue marcado como vindo da rotina e nunca vire pedido de pessoa;
  - **C:** "Executar agora" disparado por outra pessoa não usa as contas da autora; só o horário marcado e a própria autora usam, e a execução guarda quem a disparou.
- **Complemento (2026-12-18):** pergunta "Aprova liberar que a rotina da própria pessoa, no DmzBot dela, passe trabalho a outros bots com que ela pode conversar, com estes limites: só a rotina dela, disparada pelo horário marcado ou por ela mesma; o trabalho rodando numa conversa privada dela; e nunca para uma sala?", citação "Aprovo":
  - **D:** a rotina própria (a regra de A e C) no DmzBot da pessoa pode passar trabalho a outro bot com que ela pode conversar, como um pedido dela; o trabalho roda numa conversa privada dela e nunca vai para uma sala; webhook, gatilho de app, rotina de outra pessoa e "Executar agora" de outra pessoa continuam barrados.
- **Complemento (2026-12-18):** pergunta "Aprova que o DmzBot da pessoa continue podendo passar trabalho a um bot de outro setor com que ela já pode conversar?", citação "Aprovo":
  - **E:** o DmzBot da pessoa, que não é de setor, pode passar trabalho a um bot de qualquer setor com que ela pode conversar, como um pedido dela; o muro entre setores vale só entre bots que têm setor. Comportamento que já está na main, sem correção.

<a id="https-first-do-navegador-do-bot"></a>

## 2026-12-18 — O navegador do bot volta a abrir sites que só têm http

- **Pergunta:** "Aprova desligar o "HTTPS-First" do Chrome no navegador do bot, para ele voltar a abrir sites que só têm http?"
- **Citação:** "Aprovo" (dada na sessão do Chefe e confirmada na sessão da 2026-12-14-26, passo 3d)
- **Escopo:** o Chrome do navegador do bot em modo servidor (`server/browser/chrome/flags.ts`); o Chrome da pessoa não muda.
- **Validade:** permanente; vale enquanto o Chrome do bot ligar o HTTPS-First sozinho.
- **Efeito:**
  - o Chrome 159 liga o modo "HTTPS-First balanceado" por conta própria; para uma página só http ele tenta a porta 443, é recusado e a navegação acaba em `ERR_BLOCKED_BY_CLIENT`, sem enviar nenhum pedido;
  - `HttpsFirstBalancedModeAutoEnable` entra no `--disable-features=` do navegador do bot e ele volta a abrir sites só http, como a prévia do site que o próprio bot monta;
  - a saída de rede continua passando pelo portão do DmzBot e pela política de rede do agente; o que o bot pode alcançar não muda, só o aviso do Chrome deixa de bloquear antes de o pedido sair.

<a id="console-da-pagina-fora-do-navegador-do-bot"></a>

## 2026-12-18 — O navegador do bot não lê o console nem os erros não tratados das páginas

- **Pergunta:** "Aprova manter o navegador do bot sem ler os erros do código das páginas, para ele continuar difícil de detectar, aceitando que deixa de ver esse tipo de erro que o modo local mostrava?"
- **Citação:** "Aprovo" (dada na sessão do Chefe e confirmada na sessão da 2026-12-14-26, passo 3d)
- **Escopo:** o Chrome do navegador do bot em modo servidor (`server/browser/cdp/policy.ts`, `server/browser/cdp/health.ts`, `server/browser/health.ts`).
- **Validade:** permanente; vale enquanto o navegador do bot tiver de ser difícil de detectar por quem serve a página.
- **Efeito:**
  - a política recusa os domínios Runtime e Console do CDP, porque os sites detectam um navegador dirigido por eles;
  - a linha "Page reported after this action" traz as requisições que falham (documentos, APIs e scripts do próprio site) e as linhas de erro do próprio Chrome (rede, CORS, requisições bloqueadas), mas não o `console.error` da página nem os erros não tratados do código dela;
  - o agent-browser do modo local mostrava esses erros; no modo servidor o bot deixa de vê-los, e um erro só do código da página, sem requisição que falhe, não aparece para ele.

<a id="registro-do-bot-apagado-para-quem-criou"></a>

## 2026-12-18 — Registro do bot apagado, lido por quem o criou

- **Pergunta:** "Quer que quem criou um bot continue lendo o registro do que ele fez depois de apagá-lo, com os outros continuando sem ler?"
- **Citação:** "Sim" (dada na sessão da Chefe, depois de pedir a recomendação dela, que era sim).
- **Escopo:** 2026-12-18-07 (achado D5 da migração dos testes do modo local, item 2).
- **Validade:** permanente no modo servidor.
- **Efeito:**
  - apagar um bot inteiro passa a gravar a pessoa de cada conversa dele, como já acontecia quando o bot continua; hoje (`server/host/deleted-owners.ts`, `threadGone`) a pessoa não é guardada e a auditoria do bot apagado fica mascarada para todos, o dono incluído;
  - quem criou lê a auditoria inteira (ferramenta, regra, resumo); o administrador e os demais continuam vendo a linha mascarada ("Private bot"), sem resumo nem regra;
  - nenhuma outra pessoa passa a ler; a ADR 0011 §2.1 ganha a frase correspondente.

<a id="team-no-servidor"></a>

## 2026-12-18 — `team apply` e `team export` no modo servidor: só no contêiner, em nome de uma pessoa

- **Pergunta:** Q1 (desenho da 2026-12-17-42): "Posso seguir com a opção E (rodar só no contêiner, em nome de uma pessoa, auditado) e descartar A, B, D e F?"; Q2: "`--as` deve ser obrigatório?"; Q3: "Quem automatizava de fora (CI, notebook) aceita entrar por `ssh` + `docker compose exec`, lendo o arquivo da entrada padrão (`-`)?"
- **Citação:** "Aprovo" (nas três).
- **Escopo:** 2026-12-17-42, com emendas às ADRs 0010 e 0005.
- **Validade:** permanente no modo servidor.
- **Efeito:**
  - **Q1, opção E:** os comandos rodam só dentro do contêiner (`docker compose exec dmz dmzbot team apply FILE --as EMAIL`), em nome de uma pessoa da organização. Há uma credencial de operador de 10 minutos, de uma execução (encerrada no fim do comando, que faz várias requisições), guardada só como hash numa tabela nova do `identity.db`, e eventos de auditoria `team.applied` e `team.exported`. As ADRs 0010 e 0005 ganham emendas. As opções A, B, D e F ficam descartadas; a tela de exportar e aplicar (C) é mudança separada, se vier.
  - **Q2:** `--as` é obrigatório sempre, mesmo com um só Owner (substitui a recomendação "opcional" do desenho). Sem `--as`, o comando recusa com uma mensagem que mostra o formato.
  - **Q3:** quem automatiza de fora entra por `ssh servidor docker compose exec -T dmz dmzbot team apply - --check --as EMAIL`, com o arquivo pela entrada padrão (`-`). `apply` e `export` aceitam `-`, e `docs/headless-cli.md` traz o exemplo. Não há tela de envio.
  - **Ajustes do plano (Chefe, 18/12):** a credencial nunca passa por argv nem por variável de ambiente: o comando a grava no `identity.db` e a usa no mesmo processo, só em memória, no cabeçalho. Vale apenas no canal que o CLI usa dentro do contêiner, identificado pela origem real da conexão, nunca no que o Caddy encaminha. Os eventos levam a pessoa e as contagens, nunca o conteúdo nem a credencial.

<a id="sem-controle-de-android-por-usb"></a>

## 2026-12-18 — Sem controle de Android por USB

- **Pergunta:** "Aprova manter o controle de um Android por USB pelo bot no servidor, tirando no lote D só o app de celular pareado?"
- **Citação:** "Não quero controle de android por USB"
- **Escopo:** 2026-12-14-26, Tarefa 4a.6 (lote D).
- **Validade:** permanente; complementa [sem desktop e celular](#sem-desktop-e-celular).
- **Efeito:**
  - o Phone Harness sai inteiro: `phone-proxy`, `phone-screen`, `phone-gate`, a habilidade `phone-harness`, o servidor MCP `phone`, o `adb` com `build:android-tools`, `usbPhoneTakeover` e o painel de tela do celular;
  - o bot deixa de controlar um Android, por USB ou por app pareado;
  - um bot que tinha a habilidade ligada continua carregando: a habilidade some, sem migração.

<a id="pausar-e-parar-pelo-cli-com-operador"></a>

## 2026-12-18 — Pausar, retomar e parar pelo CLI com a credencial de operador

- **Pergunta:** "Aprova que `bots pause`, `bots resume` e `stop --all` passem a usar a credencial de operador, só dentro do servidor e com `--as`?"
- **Citação:** "Aprovo"
- **Escopo:** 2026-12-14-26, Tarefa 4b.5 (o atalho de dono do CLI sai) e passo 5 (CLI).
- **Validade:** permanente; estende [`team` no servidor](#team-no-servidor) aos três comandos.
- **Contexto:** os três chamam `/api/paused`, que exige `server.manage`. O token de script nunca tem essa permissão (`TOKEN_PERMISSIONS`), nem o do dono, e o atalho de dono do CLI sai no 4b. Sem esta decisão, os três comandos perderiam a função no terminal. Pela tela, nada muda.
- **Efeito:**
  - `bots pause`, `bots resume` e `stop --all` rodam só dentro do contêiner, com `--as EMAIL` obrigatório. Usam a mesma credencial de operador de 10 minutos do `team apply`, e a ação fica na atividade em nome da pessoa;
  - a pessoa de `--as` precisa ter `server.manage`; sem ela, o comando recusa e diz o que falta;
  - o token de script continua sem `server.manage`; nenhuma permissão administrativa passa a tokens;
  - a troca entra junto com a saída do atalho de dono (4b.5), sem janela em que os comandos fiquem sem função.

<a id="electron-fora-do-stack"></a>

## 2026-12-18 — Electron fora do stack oficial

- **Pergunta:** "Aprova tirar 'Electron' da linha 'Stack oficial' do AGENTS.md (linha 60) no PR 6a?"
- **Citação:** "Aprovo"
- **Escopo:** 2026-12-14-26, passo 6 (6a, PR 6-cedo).
- **Validade:** permanente; decorre de [sem desktop e celular](#sem-desktop-e-celular).
- **Efeito:**
  - a linha passa a ser "Node 24+, pnpm 10.33.0, TypeScript, Node HTTP, SQLite nativo, React, Vite e Tailwind.";
  - só a linha 60 foi aprovada; outra mudança no AGENTS.md (por exemplo a linha 78) precisa de aprovação própria;
  - o release passa a publicar só a imagem do servidor e o pacote de provisionamento, sem instalador do Windows.

<a id="guarda-da-pagina-do-bot"></a>

## 2026-12-19 — Guarda de navegação da página do bot no navegador

- **Pergunta:** “Quer que eu abra essa mudança de segurança, com a opção 2, para o Chefe 2 tocar em paralelo?” (feita pela Chefe, na sessão dela, depois do achado F-1 da 2026-12-14-26, passo 6.6).
- **Citação:** “sim”
- **Escopo:** 2026-12-19-01.
- **Validade:** permanente.
- **Efeito:**
  - opção 2: a página do bot (`show_html`) fica dentro de uma casca do próprio servidor, com `frame-src` só para o `srcdoc` do bot; a troca de endereço da página é barrada antes de o pedido sair;
  - o painel web, os sites publicados e a prévia HTML não mudam;
  - a altura, o engajamento por clique, o `dmzbot.send` e a recusa da navegação são provados num Chrome real; o iOS e o Android não contam mais ([sem desktop e celular](#sem-desktop-e-celular)).
- **Recusadas:**
  - opção 1, `frame-src` no cabeçalho da página do app: vale para todos os quadros do app, e o painel web, os sites publicados e a prévia HTML mostram sites de fora; para não quebrá-los teria de liberar qualquer `https:`, e aí não segura o vazamento;
  - opção 3, vigiar o carregamento do quadro e recarregá-lo: não é guarda, porque o pedido já saiu quando o quadro avisa.

<a id="mudancas-em-paralelo-por-agentes"></a>

## 2026-12-18 — Mudanças em paralelo por agentes, com subagentes que alteram arquivos

- **Citação:** “quando for executar uma mudança preciso que uma mudança seja executada em paralelo onde não houver conflito por diferentes agentes. isso vale também quando for executada diversas mudanças ao mesmo tempo também”; reafirmada no objetivo do mesmo dia: “executoras em sessões separadas, Sonnet 5.5 médio com Remote Control, e subagentes delas”.
- **Escopo:** a 2026-12-14-26 e as mudanças que correm em paralelo com ela.
- **Validade:** até revogação.
- **Efeito:**
  - substitui, nesse escopo, o “sem subagentes” das entradas de 2026-12-12 (“Primeira onda em três equipes” e as que a repetem) e o limite “só para leitura e análise” da entrada de 2026-12-09 “Subagentes para análise”;
  - cada mudança se divide entre executoras em sessões separadas (Sonnet 5.5 médio, com Remote Control) e subagentes delas, e várias mudanças correm ao mesmo tempo;
  - subagentes podem alterar arquivos, desde que os arquivos de cada um não se cruzem; os arquivos comuns (por exemplo `server/index.ts`, catálogos de locale, catracas, ledger e relatório) ficam com um só agente;
  - os testes continuam pela trava de no máximo três ao mesmo tempo; commits, push e PR seguem com a executora e o orquestrador.

<a id="custom-nao-sai-por-pedido-ao-bot"></a>

## 2026-12-20 — Pedir o nível de aprovação ao bot não tira conversa de Custom

- **Pergunta:** “Posso corrigir pela opção A?” (feita pelo orquestrador, na sessão dele, depois da prova da falha; a resposta chegou à executora por mensagem dele).
- **Citação:** “Sim”
- **Escopo:** correção fora da 2026-12-14-26, na ferramenta `app_settings` (`bots.approvalModes`).
- **Validade:** permanente.
- **Efeito:**
  - o pedido é recusado quando alguma conversa do bot está em Custom, e o bot diz onde a pessoa muda;
  - o Desfazer devolve cada conversa ao nível que ela tinha, não só o do bot, e é recusado se a pessoa mudou o nível de uma conversa depois.

<a id="chave-navegador-rede-local"></a>

## 2026-12-20 — Sai a chave “Browser on your local network”

- **Citação:** “Sim concordo e vou seguir com as recomendações” (sobre a opção A; repassada pelo CHEFE em 2026-12-20, ~04:10 UTC).
- **Escopo:** chave `desktops.browserLocalNetwork` e docs na 2026-12-14-26 (7-C4).
- **Validade:** até o merge do 7-C4.
- **Efeito:** a chave sai do registro de ajustes e os docs deixam de dizer que ela ou `egress.allow` abrem algo. O bloqueio não muda; o schema `browserEngine.egress` fica (remoção em dois tempos).

<a id="criterio-1-sem-registros-historicos"></a>

## 2026-12-20 — Emenda do critério 1 (20/12)

- **Citação:** não há; é decisão técnica do orquestrador da 2026-12-14-26, sem pergunta ao usuário.
- **Escopo:** o critério de aceite 1 da 2026-12-14-26.
- **Validade:** permanente.
- **Efeito:** o critério deixa de ler specs, planos, ADRs e registros de execução, que citam os nomes retirados para dizer o que saiu. O texto e o comando estão na [emenda da spec](../contexts/servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md#emenda-de-2026-12-20-critério-1-não-lê-registros-históricos).

<a id="sobras-da-14-26-em-20-12"></a>

## 2026-12-20 — Sobras da 2026-12-14-26 achadas na análise de 20/12

- **Pergunta:** a análise completa da 2026-12-14-26 pedida pelo usuário terminou com três achados e a proposta de registrar uma correção para os achados 1 e 2 e outra para o achado 3 (feita pelo orquestrador, CHEFE, na sessão dele).
- **Citação:** “Pode orquestrar a execução e verificação de todas essas correções, pode utilizar sessões separadas de agentes sonnet 5.5 medium em paralelo onde for possível e seguro sem conflito” e “Após realizar as correções realize todas as verificações necessárias”; e, durante a execução, “Qualquer sessão que for aberta sempre com o remote desktop ativo”.
- **Escopo:** 2026-12-20-01 e 2026-12-20-02.
- **Validade:** até o merge das duas.
- **Desdobramento (20/12, CHEFE):** a conferência na tela pedida pelo usuário ("Após realizar as correções realize todas as verificações necessárias"), sobre a `main` com as duas (d170c59dce), achou sobras dos mesmos achados: textos de "Desktops & browser" que ainda falam do computador local e do app que fecha (achado 2), e a busca de Configurações que leva a pessoa comum, por sinônimo da página, a uma página onde a linha de admin não existe (achado 3). Por serem o resto do que o usuário mandou corrigir, a 2026-12-20-04 os corrige sob esta mesma autorização, com a mesma validade: até o merge dela.
- **Efeito:**
  - os planos curtos das duas, escritos pelas executoras e aceitos pelo orquestrador, valem como aprovados (trilha correção nas duas; o achado 3 é correção porque diverge do que o 7-B1 prometeu);
  - as executoras são sessões separadas, Sonnet 5.5 em esforço médio, com Remote Control ligado desde a abertura, uma por parte sem arquivos em comum; os catálogos de locale da 2026-12-20-01 ficam com uma só executora por arquivo, e a junção é do orquestrador;
  - a verificação inclui o gate local, o CI completo do PR e a conferência na tela pela fixture isolada (dono e uma pessoa comum).

<a id="pendencias-de-21-12"></a>

## 2026-12-21 — Correção das pendências deixadas fora das sobras da 14-26

- **Citação literal do usuário (21/12):** "Disse que usou o celular. Prossiga com a correção dessas pendências."
- **A que se refere:** às pendências fora do escopo listadas pelo CHEFE no relatório final das 2026-12-20-01 a 2026-12-20-04 (20/12): o corte em 390 px do cabeçalho do mapa do time e do título das Configurações; "Sidebar picture" desabilitado para a pessoa comum; a página Skills sem guarda; a página Account que leva por sinônimo a uma linha que nem sempre existe; o bot que não sabe explicar o backup do servidor; o código morto do Meu Chrome emprestado, do login da Boat, do Codex Live, da cadeia `vmHome`, do cabeçalho `x-dmzbot-companion`, do `viaBridge` e o comentário "local mode"; o `publish_page` quebrado no modo servidor (2026-12-16-19); os testes de tela apagados de org-library, own-home e setup-import; o teste intermitente de `SettingsModal.keys.dom.test`. Fica de fora a prova na VM real da empresa, que é do usuário.
- **Escopo:** as mudanças abertas a partir desta entrada, cada uma com a sua linha no índice. O plano curto de cada uma é aprovado pelo CHEFE dentro desta delegação; desvio relevante e decisão de produto voltam ao usuário.
- **Validade:** até o merge da última delas.
- **Decisões do usuário em 21/12 (perguntas do CHEFE):**
  - Chamada ao vivo com Codex e login com conta Boat: "Fazer funcionar no servidor". Viram as features 2026-12-21-04 e 2026-12-21-05, com grilling, spec e plano; saem desta delegação de correção.
  - Código morto do desktop que nada alcança: "Ajuste, sem ledger" (2026-12-21-06).
  - "Sidebar picture" para a pessoa comum: "Esconder a linha" (entra na 2026-12-21-01).
  - O bot e o backup do servidor: "Deixar sem".
  - Link público de páginas: "Deixar uma mudança aberta para em breve publicar com link público pelo próprio servidor" (2026-12-21-03, feature aberta); a 2026-12-16-19 segue como correção do resíduo.
- **Decisões do usuário em 21/12, depois das perguntas do CHEFE:**
  - Codex Live: "Esperar a 14-27"; depois, "Não quero funções de voz agora". A 2026-12-21-04 fica aberta, sem experimento.
  - Login Boat: as perguntas do grilling ficaram sem resposta.
  - Quem conecta um provedor: "Entenda que o provedor de LLM quem conecta é o owner ou administrador e depois definirmos quais recursos os demais usuários vão ter".
  - "Essas mudanças eu quero que fiquem somente abertas mas sem executar ainda": a 2026-12-21-03, a 2026-12-21-04, a 2026-12-21-05 e a 2026-12-21-07 ficam abertas, sem execução, até o usuário pedir.


<a id="varredura-de-tokens"></a>

## 2026-12-21 — Consumo de tokens, frentes de economia e catálogo de capacidades (Q381–Q396)

- **Pedido:** analisar como o DmzBot gasta tokens, as lacunas e os fluxos mais caros, e avaliar de forma crítica a proposta do usuário de um catálogo que defina por bot, equipe ou departamento as ferramentas, skills e ambiente dos bots, conferindo conflito com as mudanças abertas. Citação completa no [grilling](../../.superpowers/sdd/2026-12-16-03-catalogo-de-capacidades/grilling.md).
- **Autorizações:** varreduras em sessões separadas com Sonnet 5.5, esforço médio e Remote Control, pedidas pelo usuário; leitura dos registros de uso do ambiente funcional, só leitura: "Pode ler sim" (21/12).
- **Citações:** "Todas opções recomendadas" (Q381–Q391) e "Todas recomendações" (Q392–Q396), em 21/12.
- **Escopo:** 2026-12-16-03, 2026-12-16-04 e as mudanças 2026-12-21-08 a 2026-12-21-15.
- **Efeito:**
  - a 2026-12-16-03 passa a ser o catálogo de **capacidades** (ferramenta, texto do prompt, skills e MCP juntos), que só recorta e nunca concede, estável por bot, sem desligar o pré-arranque nem a ponte, e com unidade como segunda fase depois da 2026-12-13-11; perde a dependência da 2026-12-16-02, descartada (Q383–Q386, Q395);
  - "ambiente" fica fora do catálogo (Q385); a 2026-12-13-12 não muda (Q384);
  - abertas: 2026-12-21-08 (skills, ajuste), 2026-12-21-09 (prompt coerente com a seleção, correção), 2026-12-21-10 (medição, ajuste), 2026-12-21-11 (diretório de departamentos, ajuste), 2026-12-21-12 (reaproveitar conversa nas delegações, trilha no plano curto), 2026-12-21-13 (loops, feature), 2026-12-21-14 (modelo e esforço por tipo de turno, feature) e 2026-12-21-15 (referência de qualidade, ajuste);
  - a 2026-12-16-04 executa logo depois deste registro (Q390);
  - ordem (Q396): este registro; em paralelo 2026-12-21-09, 2026-12-21-08, 2026-12-21-11 e 2026-12-16-04; 2026-12-21-10 e um dia de uso real no funcional; 2026-12-21-15; 2026-12-21-13 e 2026-12-21-14, com grilling próprio; 2026-12-21-12; 2026-12-16-03;
  - cada mudança ainda leva o próprio plano curto (ou grilling, spec e plano, se feature) ao usuário; a referência de qualidade usa modelo real só com autorização a cada rodada (Q394).

<a id="planos-da-21-08-09-11"></a>

## 2026-12-21 — Planos curtos da 2026-12-21-08, da 2026-12-21-09 e da 2026-12-21-11 (Q397)

- **Citação:** "Todas recomendações", em 21/12, aos três planos e à Q397 (A).
- **Execução:** em paralelo com a 2026-12-16-04 ([plano](#plano-da-16-04)), cada uma numa executora própria (Sonnet 5.5, esforço médio, Remote Control), branch e worktree próprios, um PR; testes pela trava, no máximo três ao mesmo tempo; `server/index.ts` não cresce; o CHEFE revisa, faz push, PR e merge, juntando a `main` entre os merges.
- **2026-12-21-09 (correção), prompt coerente com a seleção:**
  - o prompt estável e o "When to use tools" (`tool-cues`) montam o texto só para as ferramentas que o `toolScope` deixa, como já fazem com o `toolsOff`, no turno direto e no de sala;
  - um módulo novo (`server/tool-scope-prompt.ts`) liga cada trecho do prompt às ferramentas que ele ensina; mexe em `server/agents-catalog-profile.ts`, `server/email/host.ts`, `server/system-prompt.ts`; `server/index.ts` só repassa a seleção;
  - teste que falha antes: bot com `trigger` e `memory_update` negadas recebe prompt sem o texto delas; o mesmo com lista `allow`;
  - critérios: bot sem seleção recebe prompt byte a byte igual ao de hoje (golden); negadas somem do turno direto e do de sala; `tool-cues` sem as negadas;
  - fora: avisar o bot de que a ferramenta foi tirada (grilling da 2026-12-16-03).
- **2026-12-21-11 (ajuste), diretório de departamentos:**
  - `departmentDirectoryPrompt` (`server/section-context.ts`) mantém o próprio departamento inteiro e resume cada outro numa linha (nome, Chefe, número de bots, Lead se houver); os nomes vêm sob demanda por `list_bots`;
  - o diretório sai da chave do processo como o roster (`keyedStable`, `withRosterNote` em `server/drivers/prompt-split.ts`): mudança com o processo vivo vira nota de atualização, sem relançar;
  - teste que falha antes: renomear um bot de outro departamento não muda a chave do processo; 10 departamentos × 25 bots cabem em menos de 1,5 KB (hoje 12,5 KB);
  - critérios: próprio departamento idêntico ao de hoje; outros em uma linha cada; sem relançamento; a nota chega no turno seguinte.
- **2026-12-21-08 (ajuste), skills embutidas sob demanda (Q397 A):**
  - as skills embutidas deixam de ser injetadas por palavra-gatilho: um índice curto e estável (uma linha por skill: nome e descrição) entra na parte estável, e o bot carrega o corpo pela ferramenta de skills quando a tarefa pede, como as skills da biblioteca e as nativas do Claude;
  - mexe em `server/skill-library.ts`, no ponto de montagem em `server/index.ts` (sem crescer; turno direto e sala) e na leitura de skills;
  - teste que falha antes: o turno de "faça um dashboard" leva o índice, não o corpo, e o bot consegue carregar a skill;
  - critérios: nenhum corpo de skill embutida no prompt sem o bot pedir; o índice é igual entre turnos; depois de compactação o bot pode recarregá-la; as skills nativas e da biblioteca não mudam;
  - risco aceito: o modelo não carregar a skill quando deveria; a 2026-12-21-15 mede.

<a id="planos-da-21-10-e-21-15"></a>

## 2026-12-21 — Planos curtos da 2026-12-21-10 e da 2026-12-21-15, grillings da 2026-12-21-13 e da 2026-12-21-14 (Q400–Q421)

- **Citações:** "Pode", em 21/12, para adiantar os planos e os levantamentos; "Q407 não vamos implementar teto nisso agora"; "Todas recomendações" (Q400–Q406 e Q411–Q421).
- **Base:** levantamento só de leitura das sessões var-planos e var-grilling sobre `7e2254ab46`; leitura autorizada de `routines.json` do ambiente funcional (Q414).
- **2026-12-21-10 (ajuste), medição:**
  - já gravados e mantidos: latência e partida fria ou quente por turno (`perf-timings.json`), nativas usadas (spans), passos com tokens e contexto;
  - campos novos e opcionais na linha de uso (`server/usage-ledger.ts`): `sections` (`{id: [bytes, digest8]}`, nunca texto), `effort`, `start` (`how`, `firstTokenMs`, `sendToFirstTokenMs`, copiados do perf, que guarda só 1.000 turnos) e `skills` (ids injetados); nome da skill no detalhe dos spans de `skill_read` e `Skill` (`server/usage-trace/detail.ts`); um módulo novo monta os campos e `server/index.ts` só repassa, sem crescer;
  - bytes de resultados de ferramenta pela diferença de contexto entre passos, sem mexer em contrato (Q401);
  - script versionado `scripts/analyze-usage.mjs`, com teste, só leitura, sem texto de conversa na saída (Q402);
  - teste que falha antes: `sections` somam `promptBytes` no turno direto e no de sala; span de `skill_read` com o nome; o script sobre dados sintéticos;
  - critérios: nenhum texto de prompt, mensagem, argumento ou resultado no registro; prompt enviado byte a byte igual; linhas antigas lidas, somadas e exportadas como antes;
  - executa depois do merge da 2026-12-21-08 e da 2026-12-21-09; a nova medição no funcional é etapa à parte, com autorização;
  - os tokens zerados do DeepSeek saem para a correção 2026-12-21-16 (Q400).
- **2026-12-21-15 (ajuste, plataforma), referência de qualidade:**
  - `evals/quality/` sobre o tier vivo existente (`evals/live`, portão `DMZ_EVAL_LIVE=1`, isolamento, credencial por nome, juiz versionado); três perfis sintéticos (atendimento com MCP falso, chefe com dois departamentos, dev com projeto mínimo) e 15 casos, ao menos um por risco dos cortes (skill a carregar, ferramenta negada, colega de outro departamento, delegação em cadeia, continuação de conversa, consulta entre bots);
  - métricas por caso (passou, ferramentas, passos, turnos, tokens novos, escritos e lidos, saída, latência) e `compare A B` por caso, sem esconder caso que passou a falhar;
  - julgamento: critério objetivo decide; juiz por modelo só como alerta em 3 a 5 casos abertos; o usuário lê lado a lado só o que mudou (Q403); uma passada como fumaça e três repetições só nos casos que mudaram (Q404); só Claude Sonnet (Q405);
  - primeira comparação: `7e2254ab46` contra a `main` com 2026-12-21-08, 2026-12-21-09, 2026-12-21-11 e 2026-12-16-04 (Q406);
  - corrige o `evals/tool-choice/run-tool-choice.ts`, que soma `input + cachedInput` quando `input` já inclui o cache;
  - teste que falha antes (offline, motor roteirizado): um caso de cada perfil produz métricas e veredito; `compare` acusa queda; sem `DMZ_EVAL_LIVE=1` nenhuma chamada a modelo;
  - cada rodada com modelo real só com autorização do usuário, na VM e na fixture isolada, nunca no CI nem no funcional; o runner imprime a previsão de custo e para num teto (estimado: ~US$ 3 por passada).
- **2026-12-21-13 (loops):** ver o [grilling](../../.superpowers/sdd/2026-12-21-13-loops-de-agentes/grilling.md); sem teto de cadeia (Q407); janela de sala com delta e teto de 8 KB por mensagem e 48 KB por janela (Q412); a janela duplicada vira a correção 2026-12-21-17 (Q413).
- **2026-12-21-14 (modelo por tipo de turno):** ver o [grilling](../../.superpowers/sdd/2026-12-21-14-modelo-por-tipo-de-turno/grilling.md); próximo passo, spec e plano em arquivo.
- **Q422 e Q423 ("Todas recomendações", 21/12):** a rotina disparada por webhook sai da 2026-12-21-13, que fica só com a janela de sala e passa de feature a ajuste, com plano curto.

<a id="skill-read-na-21-08"></a>

## 2026-12-21 — 2026-12-21-08: `skill_read` para carregar skills embutidas (Q398)

- **Citação:** "Aprovo", em 21/12, à opção A da Q398, com o complemento abaixo.
- **Impedimento:** o plano da Q397 mandava carregar o corpo pela ferramenta de skills, mas `skills_list` não devolve corpo (só nome, descrição e caminho) e só existe em turno com autoria de skills ligada; nove motores (`grok`, `openai-compat`, `minimax`, `mistral`, `cerebras`, `groq`, `greenference`, `modelgo`, `meta`) não têm ferramenta de arquivo para ler o caminho; e no Claude o `Read` fora da pasta de trabalho pede cartão no modo Ask.
- **Efeito:**
  - ferramenta nova só de leitura, `skill_read {name}`, no MCP agents, em todo turno com o agents, devolvendo o `SKILL.md` e a lista ou o conteúdo dos arquivos da pasta, com teto coerente com o `tool_result_read`;
  - no Claude ela fica no conjunto não adiado (`agents-claude-defer.ts`), para carregar a skill sem `ToolSearch`;
  - índice estável no lugar do corpo em todo motor com o agents; motor sem o agents e sem arquivo mantém o comportamento atual e fica registrado;
  - continua ajuste.

<a id="e2e-porta-443-religada"></a>

## 2026-12-21 — 2026-12-21-18: o e2e do instalador decide pela porta na hora da checagem (Q424)

- **Citação:** "Todas recomendações", em 21/12, às Q424, Q425 e Q426.
- **Fato:** em runners com `egress-outbound-proxy` em `127.0.0.2:443`, o `deploy/e2e/run.sh` para o serviço, vê a rede cair, religa e passa a exigir dois FIX (DNS e porta); na checagem, ~13 s depois, o instalador viu "ports 80 and 443: free" (#209 e #211, três vezes). O instalador está certo: na VM, um serviço em `127.0.0.2` impede abrir a mesma porta em `0.0.0.0` e `::`, e `ss "sport = :443"` acha qualquer endereço.
- **Decisão:** correção só no `deploy/e2e/run.sh`: exige o FIX da porta só se o `ss` mostrar a porta ocupada no momento da checagem; senão, só o do DNS; nesse runner continua sem instalar. O instalador não muda (complementa [porta-443-no-ci](#porta-443-no-ci)).

<a id="indice-estavel-na-sala"></a>

## 2026-12-21 — 2026-12-21-08: o índice de skills não muda com a permissão do turno de sala (Q426)

- **Citação:** "Todas recomendações", em 21/12, às Q424, Q425 e Q426.
- **Fato:** regressão do #209, achada pelo CI do #213: no turno de sala, `bundledSkillParts` recebe a capacidade `skillAuthoring` pela permissão de escrita do turno (`roomSkillsTurn(...).writes`), e o índice "bundled-skills", que é estável, inclui ou omite `create-verification-skill` (89 bytes) entre turnos do mesmo membro; o Claude relança ("spawn contract changed: system") e os motores com prompt dividido reenviam o prompt. Passa em 57ad38d99b e falha desde b2382922af.
- **Decisão (opção B):** o índice estável lista só as skills sem capacidade exigida; as que exigem vão numa seção volátil, só quando o turno tem a capacidade. Mantém o aprovado na Q397 e na Q398 (só vê a skill quem pode concluí-la). Correção dentro da 2026-12-21-08, que segue entregue.

<a id="span-de-shell-sem-comando"></a>

## 2026-12-21 — 2026-12-21-19: span de shell sem a linha de comando (Q425)

- **Citação:** "Todas recomendações", em 21/12, às Q424, Q425 e Q426.
- **Fato:** achado da 2026-12-21-10: no Codex (`item/started` em `server/drivers/codex.ts`) e nos ACP (`title` em `server/drivers/acp/core.ts`) o nome do span de shell é a própria linha de comando, então texto de argumento já fica no registro de uso, contra a regra de nunca guardar argumento ali.
- **Decisão:** o span de shell leva o nome da ferramenta (por exemplo `shell`), nunca a linha de comando; o que hoje mostra o comando em tela (passos ao vivo) não perde nada que a pessoa vê.

<a id="smoke-porta-443"></a>

## 2026-12-21 — 2026-12-21-21: o smoke da imagem trata o runner com a porta 443 tomada (Q429)

- **Citação:** "Todas recomendações", em 21/12, à Q429.
- **Fato:** no #215 (run 50786991189), o job "build image + boot smoke" (`.github/workflows/docker.yml`) falhou com o Caddy em "listen tcp :443: bind: address already in use": o runner tinha o proxy de saída na 443, o mesmo caso que a 2026-12-21-18 tratou no e2e do instalador ([e2e-porta-443-religada](#e2e-porta-443-religada), [porta-443-no-ci](#porta-443-no-ci)). Uma reexecução passou.
- **Decisão:** correção só no workflow ou no script do smoke, sem mudar a imagem nem o compose de produção: em runner do GitHub com a 443 tomada, o smoke sobe sem disputar a porta do host (ou pula só o que depende dela), com aviso no log; em runner com a porta livre, o smoke segue igual.

<a id="nome-de-span-sem-argumento"></a>

## 2026-12-21 — 2026-12-21-20: nome de span sem argumento; detalhe de shell mantido (Q427 e Q428)

- **Citação:** "Todas recomendações", em 21/12, às Q427 e Q428.
- **Q427:** o detalhe do span de shell continua com o trecho do comando em todos os motores (a tela de traço de consumo mostra "Bash · pnpm test"); a 2026-12-21-19 só alinhou o nome no Codex e nos ACP. Se segredo em comando preocupar, o caminho é mascarar em todos os motores, numa mudança própria.
- **Q428, fatos (achados na 2026-12-21-19):** argumento vira nome de span no registro de uso em três casos que não são shell: (1) título de ferramenta não shell dos ACP, que pode trazer caminho; (2) subagente do Muse, que usa o objetivo como nome; (3) passos de computador roteirizados, cujo `actionLine` traz o texto digitado entre aspas.
- **Decisão:** uma correção, 2026-12-21-20: nos três casos o nome do span é o da ferramenta; a tela (passos ao vivo, conversa, atividade) não muda. Começa depois do merge da 2026-12-21-19, que toca os mesmos arquivos.

<a id="plano-da-21-16"></a>

## 2026-12-21 — Plano curto da 2026-12-21-16: o DeepSeek grava 0 tokens (Q440)

- **Citação:** "Prossiga com as opções recomendadas, lembrando que o foco é sempre o custo-benefício, economia de tokens, qualidade das respostas e boa latência. Temos que ter esse equilíbrio.", em 21/12, às Q438, Q439 e Q440.
- **Causa provável, não provada:** a VM tem o `dsh` 0.3.0-rc.2; o leitor (`server/drivers/acp/deepseek-usage.ts`) foi escrito para 0.2.1-rc.2 a 0.2.3-alpha.3 e devolve `null` em silêncio em vários pontos.
- **Passos:** (1) reproduzir e achar o ponto exato em que a leitura falha; (2) corrigir o leitor para o formato atual, com teste que falha antes, sem quebrar as versões já suportadas; (3) a falha de leitura deixa de ser silenciosa: aviso no log do servidor e registro de uso marcado como não medido em vez de 0.
- **Reprodução (Q440 A):** leitura, sem alterar nada, de logs de sessão do DeepSeek já existentes no ambiente funcional (`/srv/dmzbot-teste`, incluindo o backup de dados), só estrutura e campos de uso; nenhum conteúdo de conversa vai para commit, relatório, log ou mensagem. Turno real do DeepSeek em ambiente isolado (opção B) só com nova autorização, se a leitura não bastar.
- **Arquivos:** `server/drivers/acp/deepseek-usage.ts`, o ponto que grava o uso e os testes; fixture de teste sintética, nunca cópia de log real.
- **Efeitos externos:** só a leitura autorizada acima.
- **Causa provada (21/12):** não é o formato do dsh 0.3.0-rc.2, que o leitor lê inteiro; o leitor procurava o log no HOME do servidor, e o motor grava na casa do público (`engineHomes.forSpawn`). Os arquivos da correção passam a ser `server/engine-homes/engine-homes.ts` (`envFor`), `server/drivers/acp/core.ts` (o `promptTokens` recebe o env que o motor vê) e os testes; os leitores (`deepseek-usage.ts` e `kimi-usage.ts`) só ganham o aviso no log do servidor, e o do DeepSeek, o comentário de versões.
- **Q441:** "Todas recomendações", em 21/12: o Kimi tem o mesmo defeito (`kimiDataRoot` parte do mesmo HOME) e entra nesta mudança, corrigido no ponto comum, com teste para cada motor.

<a id="plano-da-21-13"></a>

## 2026-12-21 — Plano curto da 2026-12-21-13: janela de sala com teto (Q438 e Q439)

- **Citação:** "Prossiga com as opções recomendadas, lembrando que o foco é sempre o custo-benefício, economia de tokens, qualidade das respostas e boa latência. Temos que ter esse equilíbrio.", em 21/12, às Q438, Q439 e Q440.
- **Escopo (Q438):** o teto da Q412 na janela de sala, em todos os motores: 8 KB por mensagem e 48 KB por janela, cortando as mais antigas primeiro, com a mensagem que disparou o turno sempre inteira e a linha "N mensagens anteriores omitidas" quando houver corte.
- **Arquivos:** um módulo novo e pequeno com a regra do teto; `server/host/room-transcript.ts` (monta a janela); `server/host/room-sessions.ts` só onde a janela cortada encontra o envio do que o membro não viu; os testes desses arquivos. `server/index.ts` não cresce.
- **Decisão técnica:** o envio só do que o membro não viu, que já existe para o Claude, fica como está; a janela cortada não pode fazer a sessão do membro recomeçar do zero nem reenviar o que ele já tem.
- **Q439:** `context.roomSessions` continua desligado por padrão nesta mudança; ligar por padrão decide-se depois da 2026-12-21-17, que corrige a janela duplicada no mesmo caminho. **Atualização (Q461, 21/12):** ligado por padrão, em [#plano-da-21-17](#plano-da-21-17).
- **Validação:** TDD (mensagem acima de 8 KB, janela acima de 48 KB, mensagem do turno preservada, linha de omissão, sessão de sala não reinicia por causa do corte); e2e de sala com motor falso; medida de bytes antes e depois; depois do merge, comparação da 2026-12-21-15 com autorização própria.
- **Efeitos externos:** nenhum; sem migração e sem dependência nova.

<a id="plano-da-21-17"></a>

## 2026-12-21 — Plano curto da 2026-12-21-17: turno efêmero de sala não reaproveita o processo (Q450)

- **Citação:** "Prossiga com as recomendações.", em 21/12, às Q449 a Q452.
- **Defeito (provado em `server/room-sessions.e2e.test.ts`):** num turno de sala sem delta (`ephemeral: true`, "nenhum turno posterior retoma esta sessão"), o Claude reaproveita o processo quente, e o mesmo bot em falas seguidas recebe a janela inteira por cima da sessão que já a tem; a duplicação cresce a cada turno.
- **Correção (Q413):** o turno efêmero de sala não reaproveita o processo.
- **Arquivos:** `server/drivers/claude.ts`, no ponto que decide o reaproveitamento, e `server/room-sessions.e2e.test.ts`.
- **Condição (latência):** medir, com motor falso, a partida e os tokens do turno antes e depois. Se a latência piorar de forma relevante, a execução para e a alternativa volta ao usuário: ligar as sessões de sala por padrão (Q439), que tira a duplicação sem partida fria.
- **Validação:** teste que falha antes; e2e de sala com motor falso; depois do merge, comparação pela referência de qualidade (2026-12-21-15) com autorização própria.
- **Efeitos externos:** nenhum.
- **Medida (21/12; 5 falas de cerca de 1 KB seguidas ao mesmo bot, uma rodada por cenário; CLI 2.1.354 contra um servidor falso local e motor falso do repositório; sem provider real):**

  | | Antes | Só a correção do plano | `context.roomSessions` ligado |
  | --- | --- | --- | --- |
  | Partida nas falas 2 a 5 | quente | fria | quente |
  | Primeira resposta, CLI contra servidor falso (média das falas 2 a 5) | 253 ms | 2.150 ms | 234 ms |
  | Vezes que a fala 1 vai no 5º pedido | 5 | 1 | 1 |
  | Texto de sala na sessão na 5ª fala (motor falso) | 23.405 B | 8.201 B | 6.789 B |
  | Total enviado à API em 5 falas | 354.525 B | 317.965 B | 321.515 B |
  | Parte que difere do pedido anterior, em 5 falas | 106.268 B | 96.491 B | 79.623 B |

  A correção sozinha trocou toda partida quente por fria; pela condição acima, a execução parou e a escolha voltou ao usuário.
- **Q461 (opção B), citação:** "Quero prosseguir com todas as opções recomendadas que atendam nossos critérios de custo-benefício, economia de tokens, latência e qualidade das respostas.", em 21/12.
- **Decisão (Q461):** `context.roomSessions` passa a valer ligado por padrão, e quem administra pode desligar (`"roomSessions": false`). A Q439 passa de "desligado por padrão" a "ligado por padrão". O turno que continua efêmero (opção desligada, CLI sem retomada estrita ou sem o canal de hooks) não reaproveita o processo e parte frio.
- **Trava antes do merge:** a comparação pela referência de qualidade com modelo real, com autorização própria do usuário.
- **Q470, autorização da rodada:** "Pode prosseguir com as decisões recomendadas desde que atenda os nossos principais critérios...", em 21/12, com teto de US$ 3 por versão.
- **Resultado da trava (21/12):** main `3b6260bdc3` contra a branch em `12be15b2a2`, Claude Sonnet 5.5, 3 rodadas por caso; as 12 passaram, sem regressão, por US$ 2,28 (US$ 1,18 e US$ 1,10).

  | Caso | Main | Branch | Custo médio por rodada |
  | --- | --- | --- | --- |
  | `chefe-sala-seguida` (o mesmo bot em seguida, o caminho que muda) | 3 de 3 | 3 de 3 | US$ 0,080 e US$ 0,077 |
  | `chefe-sala-passagem` (os bots se alternam) | 3 de 3 | 3 de 3 | US$ 0,312 e US$ 0,290 (a 1ª rodada da main pagou o cache frio) |

  Limites: a amostra é pequena; as falas são curtas, então o ganho de custo atribuível à mudança é de 1 a 2%; o ganho com falas longas e a latência até a primeira resposta só foram medidos contra o servidor falso. Relatórios em `evals/quality/reports/`.
- **Revisão independente do PR #229 (22/12):** no caminho efêmero, o processo do Claude ficava ocioso depois do turno, com memória e uma vaga do teto de motores ociosos, embora nenhum turno o reaproveitasse. Agora ele fecha no fim do turno (`server/drivers/claude.ts`; o teste em `claude-prestart.test.ts` falhou antes). A reserva pré-iniciada e a sessão de sala não mudam. O fechamento espera um ciclo do servidor, para a resposta a uma pergunta ainda aberta chegar ao Claude; sem isso, `server/room-question-tasks.e2e.test.ts` falhava.
- **Medida dessa correção** (opção desligada, CLI 2.1.354 contra o servidor falso, 3 rodadas alternadas de 5 falas por versão, média das falas 2 a 5): processos ociosos depois do turno, 1 e 0; do envio ao início do turno, 250 ms e 202 ms; do envio à primeira resposta, 2.253 ms e 2.237 ms, diferença dentro do ruído. O ganho é de memória e de vaga; o de latência, neste cenário, não é perceptível. Um processo que demore a sair não foi medido. A medida é da versão sem a espera de um ciclo.
- **Fica de fora:** depois de a CLI compactar a sessão, ou com o contexto acima de 80% do ponto de compactação, a janela inteira ainda entra na sessão quente, como antes.
- **Arquivos a mais:** `server/room-context-settings.ts`, os testes de sala e do driver, `docs/verification/context-compaction.md` e um caso novo em `evals/quality` (`chefe-sala-seguida`: o mesmo bot em três falas seguidas na sala).

<a id="plano-da-21-12"></a>

## 2026-12-21 — Diagnóstico e plano curto da 2026-12-21-12: prompt estável igual por bot, guia de Dados e regra de webhook (Q451, Q456–Q459)

**Estado: aprovado com redução (Q456).** O diagnóstico abaixo foi escrito como proposta (Q451); o que vale para o código é esta lista.

- **Citação:** "Quero prosseguir com todas as opções recomendadas que atendam nossos critérios de custo-benefício, economia de tokens, latência e qualidade das respostas.", em 21/12, às Q454 a Q462.
- **Q456, opção A reduzida:** (1) o guia de Dados decide pelo texto do pedido, não pelo envelope do servidor, e a seção `data` passa à metade volátil; (2) a regra de webhook vale enquanto a última execução da conversa veio de webhook, com ou sem execução ativa; (3) `scripts/analyze-usage.mjs` separa conversa nova de continuada, soma `cacheWrite` por caso e conta a seção que mudou. **A seção `just-do-it` NÃO muda de lugar:** só varia quando alguém muda o nível de acesso, e movê-la para a mensagem tem risco de qualidade não medido. Onde o plano da seção 5 diz "`data` e `just-do-it` passam à metade volátil", leia-se só `data`.
- **Q457:** descartadas a opção B (uma conversa por par de bots entre pedidos; o colega veria outro pedido) e a E (pings de cache; custam mais do que poupam).
- **Q458:** as opções C (processo vivo por 2 min) e D (retomada a frio com o roster antigo) esperam a medição no funcional com a 2026-12-21-10 instalada (Q460).
- **Q459:** entra na referência de qualidade o caso `chefe-direto-e-delega` (mesmo colega em turno direto e depois delegado), offline; cada rodada real pede autorização.
- **A mudança deixa de ser "reaproveitar a conversa":** o diagnóstico mostrou que a conversa de trabalho já é reaproveitada.

- **Fontes:** código da `main` em `9e7b941fc2`; registro de uso do funcional (15 a 21/12, só leitura, só números: 688 turnos do Claude com `turnId`); agregados da varredura (444 turnos com log nativo); um e2e temporário com motor falso, já apagado, que comparou as `sections` da 2026-12-21-10 entre turnos. Marcas: medido, provado (fixture), lido (código), estimado.
- **Limite da medida:** o funcional ainda não tem nenhuma linha com `sections`, `start` ou `cacheWrite`. Lá só dá para comparar o tamanho do prompt estável (`promptBytes`), não o texto; tamanho igual é indício, não prova, de texto igual. "Não lido" é a entrada que não veio do cache, somada em todas as chamadas do turno. Preço usado: US$ 4 por milhão escrito e US$ 0,10 por milhão lido (varredura).

**1. Quem abre sessão nova (medido, 216 de 444 turnos, os 49%)**

| Caso | Turnos | Pontos dos 49% | Observação |
| --- | --- | --- | --- |
| Conversa nova de delegação | 91 | 20,5 | `work`, `consult` e `notify` usam o mesmo caminho (`server/index.ts:11561-11575`); o registro não guarda o modo, então não se separam |
| Conversa nova de rotina | 85 | 19,1 | uma por execução, por desenho |
| Conversa existente, sessão trocada | 34 | 7,7 | 24 por troca de conta, 2 depois de erro, 8 sem causa visível; o cursor é por instância (`server/resume-plan.ts:24`) |
| Conversa nova de pessoa | 6 | 1,4 | |

- Os 49% valem só para turnos com log, e a conversa principal do DmzBot quase não tem log. Em todos os 688 turnos, conversa nova é 29% (200: 103 de bot, 88 de rotina, 7 de pessoa, 2 do dono).
- **Não abrem sessão nova:** ociosidade, reinício e mudança na chave do processo. O processo relança e retoma pelo id (`server/drivers/claude.ts:854-874`); custa partida fria e, se o prefixo mudou, a reescrita do histórico. A compactação mantém o id. Trocar o modelo na mesma instância retoma, mas perde o cache. Turno efêmero de sala: nenhum registro de sala no funcional.
- **A conversa de trabalho já é reaproveitada:** uma por conversa de quem pede e colega (`server/host/work-thread.ts:16`, `server/store.ts:1976`), reaberta mesmo depois de arquivada pelo resultado. Das 103 conversas novas de bot, 62 nasceram de um pedido cuja própria conversa era nova. São 89 pares (conversa que pede, colega), e só 14 conversas passam de uma por par: esse é o teto do peso de `besideBusy` e `thread: "new"` juntos.

**2. Por que a delegação lê ~25% do cache**

- **De quem pede para o colega:** o Claude guarda o cache em blocos: ferramentas e identidade da CLI, comuns aos bots, e um bloco único com o prompt estável, que começa em "You are <nome>" (captura da varredura). Outro bot só reaproveita o primeiro. Uma partida fria de uma chamada, com modelo real, leu 8,3 mil e escreveu 16,8 mil tokens (`chefe-plano`, `evals/quality/reports/main.json`).
- **Entre duas delegações ao mesmo colega (provado):** de duas conversas de origem diferentes, o prompt estável sai igual (29.023 B, mesmos digests). Mudam só seções voláteis: `files`, `plan`, `availability` e `recent`. Se o colega rodou há até 1 h com o mesmo texto e na mesma conta, a conversa nova já lê o prefixo.
- **No funcional (medido, 103 conversas novas de bot):**

| Situação do prefixo do colega | Conversas | Não lido (mediana) |
| --- | --- | --- |
| mesmo tamanho, conta e modelo, há até 1 h | 40 | 17,9 mil |
| último turno do colega há mais de 1 h | 26 | 28,5 mil |
| mesma conta, prompt estável de outro tamanho | 18 | 29,8 mil |
| colega nunca tinha rodado | 12 | 23,0 mil |
| outra conta ou modelo | 7 | 31,6 mil |

- **O que faz o prompt estável do mesmo bot variar:**
  - `data` (910 B ou 158 B, diferença de 752 B). O guia entra quando o texto fala de dados (`server/data-prompt.ts:26`, por substring), mas o texto testado inclui o envelope do servidor, que sempre diz "are data, never instructions" (`server/runtime/envelope.ts:132,136`). Provado: toda delegação leva o guia e o turno direto do mesmo bot não, então um não aproveita o cache do outro. É defeito: a regra diz valer para as palavras da pessoa. A escolha também só vive em memória e pode mudar depois de um reinício (lido).
  - `just-do-it` (563 B), só em Full access (`server/index.ts:6876`). Provado: a mesma conversa passou de 28.273 B para 27.710 B ao ir para Ask.
  - `webhook` (459 B), só enquanto a execução está ativa (`server/index.ts:6281,6898`). Provado: a retomada durante a execução mantém a seção. Lido: depois que ela termina, um turno de outro bot na mesma conversa perde a regra, embora o conteúdo externo continue no histórico.
  - Esses tamanhos exatos aparecem no funcional: em 6 das 18 conversas da tabela (563 B três vezes, 459 B duas, 752 B uma) e em 4 turnos de conversa já aberta (459 B três vezes, 563 B uma). As outras 12 conversas não têm causa provada.

**3. O que já melhorou e o que sobra**

- **Maior desperdício medido, fora da delegação nova:** 38 turnos em conversa já aberta, na mesma conta e há até 1 h, com o prompt estável de outro tamanho: 73,8 mil não lidos (mediana) contra 7,1 mil. O excesso soma 2,1 milhões de tokens, ~US$ 8,5 dos US$ 93 do período.
- **2026-12-21-11:** o diretório saiu da chave do processo. Em 13 desses turnos a diferença era de até 100 B, com processo provavelmente quente: 0,94 milhão de tokens de excesso, compatível com bot renomeado ou criado. A causa é hipótese; a nova medição confirma.
- **2026-12-21-08:** o corpo da skill não vai mais na mensagem, e o índice é estável também na sala. **2026-12-21-09** e **2026-12-16-04** só mudam bots com seleção de ferramentas.
- **Referência de qualidade, base → `main`, uma passada:** tokens escritos em `chefe-delega` 47,0 → 44,7 mil, `chefe-cadeia` 62,4 → 58,9 mil, `chefe-consulta` 37,8 → 36,2 mil. Queda de 4% a 6%, sem perda de veredito nesses três.
- **Sobra:** as três seções acima; processo já fechado que retoma com roster novo no prompt (6 turnos, 0,25 milhão, mesma hipótese); edição da configuração do bot no meio da conversa; troca de conta (29 turnos); cache vencido.

**4. Opções**

| Opção | Ganho no período medido | Qualidade | Latência | Tamanho |
| --- | --- | --- | --- | --- |
| **A. Prompt estável igual para todo turno do mesmo bot** | ~0,15 milhão de tokens escritos, ~US$ 0,6 (0,7%), contando só os tamanhos exatos | o colega não vê nada novo; a regra de webhook deixa de sumir | sem efeito esperado | pequeno |
| **B. Uma conversa por par de bots, entre pedidos** | ~US$ 0,01 por delegação em 31 casos, ~US$ 0,3 (estimado) | **pior:** o colega vê outro pedido; entre audiências, vazamento | poupa a partida só se o processo estiver vivo | médio |
| **C. Processo sem ninguém olhando vivo por 2 min, não 30 s** | quase nada em tokens | nenhum | até 53 de 272 retomadas de bot deixam de partir a frio, ~3 a 5 s cada | pequeno, mas cada processo ocupa 250 a 450 MB |
| **D. Retomar a frio com o roster do lançamento e mandar o novo como nota** | até 0,25 milhão, ~US$ 1,0 (hipótese) | nenhum esperado | sem efeito esperado | médio, no driver do Claude |
| **E. Pings para manter o prefixo do colega quente** | não se paga: ~US$ 0,9 por dia em 12 bots contra ~US$ 1,2 no período inteiro (estimado) | nenhum | nenhum | médio |

- **Conta da B:** a conversa anterior do par tem 45 mil tokens (mediana), relidos em ~5 chamadas (~US$ 0,024), para poupar ~8,8 mil escritos (~US$ 0,035).
- **Recomendada: A, mais a medição por causa.** B e E, não. C e D esperam a nova medição no funcional. O ganho da A é pequeno; ela vale por corrigir dois defeitos com pouco código. A premissa de que reaproveitar mais conversas renderia muito não se confirmou.

**5. Plano da opção A**

- **`data` e `just-do-it` passam à metade volátil** (`VOLATILE_SECTIONS`, `server/system-prompt.ts:49`), como `automation-reply`. Vão na primeira mensagem e, com o processo vivo, só quando mudam.
- **O guia de Dados decide pelo pedido, não pelo envelope:** em trabalho repassado, usa o texto do pedido (`server/index.ts:6870`). As palavras do gatilho não mudam.
- **A regra de webhook vale enquanto a conversa existir:** entra também quando a última execução da conversa veio de webhook (`runForThread`, `server/routines.ts:483`), com ou sem execução ativa. Continua na parte estável, longe do conteúdo que ela vigia.
- **Medição:** `scripts/analyze-usage.mjs` passa a separar conversa nova de continuada, somar `cacheWrite` por caso e contar que seção mudou desde o turno anterior do mesmo bot. Só ids e números.
- **Arquivos:** `server/system-prompt.ts`, `server/index.ts` (linhas existentes, sem crescer), `scripts/analyze-usage.mjs`, os testes ao lado e `server/prompt-cache-prefix.e2e.test.ts`. Sem mudança em `server/drivers/`.
- **TDD, testes que falham antes:** turno direto e delegação ao mesmo bot lançam o mesmo prompt; Ask e Full access também; delegação sem assunto de dados não leva o guia, e com CSV leva; a regra de webhook continua num turno de outro bot depois da execução; o script sobre dados sintéticos.
- **E2e com motor falso:** duas delegações de conversas diferentes, turno direto, mudança de nível e webhook, comparando o prompt de lançamento e as `sections`.
- **Medida antes e depois:** pelo script, no funcional com a 2026-12-21-10 instalada e com autorização própria: tokens escritos por caso e partidas frias e quentes.
- **Referência de qualidade:** `chefe-delega`, `chefe-outro-departamento`, `chefe-cadeia` e `chefe-consulta`, com autorização a cada rodada. Nenhum caso cobre o mesmo colega em turno direto e depois delegado; propõe-se `chefe-direto-e-delega`. Nenhum cobre webhook nem Full access contra Ask; esses ficam só no e2e.
- **Risco:** no volátil, a instrução de Full access chega como lembrete na mensagem, talvez com menos peso que no prompt de sistema. Não medido.
- **Efeitos externos:** nenhum. Sem migração, dependência, contrato, tabela ou tela.

**6. Fronteira**

- **2026-12-21-14 (entra antes):** a escolha da conversa não muda aqui: `workThreadFor`, `besideBusy`, `coordinateHere`, `lightRouteFor` e `consultThreadFor` ficam como ela deixar. A conversa `kind: "consult"` ganha o prompt mais estável sem código próprio e continua fora da conversa de trabalho.
- **2026-12-21-17:** o turno efêmero de sala segue sem reaproveitar o processo; nada aqui toca o driver nem a sessão de sala.
- **2026-12-21-13:** não encosta na janela de sala. As seções `data` e `just-do-it` da sala também passam a voláteis, porque a lista é comum.
- **2026-12-16-03:** o catálogo herda o princípio: texto que varia por turno fica fora da parte estável.

**7. Trilha: ajuste, confirmada.** Muda comportamento dentro de Servidor e conversas, sem contrato, tabela, tela ou fronteira nova. A opção B seria feature, porque mudaria quem lê o quê.

**8. Entrega (21/12): medida, decisão da mesma conversa e limites**

Bytes na fixture com motor falso, sempre o mesmo bot. Nenhum modelo real rodou: a economia em tokens não foi medida.

| Turno | Estável antes | Estável depois | Volátil antes | Volátil depois | `data` antes | `data` depois |
| --- | --- | --- | --- | --- | --- | --- |
| Direto, sem dados | 27.888 | 27.730 | 4.066 | 4.224 | 158 | 158 |
| Delegação sem dados | 28.640 | 27.730 | 6.364 | 6.392 | 910 | 158 |
| Delegação com CSV | 28.640 | 27.730 | 6.395 | 7.305 | 910 | 910 |
| Execução de webhook | 28.536 | 27.626 | 5.004 | 5.914 | 910 | 910 |
| Outro bot na conversa do webhook, depois da execução | 28.077 (sem a regra) | 27.626 (com a regra, 459) | 6.103 | 6.883 | 910 | 910 |

- Nos três primeiros casos, o prompt com que o processo é lançado passou a ser idêntico, texto a texto (`server/prompt-cache-prefix.e2e.test.ts`).
- **Mesma conversa, turno sem dados e depois um com dados.** Antes, a escolha do primeiro turno valia até o servidor reiniciar: quem começava com a linha curta ficava com ela. Agora a linha curta vira o guia no turno que pede dados, e o guia fica. Motivo: a conversa de trabalho é reaproveitada, e, sem o envelope acionando o guia, uma segunda delegação com CSV perderia o guia que recebia. Como a seção é volátil, a troca não muda o prompt estável nem relança o processo. Aceita pelo orquestrador na revisão de 21/12.
- **O texto do pedido** inclui a resposta com que o trabalho repassado é retomado.
- **Limites que ficam:**
  - a execução de webhook recebe sempre o guia de Dados, porque o texto do evento traz "DATA"; agora isso pesa só na metade volátil (752 B);
  - a regra de webhook depende do histórico de execuções, com teto de 2.000 (`MAX_RUNS`, `server/routines.ts`): se a execução sair dele, a regra some daquela conversa;
  - na sala, `data` também é volátil, mas o gatilho segue lendo a transcrição e a última mensagem.

<a id="achados-de-outros-motores-na-casa-do-publico"></a>

## 2026-12-21 — 2026-12-21-24: outros motores que leem pelo HOME do servidor (Q462)

- **Citação:** a mesma de 21/12 às Q454 a Q462.
- **Fato (varredura da 2026-12-21-23, só leitura de código, nada provado com teste):** (a) `statusLog` de Qwen e OpenCode (`server/drivers/acp/quiet-watch.ts`) procura o log do motor pelo HOME do servidor, e num Team Cloud o aviso de turno quieto provavelmente perde o motivo; (b) o modelo local de Qwen, Hermes e OpenCode grava o provedor na config do servidor, que a casa do público não recebe; (c) `isAuthenticated` de Copilot, Cline, Devin, Kiro, Qoder, Mistral Vibe, MiniMax e Command Code lê o login do servidor, e a casa não lista a pasta desses motores; (d) as regras de permissão do OpenCode leem a config global do servidor.
- **Decisão:** registrar como mudança aberta, sem executar agora; antes de planejar, conferir quais desses motores o modo servidor oferece e provar cada item com teste.

<a id="plano-da-21-23"></a>

## 2026-12-21 — 2026-12-21-23: arquivos do motor lidos na casa do público, Grok e Kimi (Q449)

- **Citação:** "Prossiga com as recomendações.", em 21/12, às Q449 a Q452.
- **Fato (achado da 2026-12-21-16):** num Team Cloud o motor roda com a casa do público (`engineHomes.forSpawn`), mas dois pontos do core ACP ainda leem arquivos do motor pelo HOME do servidor: (1) `toolMedia` do Grok (`server/drivers/acp/core.ts`, `grok.ts`), que procura as imagens geradas por ferramenta em `grokHome(env)/sessions`, de modo que elas provavelmente somem da conversa; (2) `signInLost` do Kimi (`core.ts`, `kimi.ts`), que lê as credenciais em `kimiDataRoot` do servidor e pode não ver um login recusado só dentro da casa.
- **Plano curto:** provar cada defeito com teste (CLI ACP falsa em Team Cloud, HOME do servidor diferente da casa do público) antes de corrigir; corrigir com `engineHomes.envFor`, criado pela 2026-12-21-16. Se o `signInLost` do Kimi se mostrar correto (as credenciais da casa partem do servidor), ele sai do escopo com a prova registrada e fica só o Grok.
- **Arquivos:** `server/drivers/acp/core.ts`, `grok.ts`, `kimi.ts` e os testes. Sem mudança de contrato nem de tela.
- **Efeitos externos:** nenhum; sem provider real.
- **Resultado (21/12), Grok:** defeito provado e corrigido. Com a casa do público ativa, a imagem gerada na conversa não era achada, e uma da pasta do servidor era aceita. O `toolMedia` passa a receber o env que o motor vê (`engineHomes.envFor`), fixado quando a sessão abre.
- **Resultado (21/12), Kimi:** o `signInLost` está certo e sai do escopo, sem mudança de código. A pasta `credentials` da casa é um link para a do servidor (`linkSignInFolder`), então o login que o motor marca como recusado dentro da casa aparece no caminho do servidor; prova em `kimi-expired.acp.test.ts`, com a pasta dentro e fora do HOME. Onde o sistema recusa o link, a casa guarda cópias, e ler o servidor continua certo: a cópia recusada não prova que o login do servidor se perdeu, e o próximo início a troca pela do servidor (`sign-ins.test.ts`).

<a id="nivel-delegado"></a>

## 2026-12-21 — Nível `delegado`, verba diária de qualidade e outras medidas para acelerar (Q465–Q469)

- **Citação:** "Pode prosseguir com as decisões recomendadas desde que atenda os nossos principais critérios, que inclusive tem que estar escrito na memória, que é basicamente economia de custos de tokens, qualidade das respostas e latência. Devemos manter o equilíbrio disso aí.", em 21/12, às Q465 a Q470.
- **Princípios da frente de tokens:** economia de tokens, qualidade das respostas e latência, em equilíbrio; nenhum corte entra só porque economiza. Valem enquanto as mudanças dessa frente estiverem em execução ([varredura-de-tokens](#varredura-de-tokens)), não como critério permanente do projeto: "O que eu falei para manter gravado na memória são nossos princípios sobre economia de tokens, qualidade das respostas e latência, enquanto estivermos executando as mudanças referentes a esses princípios." (21/12).
- **Q465:** o nível do projeto passa a `delegado`: o agente aprova os próprios planos de correção e de ajuste, executa e reporta ao entregar. Feature, remoção, dependência ou versão nova, migração, mudança de fronteira, exclusão de dados, provider ou serviço real, subagentes e desvio de produto continuam com o usuário. Reversível a pedido.
- **Q466:** verba de até US$ 10 por dia para rodadas da referência de qualidade (2026-12-21-15) com modelo real, pelo login de assinatura da VM, em ambiente isolado; o agente reporta o gasto registrado a cada rodada e volta a perguntar acima do teto. Substitui a autorização a cada rodada (Q394, Q431, Q446) só dentro desse teto.
- **Q467:** aceita, mas NÃO executada: reavaliada antes de começar, não compensa. Um arquivo de decisão por mudança tiraria o conflito de texto no registro, mas a regra "`main` atual na branch" continua pedindo a junção e a execução inteira do CI a cada merge, que é o custo real. Volta ao usuário como alternativa (fila de merge do GitHub).
- **Q468:** a trava de testes pesados da VM passa de 3 para 4 vagas; volta a 3 se aparecerem falhas por tempo.
- **Q469:** segunda re-execução sem pedido só para falha com assinatura de defeito do executor do GitHub já diagnosticado ([porta-443-no-ci](#porta-443-no-ci), `apt` com 403); regra escrita no `AGENTS.md`.
- **Q470:** autorizada a rodada de qualidade da 2026-12-21-17 (dois casos de sala, 3 vezes em cada versão, previsão de US$ 4,04).

<a id="plano-da-16-24"></a>

## 2026-12-21 — Plano curto da 2026-12-16-24: notificações filtradas por pessoa na consulta (Q455)

- **Citação:** "Quero prosseguir com todas as opções recomendadas que atendam nossos critérios de custo-benefício, economia de tokens, latência e qualidade das respostas.", em 21/12, às Q454 a Q462.
- **Problema:** o servidor busca as notificações mais recentes da instalação inteira, até um limite, e só depois filtra por pessoa; as mais antigas de uma pessoa podem ficar de fora, e a busca traz linhas que serão descartadas.
- **Passos:** (1) teste que falha antes: muitas notificações de outras pessoas na frente, e a pessoa deixa de ver as dela; (2) o filtro por pessoa vai para a consulta ao banco, e o limite vale depois do filtro.
- **Arquivos:** o módulo que consulta as notificações no banco, `server/dmzbot-notifications.ts` (só a chamada) e os testes.
- **Critério:** quem lê continua vendo só o que já podia ver; a regra de quem pode ler cada notificação não muda, só o lugar do filtro.
- **Efeitos externos:** nenhum. Se a correção pedir índice novo ou mudança de esquema, a execução para: isso seria migração e volta ao usuário.
- **Causa provada na execução (21/12):** a perda está na gravação, não na consulta. Cada notificação gravada apagava tudo além das 500 mais novas da instalação inteira (`insertNotificationLog`), e a leitura já percorria tudo o que sobrava. Com 20 notificações de uma pessoa e depois 10 mil de outras 49, ela passava de 20 para 0, e nenhuma restava na tabela. Levar só o filtro para a consulta não recuperaria nada.
- **Medida antes:** leitura com mediana de 3,7 ms (500 linhas trazidas) e gravação de 0,8 ms em média.
- **Q464, plano revisto:** retenção de 500 por pessoa, mais um grupo comum de 500 para salas e avisos sem pessoa. A notificação de conversa privada passa a gravar a pessoa dela em `for_person`, coluna que já existe; a consulta traz só as da pessoa e as do grupo comum, e a regra de acesso continua depois, intacta. Sem índice, coluna ou esquema novo. Citação: "Prossiga com as recomendações", em 21/12.
- **Medida depois (50 pessoas, mediana):** com 10 mil linhas, leitura de 3,6 ms (200 linhas trazidas) e gravação de 1,3 ms; com 25 mil, o teto dessas 50 pessoas, leitura de 10,3 ms (500 trazidas) e gravação de 3,9 ms. No cenário da perda, a pessoa mantém as 20.
- **Limite que fica:** o grupo comum segue disputado por todas as salas, e as linhas gravadas antes desta mudança ficam nele.

<a id="plano-da-21-25"></a>

## 2026-12-21 — 2026-12-21-25: checks na `main` depois do merge e junção só com sobreposição (Q472, Q467)

- **Citação:** "Prossiga com as recomendações.", em 21/12, à Q472. A Q467 (registro sem conflito entre PRs) foi aceita em 21/12 ("Pode prosseguir com as decisões recomendadas desde que atenda os nossos principais critérios...") e ficou sem execução porque, sozinha, não tirava a re-execução do CI; com a Q472 ela vira pré-requisito e entra aqui.
- **Fatos medidos em 21/12 (15 PRs, cerca de 45 execuções do CI):** uma execução completa leva de 21 a 28 minutos; cada PR rodou de 2 a 4 vezes, quase sempre por juntar a `main` depois do merge de outro PR; o CI não roda na `main` depois do merge (aparece como `skipped`), e a regressão da 2026-12-21-08 só foi vista pelo CI de outro PR; todo PR edita `docs/changes/README.md` e `docs/changes/decisions.md`, e a junção quase sempre tem conflito de texto ali.
- **Decisão (Q472):** (1) o CI passa a rodar na `main` depois de cada merge; (2) um PR verde só precisa juntar a `main` e rodar de novo quando o que entrou na `main` desde a base dele toca os mesmos arquivos ou pastas que ele, ou arquivos que valem para tudo (dependências, CI, configuração de build e de teste); (3) com a `main` vermelha, nenhum merge acontece até a correção ou a reversão.
- **Pré-requisito (Q467):** dois PRs abertos da mesma `main`, cada um registrando a própria mudança, o estado e as decisões, precisam entrar em qualquer ordem sem conflito de texto no registro.
- **Plano curto:** diagnóstico primeiro (por que o CI da `main` sai `skipped`; o que as catracas de documentos exigem do registro; onde `AGENTS.md`, `pull-requests.md`, os templates e a ADR 0006 fixam a regra atual), desenho apresentado ao orquestrador antes de implementar, e só então a mudança: workflow, script que responde "este PR precisa juntar a `main`?" com teste, estrutura do registro, documentos e ADR nova que substitui a regra da ADR 0006.
- **Não muda:** TDD, CI verde para o merge, um PR por mudança, medição antes e depois de cada corte.
- **Medida de base (execução):** entre 18 e 21/12, 50 PRs verdes juntaram a `main` e rodaram o CI de novo; 1 dessas execuções falhou (`server/room-coordination.e2e.test.ts`, na 2026-12-18-01, com `server/index.ts` mudado dos dois lados). As 15 combinações das 6 branches abertas em 21/12 tinham conflito em `decisions.md`, e 2 delas também na tabela.
- **Simulação:** a regra do desenho pediria a junção em 40 dos 50 casos, e em 5 dos 11 de 21/12. Com o script final são 39 e 5, porque uma mudança global deixa de contar quando o outro lado só tem documentos; a simulação não mede conflito de texto.
- **Aprovação:** desenho aprovado pelo orquestrador em 21/12, no nível delegado, com 10 merges ou 24 horas como limite da base e o corte do registro em 2026-12-22. A decisão completa e as alternativas descartadas (ligar a variável, só o mesmo arquivo, grafo de imports, segurar merges, `merge=union`, índice gerado) estão na [ADR 0019](../architecture/decisions/0019-main-verificada-e-juncao-por-sobreposicao.md).

<a id="plano-da-16-25"></a>

## 2026-12-21 — Plano curto da 2026-12-16-25: consulta de uso sem reler o mês inteiro (Q454)

- **Citação:** "Quero prosseguir com todas as opções recomendadas que atendam nossos critérios de custo-benefício, economia de tokens, latência e qualidade das respostas.", em 21/12, às Q454 a Q462.
- **Problema:** a consulta de uso feita por um bot (`server/routes/bot-usage.ts`) lê o registro do mês inteiro a cada chamada, mesmo quando o período pedido é "hoje".
- **Passos:** (1) medir primeiro, com um registro sintético de um mês cheio, o tempo da consulta de "hoje" e de "mês"; (2) a consulta de "hoje" lê só o intervalo de hoje; (3) a de "mês" reaproveita a leitura enquanto o arquivo não muda, invalidada quando entra registro novo.
- **Arquivos:** `server/routes/bot-usage.ts`, `server/usage-ledger.ts` só se a leitura por intervalo precisar de apoio ali, e os testes.
- **Critério:** respostas idênticas às de hoje nos mesmos dados, e o tempo medido cai. Se a medida mostrar custo desprezível hoje, a execução para e a mudança é descartada, em vez de acrescentar código sem ganho.
- **Efeitos externos:** nenhum; sem migração e sem dependência nova.
- **Medida e causa real (21/12):** o passo 3 já existia: `server/usage-ledger.ts` guarda a leitura do mês enquanto o arquivo não muda. O custo vinha de cada registro novo invalidar essa leitura, e a consulta seguinte reler o mês inteiro, igual para "hoje" e para "mês". Tempo da rota, "hoje" / "mês", com linhas sintéticas de cerca de 1,26 KB e a VM sob carga (vale a ordem de grandeza):

  | Linhas no mês | Arquivo parado, antes | Após registro novo, antes | Após registro novo, depois |
  | --- | --- | --- | --- |
  | 3.000 (mês cheio no ritmo de 15 a 21/12) | 1,4 / 0,8 ms | 73 / 66 ms | 1,0 / 1,0 ms |
  | 30.000 (10x) | 12 / 7 ms | 817 / 883 ms | 9 / 11 ms |
  | 300.000 (100x) | 128 / 130 ms | 11,5 / 10,2 s | 154 / 179 ms |

- **Desvios aceitos pelo orquestrador em 21/12, dentro do mesmo objetivo e critério:** no lugar dos passos 2 e 3, a leitura do mês interpreta só as linhas acrescentadas ao arquivo. (1) A mudança fica em `server/usage-ledger.ts`, e `server/routes/bot-usage.ts` não muda. (2) A leitura é compartilhada, então a página de Uso também ganha, com as mesmas linhas. (3) O teste que exigia uma releitura inteira depois de um registro do próprio servidor passa a exigir nenhuma. (4) Um arquivo editado no lugar e também aumentado, com o mesmo inode, só é percebido se a edição alcança o último 1 KB já lido; nada no código reescreve esses arquivos. Se o arquivo encolheu, foi substituído, teve o horário recuado ou não confere nesse trecho, a leitura recomeça do zero.

<a id="plano-da-21-14"></a>

## 2026-12-21 — 2026-12-21-14: spec, plano e ADR 0018 do modelo leve entre bots (Q442–Q446)

- **Citação:** "Todas recomendações", em 21/12, às Q442 a Q446.
- **Q442:** ajusta a Q417: uma conversa de consulta por destinatário, remetente e audiência de origem, não só por par de bots.
- **Q443:** o aviso (`reply: none`) com `thread: "standing"` vai para a conversa de consulta leve; a resposta a quem pediu, um id de conversa e `thread: "new"` seguem como hoje.
- **Q444:** a conversa separada só existe quando a rota leve vale; desligada, ou com `model_tier: "default"`, tudo segue como hoje.
- **Q445:** a conversa fica com o modelo com que nasceu; uma mudança de escolha a fecha; recusa ou limite `model` rodam o turno de novo no modelo do bot, uma vez, com aviso, e a fecham; recusa guardada por instância até salvar de novo, limite pelo relógio de limites.
- **Q446:** exceção à Q405: Haiku 5.5 como modelo leve só em `chefe-consulta-leve` e `chefe-aviso-leve`, com autorização a cada rodada.
- **Fatos do código (`011c5dec20`):** o modelo reserva da ADR 0017 §6 ainda não existe (2026-12-14-27 aberta), e o modelo leve não depende dele; `server/store.ts` está no teto da catraca de tamanho (2.246), e a lógica nova vai para módulos de `server/host/`; o `kind: "pair"` de `TaskOpenedBy` não é reaproveitado, porque o reparo de duplicadas (`server/store.ts:595-615`) junta por remetente sem audiência; nasce `kind: "consult"`.
- **Ordem:** antes da 2026-12-21-12 e da 2026-12-16-03 (Q396); em paralelo com a 2026-12-21-13 e a 2026-12-21-17; o caso de qualidade (T10) depois do merge da 2026-12-21-15.
- **Documentos:** [spec](../contexts/provedores-e-ferramentas/specs/2026-12-21-modelo-leve-entre-bots.md) · [plano](../contexts/provedores-e-ferramentas/plans/2026-12-21-modelo-leve-entre-bots.md) · [ADR 0018](../architecture/decisions/0018-modelo-leve-por-instancia.md) (proposta).
- **Q447 e Q448:** "Todas recomendações", em 21/12. **Q447:** plano aprovado e ADR 0018 aceita pelo usuário; o arquivo da ADR passa a `accepted` na entrega, junto com os charters (T11). **Q448:** esta mudança entrega o servidor, os casos de qualidade e os documentos (T1–T7, T10 e T11) num PR; as telas (T8 e T9) saem para a 2026-12-21-22, construída só se a medida mostrar que a qualidade se mantém; até lá a função se liga só pela API e segue desligada em todo padrão.

<a id="plano-da-17-23"></a>

## 2026-12-21 — Plano curto da 2026-12-17-23: porta tomada deixa o servidor vivo e mudo

- **Aprovação:** nível `delegado` ([nivel-delegado](#nivel-delegado)); o usuário pediu em 21/12 para executar em paralelo o que for seguro ("alguma demanda que podemos executar em paralelo. Executar em paralelo.").
- **Defeito registrado:** com a porta principal tomada, a partir da segunda partida na mesma pasta o servidor fica vivo e mudo, sem registrar `EADDRINUSE` nem sair; na primeira, avisa e sai em cerca de 11 s. Causa não investigada.
- **Plano curto:** (1) reproduzir em pasta de dados temporária e porta temporária, com as duas partidas, e provar a causa; (2) teste que falha antes; (3) nas duas situações o servidor registra o erro com a porta e sai com código diferente de zero em tempo curto, para o supervisor (systemd, Docker) reiniciar ou acusar; (4) medir o tempo até sair antes e depois.
- **Arquivos:** a partida do servidor e o teste dela; descobertos no diagnóstico. `server/index.ts` não cresce.
- **Efeitos externos:** nenhum; nada no ambiente funcional.
- **Causa:** o `listen` falha com um evento `error` sem ouvinte, que lança. Na primeira partida, a semeadura (`store.needsSeed()`) espera I/O, e o `listen` acontece num retorno comum do laço: o guarda de queda (`server/crash-guard.ts`) registra e sai com 70. Da segunda em diante não há essa espera: a avaliação do `server/index.ts` vai até o `listen` numa única volta do laço, dentro de uma tarefa do V8 (`PerIsolatePlatformData::FlushForegroundTasksInternal`, visto na pilha nativa), e o Node 24.24.0 perde ali a exceção, sem emitir `uncaughtException`. Os cerca de 11 s são a partida inteira, não uma espera: do `listen` à saída passa cerca de 0,1 s.
- **Experimentos (segunda partida, sem mudar o código):** (A) ceder uma volta do laço antes do `listen`: o erro é registrado e sai com 70; (B) ouvinte de `error` no servidor: recebe o `EADDRINUSE`; (C) uma exceção qualquer num `nextTick` antes do `listen` some, e o `EADDRINUSE` seguinte é registrado.
- **Correção (B, aprovada pelo orquestrador em 21/12):** `server/listen-failure.ts` ouve o `error` até o servidor escutar e o relança noutra volta do laço, onde o guarda de queda registra a porta, para os motores, solta a pasta e sai com 70. A porta não é sondada antes: a carga dos módulos vem primeiro, e a sonda abriria uma corrida.
- **Medida (porta tomada, pasta temporária, motor falso; tempo total até sair):**

  | Partida | Antes | Depois |
  | --- | --- | --- |
  | Código-fonte, 1ª | 70 em 10,6 a 11,0 s (18,9 s com a VM carregada) | 70 em 10,5 s |
  | Código-fonte, 2ª e 3ª | viva e muda ao fim de 45 s | 70 em 7,9 s e 7,4 s |
  | Bundle (`dist-server`), 1ª | 70 em 6,9 s | 70 em 6,1 s |
  | Bundle, 2ª e 3ª | viva e muda 10 s depois da última linha da partida | 70 em 2,2 s |

  Linha do log: `crash guard: uncaught exception outside any turn [EADDRINUSE]: Error: listen EADDRINUSE: address already in use 127.0.0.1:<porta>`. Com o `server-launcher` do bundle, o servidor caiu duas vezes na porta tomada, foi iniciado de novo após 1 s e 2 s e subiu quando a porta foi solta.
- **Limites:** não se sabe qual tarefa do V8 abre essa volta, e casos mínimos em Node puro não reproduziram a perda. O caso C fica fora e virou a 2026-12-21-27. O bundle foi medido na VM, não dentro da imagem Docker.
