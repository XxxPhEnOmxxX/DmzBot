# Ledger — curador de skills por uso (2026-12-27-92)

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-curador-de-skills.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-27-curador-de-skills.md) · [Grilling](grilling.md) · [Registro](../../../docs/changes/registro/2026-12-27-92.md)

Mudança: 2026-12-27-92
Responsável: exec-92; server/skill-curator/, server/host/turn-usage-booking.ts, server/drivers/skill-read-formats/ e o que o plano lista por passo
Base: 2026-12-29, branch dev/2026-12-29-exec-92-inicio, a partir de d594e3b3b3
Autorização: spec e plano aprovados pelo Chefe em 2026-12-29, por delegação do usuário; goal de 2026-12-29; captura com motor real contra API falsa autorizada pelo Chefe no mesmo dia, com condições
Progresso: P1 a P6, P8, a chave e a tela do P7 na main (#1134, #1150); em 2026-12-30, capturas na página real e relatório feitos; a chave continua desligada
Evidência: ver P1 a P8 abaixo; suíte, typecheck inteiro e e2e inteiro não rodaram aqui, ficam para a ponta
Bloqueios: ligar a chave espera a prova do usuário com o Claude real
Próxima ação: prova real e ligar a chave, com o usuário

GitHub: ponta de `bcd0c23773` (run 52455209773) vermelha por um erro de tipo em `turn-reads.ts`; suíte e e2e verdes. Corrigido; ponta nova pedida para P1 a P6 e P8. Sem pull request ainda.

## P1 — livro de uso e leitura, por motor (2026-12-29)

**Entregue.** Linhas de turno com `turn: true`, gravadas só por `server/host/turn-usage-booking.ts` (as duas funções saíram de `server/index.ts`). Reconhecedor de leitura em `server/skill-curator/skill-reads.ts`. Lista de motores provados em `server/skill-curator/engines.ts`, com guarda: sem arquivo de formato com origem declarada, ou se o driver deixar de mostrar a leitura gravada, o teste reprova.

### Motores

| `driverKind` | Linha no livro | Leitura reconhecida | Origem do formato | Veredito |
| --- | --- | --- | --- | --- |
| `claudeAgent` | uma por turno | pasta por revisão, por nome e pelo atalho, outro arquivo da pasta, terminal, ferramenta `Skill`, subagente | captura real, claude 2.1.358, 2026-12-29 | **provado** |
| `codex` | uma por turno | os mesmos caminhos pelo terminal, terminal aberto dentro da pasta, agente filho, `$nome` na mensagem | captura real, codex-cli 0.177.4, 2026-12-29 | **provado** |
| `customAcp` | uma por turno, inclusive queda e falha (motor falso) | não provada | nenhuma: o formato depende do programa que a pessoa liga | fora |
| `antigravityAgent`, `clineAgent`, `commandCodeAgent`, `copilotAgent`, `deepseekAgent`, `devinAgent`, `droidAgent`, `geminiAgent`, `grokAgent`, `hermesAgent`, `kimiAgent`, `kiroAgent`, `minimaxCodeAgent`, `mistralVibeAgent`, `ompAgent`, `opencodeGo`, `qoderAgent`, `qwenAgent`, `grokBuild`, `museCode`, `piAgent` | mesmo caminho do servidor | não provada | nenhuma captura de leitura; os motores não estão nesta máquina | fora |
| `cerebras`, `greenference`, `grok`, `groq`, `meta`, `minimax`, `mistral`, `modelgo`, `openai-compat` | mesmo caminho do servidor | não provada | os fixtures destes drivers não têm leitura de skill | fora |

**Como as capturas foram feitas.** O binário instalado, num espaço de rede só com loopback e sem rota, com HOME descartável, ambiente limpo e as pastas de credencial desta máquina cobertas. A API era falsa; o registro dela mostra toda chamada do motor, e nenhuma podia sair. O roteiro escolheu que arquivo abrir; o evento é do motor. Os arquivos não têm conversa, caminho pessoal nem segredo.

### O que a captura mostrou

- **Codex, `$nome` na mensagem:** o motor põe o corpo da skill no prompt sozinho e não informa ferramenta. O reconhecedor lê o texto; o P2 tem de passá-lo.
- **Codex, agente filho:** a leitura chega em outro thread, e o driver a descartava. Agora ele a anota à parte, sem mostrar nada na conversa. O P2 recolhe com `takeChildToolCalls`.
- **Claude, subagente:** a leitura fica nas `entries` da mensagem `subagent`, até 500; o P2 tem de incluí-las.

### Diferenças do plano

- `server/drivers/codex.ts` mudou (duas linhas), pelo agente filho. O plano não o listava.
- Os formatos ficam em `server/drivers/skill-read-formats/`, um por motor, e quem os prova é `server/skill-curator/engines.test.ts`.
- O livro é provado em partes: turnos que terminam em `usage-turn-rows.e2e`, cortados em `cut-turn-usage.e2e`, repassados em `usage-traces.e2e`, de canal em `event-channel-cycle.e2e`; os gastos laterais em `helper-model.e2e` (memória, revisão, resumo), `context-compaction.e2e`, `cache-keepwarm-stopped.e2e`. O título não tem e2e próprio: vale a guarda de que só um arquivo grava a marca.
- **Pedido do Chefe, atendido no P2:** `codex-child-notes.test.ts` fixa que os eventos do turno do Codex são idênticos com a anotação, sem ela e com ela falhando; sem a proteção, o turno não termina.
- O ledger foi aberto junto com o P1, e não antes do código.

### Limites conhecidos

- Leitura por curinga (`cat skills/*/SKILL.md`) ou por `cd` até a pasta-mãe não nomeia a skill e não conta. A spec pede o caminho no comando.
- Um comando com mais de 6.000 caracteres antes do caminho é cortado e não conta.
- **A prova do Codex é por captura contra API falsa.** A prova com conta real é do usuário.
- Os testes usam o formato gravado: motor que mude de formato numa atualização só aparece com nova captura.

### Verificação

- **Vermelho lido antes:** reconhecedor e lista (módulos ausentes); agente filho do Codex (`expected [] to deeply equal ["invoice-check"]`). A marca de turno foi escrita junto com o código; a prova dela é a retirada.
- **Retirada:** sem `turn: true`, três testes caem; com `piAgent` na lista sem captura, a guarda cai.
- **Verde na VM:** `skill-reads`, `engines`, `turn-usage-booking`, `codex-turns`, `usage-turn-rows.e2e`, `usage-traces.e2e`, `cut-turn-usage.e2e`, `cache-keepwarm-stopped.e2e`, `group-thread-usage.e2e`; e só o caso tocado de `helper-model.e2e`, `context-compaction.e2e` e `event-channel-cycle.e2e`.

## P3 — autoria da regra (2026-12-29)

**Entregue.** `rulesBy` no estado da skill (`skills.json`) e na proposta em espera; `holdsRulesByPerson` em `server/skill-patch.ts`. A regra “pessoa nunca volta a ser bot” fica num ponto só, onde a atualização é aplicada, e vale para correção, revisão automática e desfazer.

- **Conservador de propósito:** desfazer a exclusão de uma skill a recria sem `rulesBy`; se o texto traz a marca antiga, ela conta como de pessoa.
- **Fora das listas:** o campo não sai em `listSkills`, no prompt nem no fio.
- **Verificação:** vermelho lido em oito dos nove casos novos (o nono, texto sem mudança, já valia). Sem a regra que mantém a pessoa, e sem a leitura da marca antiga, os testes caem. Verdes: `skill-rules-by`, `skill-patch`, `skill-batch`, `skill-batch-host`, `skill-switch-host`, `skills`, `skills-library-migration`, `skills-for-all-bots`, `skill-share`, `skill-review`, `learned-skill-prompts`.

## P2 — uso das aprendidas (2026-12-29)

**Entregue.** `server/skill-curator/state.ts` guarda, por bot, início da contagem e último uso, em `skill-state/<bot>/skill-curator.json` (0600). `server/skill-curator/turn-reads.ts` junta o que o turno abriu.

- **Conta:** leitura no turno (ferramenta, terminal, atalho, subagente, agente filho), `$nome` na mensagem, `skill_read` que respondeu, `/nome`, criar, corrigir e desfazer.
- **Não conta:** índice, `skills_list`, tela, `skill_read` sem resposta, skill desligada, importada, da biblioteca ou copiada para todos os bots.
- **Escolha:** `$nome` e caminho no texto da pessoa contam em qualquer motor, e não só no Codex. Na dúvida conta, porque o erro só adia o arquivamento.
- **Falha ao gravar a contagem** vai para o log e nunca derruba a gravação da skill nem o turno. Arquivo que não abre não é sobrescrito; o que abre e não faz sentido é guardado ao lado.
- **Verificação:** os testes foram escritos antes do código, mas a primeira execução já foi com ele; a prova é a retirada. Sem cada gancho (criar e corrigir, remover, religar, subagente e agente filho, `$nome`, `skill_read`, `/nome`, arquivada que não recomeça), o teste correspondente cai. Verdes: `server/skill-curator`, `skills`, `skills-library`, `native-skills`, `skill-usage-host`, `skills-for-all-bots`.

## P4 — arquivada e restauração (2026-12-29)

**Entregue.** `server/skill-curator/archive.ts` arquiva e restaura. Nada ainda chama `archiveSkill`: isso é do P5. Arquivar só escreve em `skill-curator.json`; arquivos da skill e `enabled` ficam iguais.

- **Sai de uso:** índice do prompt, atalhos da pasta do bot e da tarefa, arquivos que o turno recebe, resumo do bot.
- **Volta:** `skill_read`, `/nome`, `$nome`, abrir o arquivo (no fim do turno), corrigir. A pessoa, por `restoreSkill` (rota no P7).
- **Linha do prompt:** uma só, no fim do índice, na conversa direta que tem `skills_list`. Sala nunca a recebe. Sem arquivada, o texto é idêntico.
- **`skills_list`:** marca a arquivada e a data; o caminho só para o bot que abre arquivos e se ela está ligada. A busca também a acha.
- **Guarda:** `in-use.guard.test.ts` conta, por arquivo, cada leitura direta de `enabled`, com o motivo.

### Escolhas a conferir

- A linha conta toda arquivada que o turno pode ver, inclusive a desligada, para bater com `skills_list`.
- Levar a skill para todos os bots da pessoa a tira do arquivo, porque deixa de ser só daquele bot.
- Pedir para ligar uma que já está ligada, mas arquivada, responde que ela está arquivada e como trazê-la.
- Skill arquivada que migra para a biblioteca do time chega lá em uso: o curador não arquiva nada da biblioteca.

### Verificação

Vermelho lido antes do código (módulo ausente e guarda vazia). Por retirada: sem o filtro dos atalhos, o do índice, a restauração ao pedir ou a da leitura, os testes caem.

## P5 — passada diária (2026-12-29)

**Entregue.** `decide.ts` (regra pura) e `host.ts` (passada, relógio, proteções), ligados em `server/index.ts`. Com `features.skillCurator` ligada (ver a emenda no fim), o servidor arquiva: primeira passada uma hora depois da partida, depois uma por dia UTC, e a cada hora para quem estava ocupado ou falhou.

- **Protegem:** regra de pessoa, proposta em espera, citação, skill desligada, bot ocupado, motor sem prova depois do último uso, criação de skills desligada, livro ilegível.
- **Citação:** `/nome` ou `$nome` nas instruções e na descrição do bot, em rotina ativa dele (também em grupo ou com vários bots) e em canal de entrada que não esteja pausado (U1).

### Diferenças do plano

- **Webhook e gatilho de aplicativo ativos também protegem.** É o mesmo caso da rotina: trabalho sem ninguém olhando.
- **Um canal protege a skill de mesmo nome em qualquer bot**, porque o bot que atende muda por evento. O erro possível é só manter uma skill a mais.
- **`idleDays` no estado do curador.** O plano não dizia de onde a tela tira “parada há N dias”; a passada grava o número, e o P7 só o lê.
- **Skill vinda do servidor MCP de uma pessoa** fica de fora pela marca `owner`, porque a origem dela também começa com `learn:`.

### Limite conhecido

O livro é lido uma vez, no começo da passada. Um turno em motor sem prova que comece e termine entre essa leitura e a vez do bot não é visto naquele dia. O dano é uma skill arquivada que volta quando pedida.

### Verificação

Vermelho lido antes do código (módulos ausentes). Retiradas uma a uma, caem os testes de: citada, proposta, pessoa, dono, ocupado, motor sem prova e livro ilegível.

## P6 — Atividade (2026-12-29)

**Entregue.** Arquivar e trazer de volta entram na Atividade com o bot como autor e a ferramenta “Arrumação de habilidades”. Várias skills de um bot na mesma passada são uma linha com a contagem.

- **Um só ponto de aviso:** `onSkillCurated`, em `state.ts`, dado depois de o estado ser gravado. Cobre o pedido pelo nome, a leitura da pasta e a correção, sem depender de quem chamou.
- **Fora:** bot pessoal, pelo caminho da 82. Falha ao gravar a linha não desfaz a mudança; mudança que não foi gravada não gera linha.

### Diferenças do plano

- **`server/admin-activity.ts` e `src/lib/activity.ts` não mudaram:** a ação e a ferramenta já são lidas por chave; bastaram os textos.
- **A linha não diz em nome de quem a skill voltou.** A leitura só é conhecida no fim do turno, e a passada não tem conversa.
- **Correção confirmada por pessoa numa skill arquivada** também gera a linha de volta em nome do bot, porque a volta é efeito da regra. A restauração pedida por pessoa é do P7 e entra em nome dela.

### Verificação

Vermelho lido antes do código: caíram os três testes de linha nova. Os testes de bot pessoal e de falha ao gravar já passavam sem o código (não havia linha nenhuma) e valem como guarda. Textos: `--check` válido nos dois idiomas; `source-hashes.json` fica igual ao da `main`, porque marca nova só entra no lançamento.

## P8 — ponta a ponta e documentos (2026-12-29)

**Entregue.** `server/skill-curator.e2e.test.ts`: servidor real, motor falso, relógio do servidor movido por `server/testing/day-clock-hooks.mjs`. Um bot aprende duas skills e lê uma por 30 dias. No 29º dia nada muda; no 30º a outra é arquivada e sai do prompt. Dois reinícios não perdem nada. O bot a vê em `skills_list`, lê o arquivo e a tem de volta; a Atividade traz uma linha de cada. O segundo bot, parado, não perde nenhuma.

- **O gancho de relógio** vale só para processos de teste que o carregam por `--import`; o servidor não mudou. O relógio parte de 40 dias atrás e termina hoje, para as sessões do teste não vencerem.
- **Erro de tipo do P2** achado pela ponta (`turn-reads.ts`, nome opcional da ferramenta de um subagente): corrigido com filtro, em commit próprio.
- **Contextos:** Provedores e ferramentas ganha o curador; Servidor e conversas, a marca `turn` do livro de uso.

## Emenda — a chave da passada (2026-12-29)

Decisão do Chefe, revisável, com as quatro diferenças do plano aceitas. `features.skillCurator` nasce desligada; ligá-la por padrão é o último ato do P7. Não há na `main` rota de restaurar pela pessoa: ela é do P7.

- **Desligada:** a passada não lê o livro nem grava. O uso do P2 segue contado, senão o prazo recomeçaria ao ligar.
- **Consequência ao ligar:** skill já parada há 30 dias de trabalho é arquivada na primeira passada.
- **Fora da resposta de `GET /api/config`** e sem controle nas Configurações: liga-se por `config.json` ou `PATCH`, até o P7.

**Verificação.** Vermelho lido antes: sem a conferência em `server/index.ts`, o e2e acha 14 dias anotados com a chave desligada. O mesmo e2e a liga no 14º dia e segue até arquivar no 30º.

## Correção — leitura a mais por bot no Studio (2026-12-29)

A ponta de `52e853dc02` (run 52463710737) caiu só em `server/studio/view.work.test.ts`: 12 e 25 chamadas ao disco por bot fechado, para tetos de 8 e 14. O teto não mudou. Eram dois defeitos do P4 em `server/skills.ts`:

- a listagem relia o estado do curador uma vez por skill não arquivada, em qualquer tela, porque o valor padrão do parâmetro valia também para `undefined`;
- a listagem só de nomes, a do bot fechado, também o lia, sem usar.

Agora a listagem inteira faz uma leitura, e a de nomes, nenhuma. `server/skill-curator/listing-work.test.ts` fixa os dois; sem o conserto ele conta 4 leituras.

## P7 — rota, nó e prévia (2026-12-29)

**Nível D2,** o da spec aprovada: nota de linha e menu que já existem. Restaurar fica só no nó; a tela antiga não ganha nada (Chefe).

- **Rota** `POST /api/bots/:id/skills/:nome/restore`, com a permissão do `PATCH`; `curation` no `GET`. A volta feita por pessoa entra na Atividade em nome dela (`skill.restore`), sem linha do bot. Matriz de configuração com `skills.restore`.
- **Nó Skills:** nota de parada e de arquivada (ligada ou desligada, em palavras), arquivadas no fim, “Restaurar” no menu de quem pode mexer na chave, erro na própria linha.
- **Prévia sem efeito:** `preview()` do curador diz o que a primeira passada arquivaria, sem gravar nada e com a chave desligada. `preview.test.ts` usa dados envelhecidos. Não há comando para rodá-la sobre uma cópia de dados de verdade.
- **Barreiras por retirada:** com a linha da rota afrouxada para qualquer sessão, a matriz cai (editor e quem conversa entram); sem a conferência no nó, cai o teste de quem não pode.

**Falta:** capturas a 1440 e 390 px, Midnight e Daylight, na página que abrir o nó (T13 da 87); ligar a chave por padrão, que não acontece sem o sim do Chefe depois da prévia levada ao usuário. Ao ligar, toda skill com 30 dias de trabalho sem uso é arquivada na primeira passada.

### Prova com o Claude real — aguarda a prova do usuário

No ambiente funcional, com um bot no motor Claude:

1. Pedir que ele aprenda um procedimento pequeno e confirmar que a skill apareceu na lista.
2. Em outra conversa, pedir uma tarefa que a skill cobre, sem citar o nome.
3. Conferir em `skill-state/<bot>/skill-curator.json`, na pasta de dados, que a skill tem `lastUsedAt` com a hora do passo 2.
4. Sem `lastUsedAt` novo, a leitura não foi vista: não ligar a chave e guardar o registro da conversa.

A do Codex segue o mesmo roteiro e também é do usuário.

## P7 — capturas na página real (2026-12-30)

`node --experimental-strip-types scripts/verify-skill-curator.ts <pasta>`: app real, servidor real, motor falso, Chrome sem janela. O estado de parada e arquivada é semeado na pasta de dados pelas funções do próprio servidor, com a chave desligada. As capturas ficam fora do repositório.

- **Estados, a 1440 e 390 px, Midnight e Daylight, em pt-br:** sem nenhuma habilidade; parada; arquivada ligada e desligada, no fim da lista; bot só com arquivadas; nome longo.
- **Bot pessoal:** quem não tem permissão nenhuma abre o nó do próprio DmzBot, vê as notas e restaura (A10).
- **Chave numa arquivada (A11b):** desligar e religar muda só `enabled`; segue arquivada.
- **Restaurar só com o teclado:** Tab até o menu da linha, Enter, Restaurar, Enter; a 1440 e a 390; a desligada volta desligada (A11); o foco fica no botão do menu da linha.
- **Não coberto:** as linhas na Atividade não foram abertas na tela (A13 segue provado por teste); leitor de tela; alvos de toque em ponteiro grosso; inglês.

**Defeitos de tela achados, sem conserto** (avisados ao Chefe): restaurar uma arquivada desligada diz “{nome} voltou a valer”, e ela segue desligada; religar uma arquivada pede confirmação dizendo que o bot “passa a usar” a habilidade, e ela segue arquivada. Observado também: nome longo é cortado com reticências, e dois que só diferem no fim ficam iguais na lista.

## Correções das respostas de 2026-12-31 (grupo B)

**Citação:** “Todas recomendações”, itens 1 a 3 do [registro](../../../docs/changes/registro/2026-12-27-92.md).

- **Bot que não lista as arquivadas** (`listsSkills`: conexão `skill-authoring`, não desligada, `skills_list` na seleção; seleção ilegível conta como não): nada parado nem arquivado, e a contagem recomeça a cada passada. A prévia também não o nomeia.
- **Citações novas:** regras de todos os bots, texto de grupo que o bot recebe em todo turno (`teamContextPrompt`) e gatilho do Telegram ou WhatsApp ligado, não pausado, do próprio bot. Canal desligado não desliga a proteção: o erro possível é manter uma skill a mais. Só os nomes citados são usados; o texto não vai a log, Atividade nem tela.
- **Vermelho lido antes:** três testes em `host.test.ts`.
- **Limites:** com a chave do curador desligada não há passada, então um bot que ficou sem a conexão e a recuperou antes de ligá-la mantém a contagem antiga. Se o texto do grupo não puder ser lido num turno da passada, ele vem vazio (com aviso no log) e não protege naquele dia.

## Textos de tela (2026-12-31)

Decisão do Chefe por delegação de 31/12. **Citação:** “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”.

- Os textos do curador ficam como estão; o produto já diz “habilidade”.
- Restaurar uma arquivada desligada diz “{nome} saiu do arquivo e segue desligada.”
- A prévia de religar uma arquivada ganha “Ela segue arquivada: restaure para o bot usar.” (`server/studio/choice-operations.ts`, também no desfazer). Ligar não restaura (P14).
- Nome longo cortado não muda (é da linha de item, anterior). Para rever depois, fora desta mudança: a prévia diz ‘a skill “x”’ e a lista diz “habilidade”.
- **Vermelho lido antes:** um teste em `SkillsNode.dom.test.ts` e um em `choice-operations.test.ts`.

Isto corrige os dois defeitos da seção “capturas na página real”.

## Mural da sala, setor ilegível e a palavra da prévia (2026-12-31, exec-92c)

Decisão do Chefe por delegação. **Citação:** “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”. Vem da releitura da revisora sobre 945ce28caa (pergunta 1 e anotação 2).

- **Mural:** `skillCitations` soma o `bulletin` das salas em que o bot é membro. Sala alheia não entra.
- **Leitura que falha:** `teamContextPrompt(bot, true)` lança, para o setor e para o texto geral do bot sem setor; o curador não muda nada daquele bot e tenta de novo na hora seguinte. O prompt do turno segue como antes (texto fica fora, com aviso). Isto substitui o limite anotado em “Correções das respostas”.
- **Palavra:** em pt-br, `server.studio.impact.skill`, `server.studio.skills.blocked` e `.unblocked`, `server.studio.refused.unread` e `server.studio.history.skillsChanged` dizem “habilidade”. O inglês não muda.
- **Junção:** a ponta da 89 (6b6826a65f) entrou antes, sem conflito.
- `server/index.ts`: uma linha, em commit isolado.

## Fecho (2026-12-31, exec-92c)

A revisora releu 25216e27b0 (“pode juntar”) e o Chefe juntou em `mudanca/2026-12-27-92` (ca8df3d8c5). Estado `entregue`, por ordem do Chefe e pela resposta 6 (“Todas recomendações”): código pronto, `features.skillCurator` desligada. Não `verificada`. Falta, do usuário: a “Prova com o Claude real” acima, a do Codex e ligar a chave ([relatório](report.md#com-o-usuário)).
