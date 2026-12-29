# Plano — Curador de skills por uso (2026-12-27-92)

**Aprovado pelo Chefe em 2026-12-29,** por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md), com três emendas: origem do formato, chave numa arquivada e dependência da 87. Spec: [2026-12-27-curador-de-skills](../specs/2026-12-27-curador-de-skills.md). Grilling: [respondido](../../../../.superpowers/sdd/2026-12-27-92-curador-de-skills/grilling.md).

**Objetivo:** skills aprendidas e sem uso saem do prompt sozinhas, sem que nenhuma em uso saia e sem que nenhuma se perca.

**Arquitetura:** `server/skill-curator/` guarda a contagem, decide os estados e faz a passada diária. O livro de uso ganha a marca de turno. O uso é reconhecido no fim do turno, ao lado do contador da biblioteca. **Stack:** a do projeto, sem dependência nova.

## Restrições globais

- TDD: teste vermelho, implementação mínima, verde, commit. Motor falso; nenhum provedor real.
- `server/index.ts` não cresce: cada passo que o toca extrai pelo menos o que acrescenta. `server/skills.ts` tem 1.325 linhas e teto de 1.336 na catraca de tamanho: a lógica nova vai em arquivo próprio.
- Código e comentários em inglês; documentos em PT-BR; textos em todos os idiomas de `src/locales`.
- **Nada arquiva antes do P1 verde.** O P5 não começa sem ele, e motor sem prova fica fora da lista.
- Sem skill arquivada, prompt e catálogo ficam idênticos byte a byte.
- Valores: parada com 14 dias de trabalho, arquivada com 30; primeira passada uma hora após a partida.
- Antes do código, abrir o ledger de oito campos.
- **Só o P7 depende da [87](../../../changes/registro/2026-12-27-87.md):** ele espera o nó Skills na `main` como única tela de skills do bot. P1 a P6 e o P8 não esperam nada dela, e a execução começa já.
- Verificação pela regra de 29/12: na VM, testes focados, catracas e guardas da área, preflight e `check-context`; typecheck inteiro, build e e2e na ponta do Actions, que só o Chefe dispara.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| compactação do motor com o mesmo `trigger` do turno | não conta como dia | P1 |
| turno de sala cortado antes de o motor dar um id | uma linha de turno, ou nenhuma; nunca duas | P1 |
| skill corrigida no meio do turno muda de pasta (`<hash>` novo) | continua contando como a mesma | P2 |
| bot alterna motor provado e não provado | nada é arquivado | P5 |
| dois turnos do mesmo bot terminam juntos | os dois usos ficam gravados | P2 |
| skill apagada e criada de novo com o mesmo nome | começa do zero | P2 |
| lista de skills com a arquivada ainda `enabled` | nenhum consumidor a trata como em uso | P4 |

## Passos

Marcas de arquivo disputado: **IDX** `server/index.ts`; **RP** permissões de rota; **LOC** `src/locales/*`; **AG** catálogo de ferramentas e goldens.

| Passo | Em uma linha | Depende | Marcas | Tela |
| --- | --- | --- | --- | --- |
| P1 | Prova do livro de uso e da leitura, por motor | — | IDX | D0 |
| P2 | Contar o uso das aprendidas | P1 | IDX | D0 |
| P3 | Autoria da regra | — | IDX | D0 |
| P4 | Estado arquivada: índice, atalhos, listagem e restauração | P2 | IDX | D0 |
| P5 | Passada diária | P1 a P4 | IDX | D0 |
| P6 | Atividade | P5 | LOC | D1 |
| P7 | Rota e nó Skills do Studio | P4; nó Skills da 87 na `main` | RP LOC | D2 |
| P8 | Prova de ponta a ponta e documentos | P1 a P6 | — | D0 |

**Em paralelo:** P3 ao lado de P1 e P2; P7 ao lado de P5 e P6. O caminho mais longo é P1 → P2 → P4 → P5 → P6 → P8.

### P1 — Prova do livro de uso e da leitura, por motor (R1, R2)

- **Arquivos:** `server/usage-ledger.ts` (campo `turn?: true`), `server/index.ts` (`bookDirectTurnUsage`, `bookRoomTurnUsage`), novos `server/skill-curator/engines.ts` e `server/skill-curator/skill-reads.ts` com testes; novo `server/usage-turn-rows.e2e.test.ts`; formatos gravados junto dos testes de cada driver em `server/drivers/`.
- **Produz:** `turn: true` só nas linhas de turno; `skillsReadByTools(tools, skills: ReadonlyMap<string, readonly string[]>): string[]`, em que cada nome traz as pastas por que é alcançado; `PROVEN_ENGINES: ReadonlySet<string>`, por `driverKind`.
- **Teste vermelho:** conversa, sala, rotina, repasse e canal: turno que termina, falha, é parado, estoura o tempo e não informa tokens deixa uma linha `turn: true`, e só uma; resumo, título, memória, aquecimento, compactação e modelo auxiliar deixam a linha deles sem a marca; para cada motor da lista, o evento gravado de leitura por `.revisions/<hash>/`, por `skills/<nome>/`, pelo atalho e por terminal é reconhecido; entrada cortada antes do caminho não é, e tira o motor da lista; um motor só entra na lista com teste nomeado e formato de origem declarada, conferidos por guarda.
- **Critério do formato:** o arquivo gravado traz, no começo, a origem: captura real, com motor e versão, ou o fixture existente do driver, com o commit que o trouxe. Formato escrito à mão a partir da documentação **não** põe o motor na lista. A captura não leva conversa, caminho pessoal nem segredo.
- **Entrega do passo:** tabela no ledger, uma linha por `driverKind`: linha no livro, leitura reconhecida, origem do formato (versão do motor ou commit), veredito. Motor sem formato real disponível fica **fora**, com o motivo. Se nenhum motor passar, parar e avisar o Chefe.
- **Commit:** `feat(uso): linhas de turno marcadas e leitura de skill provada por motor (2026-12-27-92)`.

### P2 — Contar o uso das aprendidas (R3, R4)

- **Arquivos:** novo `server/skill-curator/state.ts` e teste; `server/host/skill-usage-host.ts`, `server/host/skills-library.ts` (`readOwnSkill`, `expandSkillCommand`), `server/skills.ts` (avisos ao instalar, remover e religar), `server/index.ts` (ligação).
- **Produz:** `interface SkillCuration { countedSince: number; lastUsedAt?: number; archived?: { at: number; workDays: number } }`; `readCuration(botId): Record<string, SkillCuration>`; `noteSkillUse(botId, names, at?)`; `forgetSkill(botId, name)`; `restartCount(botId, name)`.
- **Teste vermelho:** leitura no turno, `skill_read`, `/nome`, criação e correção marcam uso; índice, `skills_list` e tela não; conta com `features.skillsLibrary` desligada; caminho de skill de outro bot é ignorado; correção no mesmo turno conta para a mesma skill; remover e recriar começa do zero; religar recomeça; usos simultâneos ficam os dois; arquivo ilegível é guardado ao lado e recomeça; `usage.json` da biblioteca não muda.
- **Commit:** `feat(skills): uso das skills aprendidas contado por bot (2026-12-27-92)`.

### P3 — Autoria da regra (R6)

- **Arquivos:** `server/skill-patch.ts`, `server/skills.ts` (`SkillManifestEntry`, esquema e preparação da escrita), `server/skill-batch.ts`, `server/host/skill-review-host.ts` e testes.
- **Produz:** `rulesBy?: "person" | "bot"` no estado da skill; `holdsRulesByPerson(entry, skillMd): boolean`.
- **Teste vermelho:** `person_rules` em criação, reescrita e correção dá `person`, também dentro de lote; correção sem ele dá `bot`; `person` resiste a correção do bot, revisão automática e desfazer; marca antiga sem `rulesBy` conta como de pessoa e continua assim após uma correção; a recusa de skill duplicada e o texto do `SKILL.md` não mudam.
- **Commit:** `feat(skills): quem escreveu a regra fica marcado (2026-12-27-92)`.

### P4 — Estado arquivada e restauração (R8, R9, R11, R12)

- **Arquivos:** novo `server/skill-curator/archive.ts` e teste; `server/skills.ts` (`skillListing`, `syncSkillLinks`, `enabledSkillFiles`), `server/skills-index.ts`, `server/own-skill-read.ts`, `server/host/skills-library.ts` (`harnessListing`), `server/drivers/agents-skill-tools.ts`, `server/host/skill-review-host.ts`, `server/index.ts`; guarda nova em `server/skill-curator/`.
- **Produz:** `archiveSkill(botId, name, workDays, at)`; `restoreSkill(botId, name): "restored" | "not-archived"`; `skillInUse(skill): boolean`, ligada e não arquivada; `archivedNotice(count): string`.
- **Teste vermelho:** arquivar não muda nenhum arquivo da skill nem `enabled`; ela sai do índice e dos atalhos; `skills_list` a mostra arquivada, com data e, só para quem abre arquivos, o caminho; listar e buscar não restauram; `skill_read` e `/nome` restauram e já respondem o conteúdo; leitura do arquivo restaura no fim do turno; correção restaura; arquivada e desligada volta desligada e não é lida; criar com o mesmo nome é recusado e a recusa ensina o caminho; linha única com 1 e com 5, também sem nenhuma outra skill, e ausente sem `skills_list`; sem arquivada, prompt e goldens idênticos; a revisão automática vê o nome da arquivada e não cria outra igual; a guarda reprova uso novo de `enabled` que ignore `skillInUse`.
- **Commit:** `feat(skills): skill arquivada sai do prompt e volta quando pedida (2026-12-27-92)`.

### P5 — Passada diária (R2, R3, R4, R5, R7, R14)

- **Arquivos:** novos `server/skill-curator/{decide,host}.ts` e testes; `server/index.ts` (partida e parada).
- **Produz:** `decide(input): "keep" | "idle" | "archive"`, função pura; `workDaysAfter(rows, botId, since): { days: number; unproven: boolean }`; `citedSkills(texts: readonly string[]): ReadonlySet<string>`; `createSkillCurator(deps)`, com relógio injetado, `sweep()` e `stop()`.
- **Teste vermelho:** 13 dias de trabalho em 40 corridos nada muda; 14 parada; 30 arquivada; o dia do próprio uso não conta; virada do dia em UTC; linha sem `turn` não conta; turno em motor sem prova depois do último uso segura; cada origem da P1 fica intocada; regra de pessoa, rotina ativa, proposta aberta, desligada e bot ocupado seguram; `/nome` no meio do texto segura e `/nome-longo` não; instruções do bot e do canal seguram (U1); criação de skills desligada para tudo; livro ilegível não muda nada; falha num bot não impede os outros; passada repetida não muda nada; bot ocupado é visto na hora seguinte; 300 bots leem o livro uma vez.
- **Emenda do Chefe, 2026-12-29:** a passada fica atrás de `features.skillCurator`, desligada de fábrica (`server/config.ts`, `docs/feature-flags.md`). Teste dos dois lados e prova por retirada da conferência; o e2e do P8 liga a chave.
- **Commit:** `feat(skills): curador diário arquiva o que o bot não usa (2026-12-27-92)`.

### P6 — Atividade (R13) — D1

- **Arquivos:** `server/host/bot-authored.ts`, `server/admin-activity.ts`, `server/skill-curator/host.ts`, `src/lib/activity.ts` se preciso, `src/locales/*` e testes.
- **Produz:** ferramenta `skill_curator` e ações `skill.archive` e `skill.restore`.
- **Teste vermelho:** arquivar e restaurar pelo bot dão linha com o bot como autor e o nome da skill; várias numa passada formam uma linha com contagem; bot pessoal não gera nenhuma; restauração por pessoa sai em nome dela; falha ao gravar não desfaz a mudança; nenhum texto da skill nem conversa aparece; todos os idiomas têm os textos.
- **Commit:** `feat(atividade): arquivamento de skill aparece com o bot como autor (2026-12-27-92)`.

### P7 — Rota e nó Skills do Studio (R10, R13) — D2

- **Arquivos:** `server/routes/bot-skills.ts`, `server/identity/route-permissions.ts`, `src/testing/bot-config-matrix.ts`, `src/components/studio/nodes/SkillsNode.tsx`, `src/components/bot-settings/use-managed-skills.ts`, `src/locales/*` e testes.
- **Produz:** `POST /api/bots/:id/skills/:nome/restore`; `curation` em `GET /api/bots/:id/skills`.
- **Teste vermelho:** dono, quem gerencia, responsável pelo setor e dono do bot pessoal restauram; editor e estranho são recusados; não arquivada responde sem mudar nada; parada e arquivada mostram data e motivo; arquivadas no fim; “Restaurar” só na arquivada e só para quem pode; desligada continua desligada; ligar e desligar uma arquivada muda só `enabled`, não restaura e não zera o prazo; a linha distingue arquivada e ligada de arquivada e desligada, em palavra; erro aparece e a linha fica como estava; teclado e nome acessível.
- **Conferência:** roteiro de captura a 1440 e 390 px, Midnight e Daylight, com lista vazia, só arquivadas (ligada e desligada) e nome longo.
- **Último ato do passo (emendas de 2026-12-29):** `features.skillCurator` passa a nascer ligada, só depois de a rota e a tela estarem provadas, de a prévia sem efeito (`preview()`) ir ao usuário e de o Chefe dizer que sim.
- **Commit:** `feat(studio): skills paradas e arquivadas, com restaurar (2026-12-27-92)`.

### P8 — Prova de ponta a ponta e documentos

- **Arquivos:** novo `server/skill-curator.e2e.test.ts`; charter de Servidor e conversas e o de Provedores e ferramentas; registro, ledger e relatório.
- **Prova:** com motor falso e relógio controlado, um bot aprende duas skills e usa uma por 30 dias de trabalho; a outra é arquivada e some do prompt; o bot a lista, lê e a tem de volta; o servidor reinicia no meio e nada se perde; um segundo bot parado não perde nenhuma.
- **Fechamento:** se o P7 ainda esperar a 87, os documentos dizem que falta a tela, e a mudança só passa a “entregue” com ele na `main`.
- **Commit:** `test(skills): curador provado de ponta a ponta (2026-12-27-92)`.

## Efeitos e segurança

- **Dados:** arquivo novo `skill-curator.json` por bot, um campo em `skills.json` e um no livro de uso. Só acréscimo, sem migração.
- **Dependências, serviços, provedores reais e plugins:** nenhum.
- **Git:** commits locais por passo; push e PR conforme o `AGENTS.md`.
- **Desfazer:** reverter o código devolve todas as skills ao índice, porque nenhuma foi apagada nem desligada. O arquivo do curador fica sem leitor.

## Verificação e entrega

Testes focados de cada passo e, na entrega, as catracas da área (tamanho de arquivo, permissões de rota, idiomas, matriz de configuração), o preflight e `check-context`. Ponta no Actions pelo Chefe. No ambiente funcional, com motor real: uma skill aprendida lida numa conversa aparece como usada. Só o usuário marca a mudança como verificada.

## Cobertura

| Requisito | Aceitação | Passo |
| --- | --- | --- |
| R1, R2b | A1, A2b | P1 |
| R2 | A2 | P1, P5 |
| R3, R4 | A3, A4 | P2, P5 |
| R5, R7 | A5, A7 | P5 |
| R6 | A6 | P3, P5 |
| R8, R9, R11, R12 | A8, A9, A11, A12 | P4 |
| R10, R11b | A10, A11b | P7 |
| R13 | A13 | P6, P7 |
| R14 | A14 | P2, P5 |
