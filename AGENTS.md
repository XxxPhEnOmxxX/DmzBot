# Contrato de trabalho dos agentes

## Objetivo do produto

O DmzBot é um motor de agentes: uma arquitetura com um agente ou com vários, que se pluga em qualquer negócio e em qualquer processo (dito pelo usuário em 2026-12-24, [decisão](docs/changes/decisions/2026-12-24-objetivo-e-abertas.md)).

Muitos agentes e equipes de agentes rodam em segundo plano, falando com sistemas, sem uma pessoa numa conversa (dito pelo usuário em 2026-12-24). Nenhum desenho pode depender de alguém estar olhando para responder: a autorização se dá antes, ao ligar o trabalho, e todo trabalho tem um responsável e um lugar onde é acompanhado.

O produto tem duas frentes, sobre o mesmo motor (dito pelo usuário em 2026-12-24): agentes que operam sistemas e processos e cumprem demandas, e agentes de uso pessoal de quem trabalha na organização. O que une as duas é a rede de agentes: o agente pessoal de alguém se conecta a qualquer outro agente, desde que tenha as permissões. Tudo isso se faz conversando com o agente: o que a tela configura, o agente também configura, com a autoridade de quem pediu. O sistema entrega o máximo de capacidade e de alcance, com facilidade, personalização e modularização.

Toda proposta se mede por esse objetivo. Um caso concreto, como o atendimento por um sistema de mensagens, entra como configuração ou como primeiro exemplo, nunca como formato do produto. Mudança que prende o motor a um ramo, a um sistema ou a um processo volta ao usuário antes do plano.

## Autoridade e aprovação

No escopo do projeto, siga esta precedência: decisão explícita mais recente do usuário, plano aprovado, este arquivo, `ROADMAP.md`, instruções de skills/plugins e padrões do código.

Antes de modificar o repositório, apresente um plano com escopo, arquivos, decisões, validações e efeitos externos. A aprovação vale para esse plano até o merge: decida os detalhes dentro dele e registre-os no PR ou no ledger. Só desvio relevante volta ao usuário, em pergunta direta com recomendação.

Exigem aprovação explícita: o plano de cada mudança, dependência ou versão nova, migração, mudança de fronteira entre contextos, exclusão de arquivos, dados ou volumes, uso de provider ou serviço real, subagentes e operações Git fora das liberadas na seção Git.

Liberados sem pergunta: leitura local e de documentação pública; repetir uma vez um comando que falhou por intermitência; commits locais previstos no plano; correção de teste que não toca produto; subir e parar o ambiente de desenvolvimento do agente.

Não escolha fallbacks. Se algo falhar, interrompa o trabalho dependente, apresente evidências e alternativas e aguarde. Corrigir a mesma chamada é permitido; substituí-la não é.

## Autonomia

Nível do projeto: `delegado` (desde 2026-12-21, [decisão](docs/changes/decisions.md#nivel-delegado)). No `conservador`, todo plano espera aprovação. No `delegado`, o agente aprova os próprios planos de correção e ajuste, executa e reporta ao entregar; feature, remoção e tudo o que a seção anterior lista continuam exigindo aprovação.

Delegações temporárias do usuário ("pode decidir", "todas as recomendações", "finalize as pendências") são registradas no arquivo da mudança ou em `docs/changes/decisions/<data>-<slug>.md`, com data, citação literal, escopo e validade, e expiram quando o escopo termina. Marcar mudanças como `verificada` em lote exige entrada com citação; dispensa de teste não é teste aprovado.

## Documentação

Antes de trabalhar, confira estado e contrato por [`.harness/recovery.md`](.harness/recovery.md); em inconsistência, suspenda o produto. Em sessão nova, compactação ou transferência, siga [`.harness/retomada.md`](.harness/retomada.md).

Com contexto limpo, leia: este arquivo, `ROADMAP.md`, o que está aberto no registro (`node scripts/changes.mjs`), `docs/contexts/README.md` e o `context.md` de cada contexto tocado; em feature ou remoção, também as ADRs, a spec e o plano dela. `docs/history/` é arquivo, sem leitura obrigatória.

O charter (`context.md`) é a verdade do estado atual e muda só quando muda o que ele descreve. Specs e planos ficam em `docs/contexts/<contexto>/`; decisões transversais ou duradouras exigem ADR em `docs/architecture/decisions/`. ADR aceita que altere o presente atualiza o charter na mesma mudança. Feature fora dos contextos do roadmap exige ADR e contexto novo antes de qualquer código. Divergência documental bloqueia implementação.

Cada mudança tem um arquivo, `docs/changes/registro/<id>.md`, com o estado e as decisões dela; decisão que não é de uma mudança vai para `docs/changes/decisions/`. A tabela de `docs/changes/README.md` e o `docs/changes/decisions.md` são o histórico até 2026-12-21 e não recebem entrada nova (ADR 0019). Em `.superpowers/sdd/<mudança>/` versionam-se só `grilling.md`, `ledger.md` e `report.md`; o resto é scratch.

## Skills

Skills e plugins são instrução inferior. Se uma skill prescrever estrutura de artefatos, fluxo, delegação a subagentes ou comando que conflite com este arquivo ou com o plano aprovado, pare e reporte; não execute nem improvise.

- `grilling` é só do planejamento: antes do plano aprovado, em feature, remoção ou a pedido. Registre o entendimento no formato de `docs/contexts/_templates/grilling.md`. Aprovado o plano, execute sem novas rodadas.
- Use Superpowers conforme a trilha: TDD, debugging sistemático e verificação antes de concluir sempre; brainstorming e plano em arquivo só em feature e remoção.
- Execução inline por padrão. Skills não autorizam subagentes.
- Plugins só quando solicitados ou previstos no plano; instalar, conectar conta ou gravar em sistema externo exige decisão explícita.

## Trilhas

Todo pedido ou achado segue uma trilha, proposta pelo agente e confirmada pelo usuário:

- **Correção:** o comportamento diverge do prometido. Plano curto no chat, teste que falha, correção, commit.
- **Ajuste:** muda comportamento ou interface dentro de um contexto, sem contrato, tabela ou fronteira novos. Plano curto no chat, TDD.
- **Feature ou remoção:** contrato, migração, tela nova, fronteira ou dado de outro contexto. Grilling, spec curta e plano em arquivo, TDD, gate inteiro, ledger e relatório em `.superpowers/sdd/`.

Remoção acontece em dois tempos: primeiro o código, com os dados intactos; a exclusão de dados é mudança separada, com alvo nomeado e backup conferido. Fora disso, migração de banco é aditiva.

## Fluxo provisório de desenvolvimento

Vale desde 2026-12-24, por decisão do usuário, enquanto o projeto não estiver em produção (mudança [2026-12-24-04](docs/changes/registro/2026-12-24-04.md)). Onde difere das seções abaixo, vale esta.

- **Sem GitHub Actions no desenvolvimento.** Os workflows que disparam em push e pull request estão desativados no repositório. Nenhum agente os reativa, dispara workflow ou aplica o label `full-ci` por conta própria.
- **Verificação local e focada.** Cada mudança roda, na máquina de desenvolvimento, os testes de cada arquivo tocado, os da pasta dele (em pasta grande, os do mesmo assunto) e os que o importam, além de `pnpm typecheck` e `pnpm lint`. Quem importa sai de `git grep -lE "(from|import\(?|mock\() ?[\"'][^\"']*/<nome>(\.tsx?|\.mjs)?[\"']" -- '*.test.*'`, com o nome do arquivo sem extensão; se nenhum teste importa, valem os de quem usa o arquivo. Quem toca `src/` roda também os guardas `src/**/*.guard.test.ts`; quem muda uma rota, o e2e que a chama. `scripts/ci-scope.mjs` escolhe jobs do CI, não testes. A suíte inteira não roda na máquina.
- **Merge.** Sai com a verificação local verde, lida e descrita no pull request (o que rodou e o que não rodou), a `main` atual na branch, o estado `entregue` e, quando a trilha pede, ledger e relatório. Não espera CI. `scripts/pr-needs-main.mjs` vale só para dizer se a branch precisa juntar a `main`.
- **Gate completo só com permissão do usuário.** O agente pede; com o sim, reativa o workflow de CI, dispara a execução completa, lê o resultado e desativa de novo. O que o gate quebrar se conserta em um pull request só.
- **Volta ao fluxo normal** quando houver produção: o gate completo por mudança torna a ser obrigatório e esta seção sai.

## Verificação

Ao alterar registros, rode `bash .harness/check-context.sh` antes da entrega.

Teste primeiro: o teste falha antes da implementação. Nenhuma conclusão sem rodar a verificação e ler a saída. Correção e ajuste rodam os checks rápidos e os testes do que foi tocado; o gate inteiro é obrigatório em feature, remoção, migração e antes de atualizar o ambiente funcional.

## Fase do projeto

Os contextos do `ROADMAP.md` estão `complete`, exceto os registrados como `planned`. A unidade de trabalho é a **mudança**, ligada ao contexto que toca e registrada em `docs/changes/registro/<id>.md`; não há contexto `active` nem ordem sequencial. Ao receber um pedido ou achado, registre-o como `aberta` e proponha a trilha; o usuário confirma e escolhe a ordem.

Estados: `aberta`, `em andamento` (plano aprovado, até o merge), `entregue` (merge na `main`; o estado é marcado na branch, antes do PR pronto) e `verificada` (o usuário testou no ambiente funcional). `descartada` encerra sem código.

## Stack oficial

Node 26.14+, pnpm 10.33.0, TypeScript, Node HTTP, SQLite nativo, React, Vite e Tailwind. Vitest e Oxlint verificam o código. O lockfile fixa as versões. A documentação em `apps/docs/` segue instruções próprias.

## Arquitetura

Preserve os módulos do [roadmap](ROADMAP.md) e os contratos em `shared/`. Aplique DDD a fronteiras, linguagem e responsabilidades de dados. Em Event-Driven Development, descreva produtores, consumidores e contratos. Avalie ordenação, duplicação, repetição segura e falhas quando aplicável.

## Execução e verificação

Em cada proposta, avalie viabilidade, alternativas, esforço, riscos, impactos em contratos, dados e eventos, e como verificar. Ajuste a profundidade ao escopo. Specification-Driven Development (SDD) exige critérios observáveis no plano curto ou, para feature e remoção, na spec e no plano em arquivo.

Use TDD, testes próximos ao código, drivers falsos e integração isolada. O gate local, antes de marcar o PR pronto, é `pnpm lint`, `pnpm typecheck` e os testes focados do que foi tocado. O gate completo é o PR pronto no GitHub Actions, com a suíte e o build; feature e remoção levam o label `full-ci`. O CI não roda Windows: quando o job `static` pede `verify Windows locally`, rode no Windows as checagens do [guia](docs/changes/pull-requests.md) antes de marcar pronto. `pnpm test` inteiro na máquina só a pedido. Consulte [CONTRIBUTING.md](CONTRIBUTING.md) e [docs/ci.md](docs/ci.md).

Use PT-BR nas conversas, novos documentos internos e commits. Preserve o inglês no código e no catálogo-base.

Comente apenas licenças, atribuições, fatos externos com versão quando houver, contratos públicos, issues upstream, invariantes de segurança e riscos conhecidos. Expresse regras internas em código, tipos, testes ou lint. Preserve lints de correção. Regras de `AGENTS.md` mais específicas valem em seus diretórios.

## Ambientes

Verifique servidor e conversas com a [fixture isolada](docs/verification/README.md), portas temporárias, dados sintéticos, fakes e URL explícita. Acesse o ambiente funcional somente a pedido, com autorização explícita para alterações.

## Segredos

Preserve credenciais como entradas de escrita no mecanismo existente. Exponha apenas o estado da configuração. Mantenha segredos fora de logs, commits, chats, capturas e argumentos de processos.

## Git

Uma mudança, uma branch `dev/<id-da-mudança>-<slug>` num worktree próprio, e um pull request; o fluxo está em [`docs/changes/pull-requests.md`](docs/changes/pull-requests.md). Commits previstos no plano seguem `tipo(contexto): resumo (id-da-mudança)`, com autoria de Isaque Gonsalves <isaquegonsalves00@gmail.com>, sem coautoria automática.

Com o plano aprovado, são liberados: push da branch, abrir o PR em rascunho, aplicar o label `full-ci` e marcá-lo pronto uma vez, com o gate local verde e a `main` atual na branch. Marcar pronto pede a execução completa do CI. O merge é do agente, que o faz sem novo pedido (`gh pr merge <n> --merge`) quando o PR cumpre todos os requisitos da mudança: CI verde em todos os workflows, `node scripts/pr-needs-main.mjs <branch>` com código de saída 0, estado `entregue`, ledger e relatório commitados e nenhuma revisão aberta (ADRs 0006 e 0019). O script diz se a branch precisa juntar a `main` e rodar de novo e se a `main` está verde; com a `main` vermelha ou sem leitura, só entra o PR que a corrige ou reverte. Nenhum workflow faz o merge. Se algum requisito falta, não faça o merge e diga o que falta.

Auto-fix é obrigatório: ligue-o ao abrir o PR, antes de marcá-lo pronto. Em CI vermelho, conflito ou revisão, corrija com teste e empurre até ficar verde; falha anterior à mudança só se classifica.

Re-execução única: com o CI vermelho só em testes que a mudança não toca (nem o arquivo de teste nem o módulo que ele cobre), o agente roda `gh run rerun <id> --failed` uma vez, sem pedido, e registra no PR. Se o mesmo teste falha de novo, pare e leve ao usuário; a entrada em `scripts/testing/ci-retry-list.json` é correção à parte, só de teste. Teste tocado pela mudança nunca é re-executado (ADR 0006, item 7). Exceção: quando a falha tem a assinatura de um defeito do executor do GitHub já diagnosticado em `docs/changes/decisions.md` (porta 443 tomada pelo proxy de saída do executor; `apt` recusado com 403 pelo repositório de pacotes), o agente pode re-executar uma segunda vez, sem pedido, e registra no PR a assinatura que viu.

Limpeza automática: `scripts/clean-branches.mjs` apaga, sem pedido, só as branches e os worktrees aprovados em todas as suas validações (ADR 0004). Rode-o ao publicar uma mudança `verificada` e nunca o contorne: o que ele mantém, fica, com o motivo informado.

Exigem pedido explícito: merge fora dos requisitos das ADRs 0006 e 0019, push na `main`, push forçado, qualquer outra exclusão de branch ou worktree, voltar a marcar pronto, re-executar workflow fora da re-execução única, disparar workflow, criar labels, mudar configurações do repositório e qualquer outra publicação. Hook opcional desativado.

## Frontend

Siga sempre [DESIGN.md](DESIGN.md). Proponha o impacto visual D0–D4 junto da trilha, pela [classificação](.harness/design/classification.md), que diz quando usar Impeccable. Confira Midnight e Daylight em tela larga e estreita com dados de teste. Valide catálogos com `pnpm i18n:check`. Consulte bibliotecas com `find-docs`.

Mantenha este arquivo com no máximo 2.000 palavras.
