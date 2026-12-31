# Spec — Curador de skills por uso (2026-12-27-92)

**Aprovada pelo Chefe em 2026-12-29,** por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md), com D1 a D7 e três emendas (origem do formato gravado, chave numa arquivada e dependência da 87). U1 a U3 foram respondidas pelo usuário em 2026-12-29 ([Do usuário](#do-usuário)). Grilling: [duas rodadas, respondidas em 2026-12-29](../../../../.superpowers/sdd/2026-12-27-92-curador-de-skills/grilling.md) (P1 a P5 e P8 a P15). Registro: [2026-12-27-92](../../../changes/registro/2026-12-27-92.md). Plano: [2026-12-27-curador-de-skills](../plans/2026-12-27-curador-de-skills.md).

Fatos do código lidos na `main` em 52b30ca6fc, sem execução.

## Objetivo e experiência

O bot aprende skills sozinho e nunca larga nenhuma. Cada uma ocupa espaço no prompt de todo turno, até 100 skills e 32.000 bytes, e o que passa disso some do índice sem critério de uso.

Depois desta mudança:

- a skill que o bot aprendeu e não usa há 14 dias de trabalho aparece como **parada** na lista, e continua funcionando;
- com 30 dias de trabalho sem uso ela é **arquivada**: sai do índice, mas fica guardada inteira;
- o bot sabe quantas estão arquivadas e as lista quando precisa; ler ou pedir uma a traz de volta, sem cartão;
- a pessoa vê na lista de skills o que foi arquivado, quando e por quê, e restaura com um clique.

**Critérios de sucesso.** Nenhuma skill em uso é arquivada. Nenhuma skill é apagada. Um bot sem skill arquivada recebe exatamente o prompt de hoje.

## Escopo

**Entra:** prova do livro de uso e do reconhecimento de leitura, por motor; contagem de uso das skills aprendidas; marca de autoria da regra; estados parada e arquivada; restauração pelo bot e pela tela; linha única no prompt; registro na Atividade; lista de skills do Studio.

**Fica fora:** apagar skills; ajuste de prazo por bot (P2); skills importadas, de pacote, da biblioteca, “de todos os bots”, do motor, do projeto e do servidor MCP de uma pessoa (P1); juntar ou reescrever skills parecidas; qualquer chamada de modelo; mudar o contador da biblioteca (`usage.json`); as telas que a [87](../../../changes/registro/2026-12-27-87.md) retira.

## Design

### 1. O que precisa estar provado antes (P9)

O usuário pôs uma condição: nada arquiva antes de provado que todo turno, de todo motor, deixa linha no livro de uso. A leitura do código mostra que há **duas** provas a fazer, e que a segunda é a que protege a skill:

| Falha | Efeito | Lado |
| --- | --- | --- |
| um turno não deixa linha no livro | o dia não conta, e a skill é arquivada mais tarde | seguro |
| um gasto que não é turno conta como turno | o dia conta a mais, e a skill é arquivada cedo demais | perigoso |
| o motor lê a skill e o servidor não percebe | a skill em uso parece esquecida | **perigoso** |

Por isso a prova cobre, para cada motor: (a) todo turno que termina, falha ou é cortado deixa uma linha, e só uma; (b) gasto lateral (resumo, título, memória, aquecimento de cache, compactação, modelo auxiliar) não passa por turno; (c) ler uma skill aprendida por qualquer caminho que o motor use é reconhecido.

**Motor provado.** O servidor guarda no código a lista dos motores que passaram nas três. Um turno em motor fora da lista **suspende o curador para aquele bot**: nenhuma skill dele é parada ou arquivada enquanto houver turno assim depois do último uso dela. Motor novo nasce fora da lista.

**Origem do formato.** O evento de leitura gravado só vale como prova se o arquivo dele disser de onde veio: captura real, com o motor e a versão, ou o fixture que o driver já tem, com o commit que o trouxe. Formato escrito à mão a partir da documentação não põe o motor na lista.

**Marca de turno.** As linhas do livro ganham `turn: true`, gravado só pelos dois lugares que registram turno (`bookDirectTurnUsage` e `bookRoomTurnUsage`, `server/index.ts`). Hoje um turno e uma compactação podem ter o mesmo `trigger`. Linha antiga, sem a marca, não conta como dia.

### 2. Dia de trabalho e prazos (P2, P3, P9, P15)

- **Dia de trabalho:** dia UTC com ao menos uma linha `turn: true` do bot, de qualquer origem: conversa, sala, rotina, trabalho repassado, canal.
- **Contagem:** dias de trabalho **depois** do dia da referência. A referência é o que for mais recente: o início da contagem daquela skill ou o último uso.
- **Parada:** 14 dias. **Arquivada:** 30 dias, contados da mesma referência, e não 30 depois de parada.
- **Início:** a contagem de cada skill começa quando o curador a vê pela primeira vez. Nada anterior pesa.
- Bot parado não envelhece nenhuma skill.

### 3. O que é uso

Conta, uma vez por turno e por skill:

- abrir a pasta da skill, por qualquer caminho: `skills/.revisions/<hash>/`, `skills/<nome>/` ou o atalho na pasta da tarefa. Vale para qualquer arquivo dela, inclusive por comando de terminal que traga o caminho;
- a ferramenta de skill do motor, chamada com o nome;
- `skill_read` com resposta;
- `/nome` aceito num turno;
- criar, corrigir ou reescrever a skill, pelo bot ou pela revisão automática.

**Não conta:** estar no índice, aparecer em `skills_list` ou em busca, ser vista por uma pessoa na tela.

### 4. Quem fica sob o curador (P1, P8, P10)

Entra a skill que `isLearnedSkill` reconhece (`server/skills-index.ts`) e que está ligada, íntegra e sem nenhuma proteção abaixo.

| Proteção | Regra |
| --- | --- |
| Regra escrita por uma pessoa | Marca nova `rulesBy` no estado da skill: `person` quando a escrita traz `person_rules`, `bot` quando é correção do próprio bot. `person` nunca volta a ser `bot`. Skill com a marca antiga no texto e sem `rulesBy` conta como de pessoa |
| Citada | `/nome` em qualquer ponto do texto de uma rotina **ativa** que rode com o bot; nas instruções do bot; num canal de entrada não pausado; num gatilho do Telegram ou WhatsApp ligado que o acorde; nas regras de todos os bots ou nas instruções do setor dele (emenda de 2026-12-31); no mural de uma sala de que participa, nunca de sala alheia (emenda de 2026-12-31) |
| Desligada por alguém | O prazo não corre. Ao religar, a contagem recomeça |
| Mudança esperando decisão | Skill com proposta aberta não muda de estado |
| Bot ocupado | Com turno em curso, o bot fica para a próxima passada |

A marca antiga no `SKILL.md` (`source: person-rule`) continua como está, porque ela também evita skill duplicada.

**Limite conhecido.** A distinção depende de o bot declarar `person_rules` ao gravar o que a pessoa disse. Uma correção da pessoa gravada sem isso fica sob o curador, como o usuário decidiu na P8. O dano é limitado: arquivar não apaga, e o bot a encontra na lista.

### 4b. A chave da passada (emenda do Chefe, 2026-12-29, revisável)

A passada diária só roda com `features.skillCurator` ligada, e a chave **nasce desligada**. Motivo: o servidor não arquiva sozinho enquanto a pessoa não tem na tela como ver e restaurar.

- **Desligada:** nada fica parado nem é arquivado, nenhum estado muda pela passada e nenhuma linha do curador entra na Atividade. O uso das skills segue contado, porque é a base do prazo.
- **Ao ligar:** vale na próxima hora, sem reiniciar, e a contagem já feita pesa. Skill com 30 dias de trabalho sem uso é arquivada na primeira passada.
- **Ao desligar de novo:** o que já está arquivado continua arquivado, e o bot segue podendo trazê-lo de volta, com a linha na Atividade.
- **Ligada por padrão:** é o último ato do P7, e pede antes a prévia sem efeito levada ao usuário e o sim do Chefe.

### 5. Arquivar e restaurar (P4, P11, P12, P14)

Arquivada é um estado próprio, que nunca toca em `enabled`. Uma skill arquivada:

- sai do índice do prompt e dos atalhos da pasta da tarefa;
- continua no disco, inteira, e vai nas cópias do servidor como hoje;
- aparece em `skills_list` como arquivada, com a data e, para o bot que abre arquivos, o caminho.

**O bot restaura sozinho,** sem cartão, ao pedir pelo nome (`skill_read`, `/nome`), ao abrir o arquivo dela ou ao corrigi-la. `skill_read` e `/nome` respondem já com o conteúdo; pelo arquivo, a volta é gravada no fim do turno. Listar não restaura.

**A pessoa restaura pela tela** com a permissão que já pede ligar e desligar: o dono, quem gerencia o bot, o responsável pelo setor e o dono do bot pessoal.

**A chave de ligar não restaura.** Quando uma pessoa liga ou desliga pela tela uma skill arquivada, muda só `enabled`, e ela continua arquivada. “Restaurar” é o único gesto da pessoa que restaura. A tela mostra os dois estados: arquivada e ligada, ou arquivada e desligada.

Restaurar zera o prazo e devolve a skill ao que era. Se alguém a desligou, ela volta desligada: o bot não a lê, e a resposta é a de skill desligada.

Criar uma skill com o nome de uma arquivada é recusado, e a recusa diz ao bot que ela existe e como lê-la.

**A linha do prompt.** Com uma ou mais arquivadas, o bot recebe uma linha: quantas são e que `skills_list` as mostra. Ela sai também quando nenhuma outra skill está ligada. Sem arquivada, nenhum byte muda. Num turno sem `skills_list` (sala, ou criação de skills desligada), a linha não aparece. Com a criação de skills desligada no servidor, o curador não arquiva nada, porque o bot não teria como listar.

**Emenda de 2026-12-31.** O mesmo vale por bot: o que não tem a conexão de escrever skills, ou tem `skills_list` fora da seleção de ferramentas, não tem nada parado nem arquivado. Cada passada recomeça a contagem das skills dele, que assim corre de quando ele puder listar. O que já estava arquivado continua.

### 6. A passada diária

Rotina interna do servidor, determinística e sem modelo. A primeira passada é uma hora depois da partida; depois, uma por dia UTC. Bot ocupado ou que falhou é tentado de novo na hora seguinte. Repetir a passada não muda o estado de nenhuma skill; no bot que não lista as arquivadas, só recomeça a contagem (§5). O livro de uso é lido uma vez para todos os bots. Se ele não pode ser lido, ninguém muda de estado. Se o texto do setor do bot (ou o geral, do bot sem setor) não pode ser lido, o bot não muda de estado naquela passada e é visto de novo na hora seguinte (emenda de 2026-12-31).

### 7. Onde aparece (P5, P13)

- **Lista de skills do bot:** parada e arquivada, com data e motivo. Vale para todos os bots, inclusive o pessoal.
- **Atividade administrativa:** arquivar e restaurar pelo bot entram com o bot como autor e a ferramenta “arrumação de skills”, pelo caminho da 82 (`server/host/bot-authored.ts`), que já deixa o bot pessoal de fora. A restauração por uma pessoa entra em nome dela.
- Nenhuma mensagem, aviso ou cartão.

### 8. Dados

Arquivo novo `<dados>/skill-state/<bot>/skill-curator.json` (0600), fora da pasta em que o bot trabalha: por skill, início da contagem, último uso e, se arquivada, data e motivo. Só datas e nomes: nenhuma conversa, pessoa ou texto.

- Ilegível: as skills voltam todas ao índice e a contagem recomeça. O arquivo ruim é guardado ao lado, com aviso no log.
- Remover a skill apaga a entrada; o bot apagado leva o arquivo.
- `rulesBy` fica no estado que já existe (`skills.json`), porque descreve a skill e deve sobreviver a cada atualização.
- Cópia do servidor leva tudo. Modelo e cópia de equipe não levam contagem nem estado; skill arquivada pode ser escolhida para um modelo como qualquer outra.

## Interfaces e UX

- **Rota:** `POST /api/bots/:id/skills/:nome/restore`, com a mesma permissão do `PATCH` da skill. Skill que não está arquivada responde sem mudar nada. `GET /api/bots/:id/skills` ganha `curation`: `{ state: "idle" | "archived"; since; workDays }`, ausente quando não há o que dizer.
- **Studio, nó Skills** (`src/components/studio/nodes/SkillsNode.tsx`): **D2**. Usa a nota de linha e o menu que já existem. Parada: “Sem uso há 14 dias de trabalho”. Arquivada: “Arquivada em 12 de janeiro, sem uso em 30 dias de trabalho”, com “Restaurar” no menu e as arquivadas no fim da lista. A chave de ligar segue mostrando só o que a pessoa escolheu. Na arquivada, a nota diz o que falta para o bot usá-la: “Arquivada… Restaure para o bot voltar a usar” quando ligada, e “Arquivada… e desligada. Restaurar não a liga” quando desligada.
- **Atividade:** **D1**, textos novos numa linha que já existe.
- Textos em todos os idiomas de `src/locales`. Teclado, leitor de tela, 1440 e 390 px, nas duas aparências.
- **Nenhuma ferramenta nova** no catálogo do bot.

## Segurança e operação

- O bot não alcança o arquivo do curador nem muda a própria contagem, a não ser usando a skill.
- `rulesBy: "person"` só protege do arquivamento. Não dá à skill autoridade nova no prompt.
- O caminho lido só conta se cair numa skill do próprio bot; o de outro bot é ignorado.
- Sem pessoa olhando, tudo funciona: nada depende de resposta.
- Sem migração: não há instalação em produção.

## Verificação

| R | Requisito | A | Aceitação |
| --- | --- | --- | --- |
| R1 | Livro de uso provado por motor | A1 | Para cada motor da lista, turno que termina, falha, é parado e é cortado deixa exatamente uma linha `turn: true`; os gastos laterais, nenhuma |
| R2 | Leitura reconhecida por motor | A2 | Para cada motor da lista, evento no formato real dele ao ler a skill por cada caminho vira uso; motor fora da lista suspende o curador do bot |
| R2b | Origem do formato | A2b | Motor na lista cujo formato gravado não diz a captura (motor e versão) ou o commit do fixture reprova a guarda |
| R3 | Só dias de trabalho | A3 | Com 40 dias corridos e 13 de trabalho, nada muda; no 14º, parada; no 30º, arquivada; dois turnos no mesmo dia contam um |
| R4 | Início da contagem | A4 | Skill antiga com o livro cheio de dias passados começa do zero |
| R5 | Só as aprendidas | A5 | Uma skill de cada outra origem, com 60 dias sem uso, segue intocada |
| R6 | Autoria | A6 | Escrita com `person_rules` nunca é arquivada, também depois de corrigida pelo bot; a corrigida só pelo bot é; a marca antiga sem `rulesBy` protege |
| R7 | Rotina protege | A7 | `/nome` em rotina ativa segura; rotina desligada ou nome parecido (`/nome-longo`) não segura |
| R8 | Arquivar não apaga nem desliga | A8 | Arquivos e `enabled` idênticos antes e depois |
| R9 | O bot restaura | A9 | `skill_read`, `/nome`, leitura do arquivo e correção restauram, sem cartão; listar não |
| R10 | A pessoa restaura | A10 | Dono, gerente e responsável pelo setor conseguem; editor e estranho são recusados pela rota |
| R11 | Desligada continua desligada | A11 | Arquivada e depois desligada: restaurar a devolve desligada |
| R11b | A chave não restaura | A11b | Ligar e desligar uma arquivada muda só `enabled`; ela segue arquivada e a tela mostra os dois estados |
| R12 | Prompt | A12 | Sem arquivada, prompt e catálogo idênticos byte a byte; com arquivadas, uma linha só, também sem nenhuma outra skill |
| R13 | Aparência | A13 | Data e motivo na lista; na Atividade, o bot como autor; bot pessoal em nenhuma Atividade |
| R14 | Falhas seguras | A14 | Livro ilegível: nada muda. Arquivo do curador ilegível: tudo volta ao índice |
| R15 | A chave | A15 | Desligada, 14 dias de trabalho sem uso não gravam nada; ligada, a mesma skill é arquivada nos 30. Sem a conferência, o teste cai |

## Decisões do Chefe

Aceitas em 2026-12-29.

| Nº | Decisão | Motivo |
| --- | --- | --- |
| D1 | A prova da P9 cobre também o reconhecimento de leitura, por motor | é a falha que arquivaria skill em uso; a linha faltante só atrasa |
| D2 | Motor sem prova suspende o curador do bot | cumpre a P9 sem segurar os motores já provados |
| D3 | Prova por motor com evento no formato real gravado e de origem declarada, sem provedor real no teste. Formato escrito da documentação não conta | regra do projeto; a conferência com motor real fica para o ambiente funcional |
| D4 | “Parada” é só um aviso na lista | o usuário não pediu efeito, e tirar algo antes dos 30 dias contraria o prazo |
| D5 | 30 dias desde o último uso, não 14 + 30 | leitura direta da P2 |
| D6 | Marca antiga sem autoria conta como de pessoa | na dúvida, protege |
| D7 | Arquivo próprio do curador, e não `skills.json` | uso é gravado a cada turno, e um erro ali esvaziaria a lista de skills |

## Do usuário

Pontos que o grilling não cobria. **Respondidas em 2026-12-29.** **Citação:** “Prossiga com as recomendações das decisões pendentes” (aplicada pelo Chefe a estas três; pode ser desfeita). Vale a recomendação de cada linha, que é também o padrão com que foram executadas. A U1 foi depois ampliada pelas emendas de 2026-12-31 (§4).

| Nº | Pergunta | Recomendação (vale) | Padrão enquanto pendente |
| --- | --- | --- | --- |
| U1 | A rotina que cita `/nome` protege a skill. A citação nas instruções do bot e nas de um canal de entrada também deve proteger? | Sim: são o mesmo caso, trabalho sem ninguém olhando | Protege |
| U2 | Skill que alguém desligou deve envelhecer e ser arquivada? | Não: desligada já não pesa no prompt, e arquivar esconderia uma escolha da pessoa | Não envelhece |
| U3 | A “atividade do bot” da P5 é a Atividade administrativa ou também o painel de atividade da conversa? | Só a administrativa e a lista de skills: o painel mostra o que o bot fez numa conversa, e isto não acontece em nenhuma | Administrativa e lista |

## Riscos

- **Leitura invisível** num motor que carrega skills por dentro. Resposta: motor fora da lista até haver prova.
- **Motor que muda de formato** numa atualização e deixa de mostrar a leitura. Resposta: os testes usam o formato gravado, e não pegam isso sozinhos; conferir na atualização de cada motor. O dano é reversível.
- **Prompt que muda** no dia do arquivamento e perde o cache uma vez. Aceito: uma passada por dia, tudo junto.
- **Consumidores de `enabled`** que esqueçam a arquivada. Resposta: função única e teste de guarda.
