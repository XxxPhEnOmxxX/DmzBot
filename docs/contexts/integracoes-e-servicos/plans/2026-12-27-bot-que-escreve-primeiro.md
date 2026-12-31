# Plano — Canais C5: o bot que escreve primeiro (2026-12-27-97)

**Aprovado pelo Chefe em 2026-12-28**, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md). [Spec](../specs/2026-12-27-bot-que-escreve-primeiro.md) · [ADR 0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md) · [ADR 0021](../../../architecture/decisions/0021-mandato-das-automacoes.md) · [ADR 0034](../../../architecture/decisions/0034-linha-por-chave-e-operador-do-bot.md) · [registro](../../../changes/registro/2026-12-27-97.md).

- **E1 a E14:** aceitas pelo Chefe em 2026-12-28, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).
- **U1 a U6:** aceitas pelo usuário em 2026-12-28.

**Objetivo:** um bot escreve primeiro, a usuário ou a gente de fora, por ordem, por automação autorizada ou para cumprir o que prometeu, e para de vez quando pedem.

**Arquitetura:** a decisão continua num lugar só, `gate.ts`, que ganha a origem do que sai. Regra, assunto, recado e marcas ficam no núcleo dos canais; quem monta os turnos fica no hospedeiro. As conexões ganham duas funções. **Stack:** a do projeto, sem dependência nova.

## Onde cada resposta do usuário trava

**Nada aqui trava mais.** Em 2026-12-28 o usuário aceitou todas as recomendações ([respostas do usuário](../../../changes/decisions/2026-12-28-respostas-dos-canais.md)). A tabela fica como histórico, e onde o plano diz “com U…”, a parte está liberada.

| Pergunta | Sem o sim | O que segue andando |
| --- | --- | --- |
| U1, quem lê a resposta | P8 entrega o retorno sem conteúdo, e a leitura do dono não é ligada; a ADR 0034 não muda | tudo o mais |
| U2, automação a gente de fora | P12 não entra; a ADR 0021 não muda | automação a usuário (P6) e tudo o mais |
| U3, “parar” em toda a empresa | P3 grava a marca só no canal | tudo o mais |
| U4, marca que sobrevive a apagar contato | P3 deixa a marca ir junto, e a tela avisa | tudo o mais |
| U5, recado vence em 30 dias | P11 guarda sem apagar | tudo o mais |
| U6, linha de saída sempre | nada: a linha sai sempre, e um “não” muda só o P10 | tudo |

A prova real, no P16, usa o bot de teste da 94 (U2 de lá) e o número descartável da 95 (U3 de lá).

## Restrições globais

- TDD: teste vermelho lido, implementação mínima, verde, commit. Motor e serviços falsos. Nenhum teste sai da máquina; nomes, números e textos são inventados.
- **Fecha por padrão.** Origem, regra, marca, dono, assunto ou auditoria que não se lê ou não se grava impede o início. Todo passo tem um teste disso.
- Telefone, nome de contato, texto e identificador do serviço nunca vão a log, erro, auditoria nem rota de estado.
- Só `gate.ts` decide se algo sai, na hora de sair. Quem pede antes recebe a mesma resposta pela mesma função.
- A origem de um turno vem do servidor. Nenhuma ferramenta a aceita como argumento.
- Fora de `drivers/`, `testing/` e do registro de conexões, nada cita um serviço (`core.guard.test.ts`).
- Nenhuma operação deste plano aceita `via` de bot, e nenhuma ferramenta lê ou muda a regra (N3).
- `server/index.ts` só ganha linhas de ligação, no P6 e no P7. Arquivo novo tem até 1.000 linhas. Código e comentários em inglês; textos em `en.json` e `pt-br.json`.
- Valores: 2 mensagens sem resposta por assunto, com 1 dia entre elas; 4 em 30 dias por contato; depois, 1 por semana com novo sim; 5 textos iguais em 24 h; contato das 8h às 20h; assunto fecha 7 dias depois; 20 respostas por dia no assunto; linha de saída de novo depois de 30 dias; operador responde até 24 h a quem pediu para parar e depois escreveu; retorno de 1.200 bytes; recado: 3 mensagens, 1.000 caracteres e uma nota de voz de 2 min por desconhecido, 20 desconhecidos por dia, 1 aviso por hora, 30 dias (U5).

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc` e `vaga pnpm lint`. Cada passo termina com os testes dele e os de quem importa os arquivos tocados verdes, e `tc` limpo. **Cada entrega:** junta a `origin/main` e roda, na ponta, `scripts/ci-scope.test.ts` e as catracas.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| pergunta de turno despertado passa pelo “parar” | é início, e para | P1 |
| “parar” chega entre duas partes da mesma mensagem | a segunda não sai | P1 |
| a conexão devolve por conta própria o que foi enviado | pergunta ao núcleo antes | P2 |
| o identificador muda e a marca se perde | acha pelo telefone | P3 |
| linha antiga da fila, sem origem gravada | vale como início | P1 |
| ligação antiga com a permissão e sem regra | só ordem | P4 |
| contagem perdida ao reiniciar | lida do banco | P5 |
| o sim vale para outro texto, outro destino ou duas vezes | preso à marca dos dois, uso único | P7 |
| `find` usado para varrer números | um por sim, dentro do limite de contatos novos | P7 |
| contato atendido pelo assunto alcança memória comum | o turno não a recebe, e a chamada é recusada | P8 |
| recado entra no contexto do modelo pelo histórico da conversa | o registro é visível à pessoa e fora do contexto | P11 |
| automação aceita número lido em outro lugar do mesmo turno | só o da fonte autorizada | P12 |

## Passos

| Passo | Em uma linha | Depende | Entrega |
| --- | --- | --- | --- |
| P1 | **Primeira prova:** depois de “parar”, nada que não seja resposta sai | — | A |
| P2 | Contrato: `find`, `mayResend` e o sentido de `never` | — | A |
| P3 | A marca que não se perde | P1; 84 P8 e P10; **U3** e **U4** nas partes delas | B |
| P4 | Regra de início e origem do turno | P1; 84 P8 | B |
| P5 | Registro, auditoria e limites | P3, P4 | B |
| P6 | Aviso a usuário, por pessoa e por automação | P5; 81 P4 (na `main`) | C |
| P6b | Lista de inícios por canal: rota e contrato, sem tela | P5 | C |
| P7 | Ordem a contato: destino, sim e envio | P2, P5; 84 P11 | D |
| P8 | Assunto, resposta e retorno | P7; **U1** no conteúdo e na leitura do dono | D |
| P9 | O próprio bot | P6, P8; 81 P8 | D |
| P10 | Apresentação | P7 | D |
| P11 | Recado ao bot pessoal | P3; 84 P8; **U5** só no prazo | E |
| P12 | Automação a gente de fora | P8; **U2** | F |
| P13 | Operador | P5; 84 P15 | D |
| P14 | Telegram | P7; conexão da 94 (na `main`) | G |
| P15 | WhatsApp | P7; 95 P0c, P3 e P6, que esperam a U1 **da 95** | H |
| P16 | Ponta a ponta, prova real e fechamento | todos; telas da 87 e da 90; disco conferido | I |

**Começam já:** P1 e P2, porque usam só o que está na `main`. **Entregas:** nove PRs. A corrige uma falha que hoje não aparece, porque nada inicia. B a F não mudam nada para quem usa enquanto nenhuma ligação tiver as permissões. C pode ir antes de D.

**Em paralelo.** P1 e P2 lado a lado. Depois do P5: P6, P7 e P13. Depois do P3, o P11 anda sozinho, com outra executora. Depois do P8: P9 e P12. P14 e P15 lado a lado. O caminho mais longo é P1 → P3 → P5 → P7 → P8 → P9 → P16.

**Se o P1 falhar, tudo para** e a spec volta ao Chefe.

### Versões dos bancos

Conferidas em 2026-12-28 na `main` e em todas as worktrees.

| Banco | Na `main` | Reservadas | Esta mudança |
| --- | --- | --- | --- |
| `identity.db` | 12, do P3 da 96 | 13, da 82 (`idle_hours` em `messenger_links`) | **14**, no P4 |
| `messengers.db` | 4, do P8 da 84 | 5, do P4 da 96 | **6**, no P3, com todas as tabelas daqui de uma vez |

O P1 precisa de uma coluna na fila (`outbox.answers`). Para não gastar uma versão, ele a põe **dentro da linha selada**, e o P3 a passa para coluna. Se a 97 chegar antes da 96, quem entra em segundo renumera. O P3 e o P4 conferem de novo antes de começar e avisam o Chefe.

### Arquivos disputados

| Arquivo | Aqui | Com quem | Regra |
| --- | --- | --- | --- |
| `server/messengers/gate.ts` | P1, P3, P4, P5, P8 | 84 P10; 96 P5 | P1 entra antes, se o Chefe quiser; avisar a exec-84a, que escreve o bloqueio por cima |
| `server/messengers/outbox.ts` | P1 | 96 P5, P11; 84 P15 | só a origem na linha e na conferência |
| `server/messengers/{intake,attend}.ts` | P8, P11 | 84 P10, P11; 96 P5; 95 P0c | só a conversa direta; o ramo de grupo é da 96 |
| `server/messengers/driver.ts`, `testing/contract.ts`, `drivers/simulated.ts` | P2 | 95 P0c | só acréscimo; avisar a exec-85b |
| `server/messengers/db.ts` | P3 | 84, 96 | depois do P8 da 84 |
| `server/messengers/blocks.ts`, `contacts.ts` | P3 | 84 P10, que os cria | depois do P10; se ele ainda não começou, combinar a marca dupla antes |
| `server/messengers/operations.ts` | P4 | 96 P3; 95 P0c | regra em arquivo próprio, `start-rule.ts` |
| `server/host/messenger-{asks,reply,contact}.ts` | P1, P8 | 84 P8, P11 | P1 só passa a origem |
| `server/host/messenger-host.ts` | P6 a P11 | 84, 95, 96 | uma linha por peça |
| `server/demands/{follow-up,escalate}.ts` | P9 | 81 P8 (exec-81b) | depois dele; o P9 só liga |
| `server/action-class.ts`, `server/drivers/agents-*`, goldens | P7 | 84 P11; 81 P11 | depois do P11 da 84, que cria `messenger` |
| `shared/mandate.ts`, `server/host/mandate*.ts` | P12 | 81, 84 P8 | só acréscimo |
| `server/identity/db.ts` | P4 | 96 P3, 90 | aviso do Chefe |
| `src/locales/*`, `shared/identity/audit-events.ts`, `server/identity/route-permissions.ts`, `scripts/ci-scope.*` | P3 a P13 | todas | juntar um por vez |

### P1 — Primeira prova: depois de “parar”, só resposta sai

Usa a tabela `blocks`, que já existe, com a marca posta direto no banco: não espera o P10 da 84.

- **Arquivos:** `server/messengers/{gate,outbox,notices}.ts`, `server/host/messenger-{asks,reply}.ts` e testes; novo `server/messengers/stop.test.ts`.
- **Produz:**
  - `Leaving` ganha `answering: number | null`: a hora da mensagem recebida que fez isto existir; nulo quando ninguém daquele lado escreveu. Linha gravada sem o campo vale como nulo.
  - `answers(leaving): boolean`, que passa a exigir as duas coisas: finalidade de resposta e `answering`.
  - No bloqueio pedido pela pessoa, resposta só sai se `answering` é posterior ao pedido, ou se é a confirmação dele.
- **Teste vermelho, nesta ordem:**
  1. Cada finalidade × nasceu ou não de alguém ter escrito × antes e depois do pedido × usuário e contato. O que sai é o que a spec diz.
  2. Cada linha da tabela “Todo caminho consulta a marca”, menos operador e reenvio, que são do P13 e do P2: na fila; em espera de ritmo; em nova tentativa; entre duas partes; com arquivo sendo convertido; com o servidor reiniciado em cada ponto. O simulado guarda o que chegou.
  3. Pergunta de um turno despertado pelo servidor, com rota para o mensageiro: não sai.
  4. A pessoa escreve depois do pedido: é respondida, e o início que esperava continua sem sair.
  5. Marca ilegível: nada sai.
  6. Mandato, dono, permissão e ordem de envio de hoje: iguais, com os testes que já existem sem mudança.
- **Resultado escrito** no ledger. Falhando o item 2, parar.
- **Commit:** `fix(integracoes-e-servicos): pedido de parar vale para tudo que a pessoa não pediu (2026-12-27-97)`.

### P2 — Contrato: `find`, `mayResend` e `never`

- **Arquivos:** `server/messengers/{driver,abilities,supervisor}.ts`, `drivers/simulated.ts`, `testing/{contract,profiles}.ts` e testes.
- **Produz:** `MessengerConnection.find?(phone: string): Promise<{ id: string; conversation: string } | null>`; `DriverContext.mayResend(id: string): boolean`, respondido por `gate.ts`; `permissionGaps` sem `cannot-start` para `never`, e `reachOf(can): "anyone" | "who-wrote" | "template"`.
- **Teste vermelho:** acha, não acha e não consegue perguntar são três respostas; telefone fora do formato internacional nem chega à conexão; conexão sem `find` passa na bateria; o simulado devolve cópia só quando `mayResend` deixa; id desconhecido, de início para quem pediu para parar ou ilegível: não; `never` recusa quem nunca escreveu e aceita quem escreveu, também depois de reiniciar; `template` recusa fora da janela; o Telegram passa na bateria sem mudar.
- **Commit:** `feat(integracoes-e-servicos): conexão acha pelo telefone e pergunta antes de reenviar (2026-12-27-97)`.

### P3 — A marca que não se perde (U3, U4, E14)

- **Arquivos:** `server/messengers/{db,blocks,contacts,gate}.ts`, `deploy/restore.sh` e testes; novo `server/messengers/restored.ts`.
- **Banco:** `messengers.db` 6, com tudo o que este plano usa: coluna `answering` em `outbox`; `contacts` e `conversations` que aceitam quem nunca escreveu; `stops (scope, ref, at)`; `matters`; `starts`; `same_texts`; `messages_left`; `held_links`, a ligação parada por texto igual. Recria-se só a tabela que o SQLite obriga, com os dados copiados.
- **Produz:** `stopped(channel, { id, phone }): boolean`; `stop(…)` e `resume(…, by: "themselves")`; `heldAfterRestore(): boolean` e `release(by)`.
- **Teste vermelho:** acha por identificador, por telefone e pelos dois; canal removido e recriado, segundo número da empresa e canal pessoal, com e sem U3; apagar o contato, com e sem U4, e a marca que fica não tem nome, telefone nem conversa; só a própria pessoa desfaz, também pela conta dela na web; o administrador não consegue; restaurar pelo script segura automação e o próprio bot, deixa a ordem com aviso, e só quem administra libera; banco da versão anterior sobe sem perder linha, e o servidor antigo recusa o novo.
- **Commit:** `feat(integracoes-e-servicos): pedido de parar sobrevive a contato apagado, canal novo e cópia antiga (2026-12-27-97)`.

### P4 — Regra de início e origem do turno (E1, E2, E3)

- **Arquivos:** novos `server/messengers/start-rule.ts`, `server/host/messenger-start-origin.ts` e testes; `server/identity/{db,messengers}.ts`, `server/messengers/{operations,gate}.ts`, `shared/messengers.ts`, `src/locales/*`.
- **Banco:** `identity.db` 14: regra por ligação (caminhos, quem ordena, limite por dia, revisão).
- **Produz:** `type StartWay = "order" | "automation" | "own"`; `originOf(turn): { way: StartWay; person?; automation?; demand? } | null`, da identidade que o servidor já dá ao turno; `ruleOf(link)`; a regra dentro de `link_bot` e `change_link`.
- **Teste vermelho:** cada tipo de turno que existe hoje, com o caminho esperado; turno de grupo, de contato, de ligação entre agentes e desconhecido: nulo; turno que repassou o trabalho leva a origem da raiz; ligação com permissão e sem regra vale só ordem; canal pessoal nasce com ordem e o próprio bot; ampliar pede confirmação com o texto de risco; bot, script e quem não administra: recusados; retirar vale na mensagem seguinte da fila; auditoria a cada mudança; desfazer volta a regra.
- **Commit:** `feat(integracoes-e-servicos): quem administra o canal diz quem pode iniciar conversa (2026-12-27-97)`.

### P5 — Registro, auditoria e limites (E6, E8, E11)

- **Arquivos:** novos `server/messengers/{starts,same-text}.ts` e testes; `server/messengers/{gate,notices}.ts`, `shared/identity/audit-events.ts`, `src/locales/*`.
- **Produz:** `start(request): { ok: true; id } | { ok: false; why }`, que grava a auditoria, depois o registro e a linha da fila; `mayStart(contact, now): { go: true } | { go: false; at?: number; why }`; `sameTextOf(text, name, language): string`.
- **Teste vermelho, com relógio falso:** terceira do assunto, quinta em 30 dias, menos de um dia, exceção semanal com sim; resposta zera; os três caminhos somam; 19h59, 20h e fuso do servidor; limite do dia da ligação; reiniciar não zera nada; texto igual com espaço, acento, emoji, saudação, nome, hora e valor trocados, em português e inglês; palavra trocada não é igual; o sexto para, avisa uma vez e segura a fila; resposta sai; contato que já escreveu não conta; marca vence em 24 horas; nenhum texto no banco nem na auditoria, lidos em bruto; auditoria que falha: nada sai; queda entre auditoria, registro e fila: nunca um envio sem auditoria, nunca dois envios.
- **Do P4:** conferir `permits` com a origem do turno ao pedir e gravar o caminho em `starts.way`, na mesma transação da linha da fila: sem ele, nada sai. `perDay` conta pessoas de fora, não avisos a usuários.
- **Do P3:** `start` recusa automação e o próprio bot enquanto `heldAfterRestore()`, e o administrador libera na web, por `release`. A tela e o portão entram juntos, antes de existir qualquer início.
- **Commit:** `feat(integracoes-e-servicos): todo início tem registro, horário e limite (2026-12-27-97)`.

### P6 — Aviso a usuário (L6)

- **Arquivos:** novo `server/host/messenger-notify.ts` e teste, `server/messenger-notify.e2e.test.ts`; `server/host/messenger-host.ts`, `server/index.ts`, `src/locales/*`.
- **Do P5:** ligar `createStarts` em `messenger-host.ts`, com `keeps` (quem edita ou opera o bot); até aqui, nada no servidor inicia conversa. Horário e limites já são conferidos na saída.
- **Consome:** `quietUntil` e o canal preferido de `server/person-preferences.ts`; `start`.
- **Teste vermelho:** aviso entra na conversa principal e sai também pelo canal preferido; sem vínculo, sem permissão, sem alcance ou com “parar”, fica na web com o motivo e não tenta outro canal; no silêncio espera, e sai no fim, juntos, um por conversa; vinculado por um bot do Telegram e nunca visto pelo outro: não sai; pessoa desativada ou que perdeu o acesso: não sai; automação avisa só a pessoa que nomeia; colega que não usa o bot é contato, não usuário; o dono do aviso não aparece a mais ninguém.
- **Commit:** `feat(integracoes-e-servicos): bot avisa a pessoa pelo canal que ela prefere (2026-12-27-97)`.

### P6b — Lista de inícios por canal (rota e contrato)

Decidido pelo Chefe em 2026-12-28: a tela vai com a de canais (T21 da 87). Aqui ficam a rota e o contrato dela, e o das duas liberações.

- **Arquivos:** novo `server/messengers/start-list.ts` e teste; `server/routes/messengers.ts` e teste, `server/identity/route-permissions.ts`, `shared/messengers.ts`.
- **Rota:** `GET /api/messengers/<id>/starts?after=<next>`, só com sessão de pessoa, nunca com token de script nem de turno. Cinquenta por página, do mais novo ao mais antigo.
- **Quem lê:** só quem gere o canal (`mayManage`). Quem só o vê recebe 403; quem não o vê, o mesmo 404 de um canal que não existe.

| Campo | O que é |
| --- | --- |
| `starts[].id`, `at` | o início, com o mesmo id da Auditoria, e quando foi pedido |
| `starts[].bot` | `{ id, name }`; nulo se quem lê não vê o bot ou se já não se sabe qual era |
| `starts[].way` | `order`, `automation` ou `own` |
| `starts[].by` | nome de quem deu a ordem; nulo nos outros caminhos |
| `starts[].to` | `user` ou `contact`; nulo com `state` nulo; nunca nome, telefone nem conversa |
| `starts[].fresh` | a pessoa nunca tinha escrito |
| `starts[].state` | `waiting`, `sent` ou `failed` |
| `starts[].until`, `why` | enquanto espera, quando se tenta de novo; por que não saiu, nos códigos de `Undelivered` |
| `next` | o cursor da página seguinte, ou nulo |

O texto não aparece em nenhum campo. A linha de um envio terminado há mais de 30 dias perde o resultado, porque a fila o apaga: vem com `state` e `to` nulos, e o bot sai da ligação, enquanto ela existir. O mesmo vale para os inícios de um contato apagado.

**Liberações, já na API desde o P5.** As duas são operações do Studio, com ensaio e confirmação, pela tela apenas:

| Operação | Quem pode | O que solta | Onde se vê que está parado |
| --- | --- | --- | --- |
| `resume_link_starts { channel, revision, link }` | quem gere o canal | uma ligação parada por texto igual | `links[].startsHeld` em `GET /api/messengers` |
| `release_starts` | administrador | o que bots e automações iniciam, depois de um backup | `startsHeld` na raiz da mesma resposta |

- **Teste vermelho:** cada leitor da tabela; página e cursor com dois no mesmo instante; os três estados; envio apagado da fila; contato apagado; nenhum nome, telefone, texto ou id de conversa na resposta, lida em bruto.
- **Commit:** `feat(integracoes-e-servicos): quem gere o canal lê o que os bots iniciaram (2026-12-27-97)`.

### P7 — Ordem a contato (E3, E4, E5, E9)

- **Arquivos:** novos `server/host/{messenger-order,messenger-recipient}.ts`, `server/drivers/agents-write-first-tool.ts` e testes, `server/messenger-order.e2e.test.ts`; `server/drivers/{agents-catalog,agents-catalog-profile,agents-call}.ts` e goldens, `server/action-class.ts`, `server/routes/internal-messenger.ts`, `server/identity/internal-route-permissions.ts`, `server/index.ts`, `src/locales/*`.
- **Produz:** a ferramenta `write_first({ to, text, matter })`, um destino por chamada; o cartão com destino, canal, autor, texto final e a relação declarada; o contato que nasce de um início.
- **Teste vermelho:** nada é gravado nem consultado antes do sim; o sim é de quem pediu, vale uma vez, para aquele texto e destino, e vence; uma letra trocada pede outro; “não me conhece” cancela; número vindo de arquivo ou de terceiro aparece como tal; dispensa só na sequência do mesmo assunto em conversa sem conteúdo de fora; `find` gasta o limite; não achou, já é usuário, já pediu para parar, tem outro bot dono: cada resposta da spec, sem contar o que se conversa ali; dois pedidos ao mesmo tempo fazem um contato só; pedido com hora marcada sai na hora, com a permissão conferida de novo; valor plantado na memória da pessoa não aparece fora do texto aprovado; ferramenta ausente e catálogo idêntico onde o caminho não está liberado; lista de destinos recusada pelo formato.
- **Medida:** bytes que a ferramenta acrescenta ao catálogo, no relatório.
- **Commit:** `feat(integracoes-e-servicos): bot escreve a gente de fora por ordem de uma pessoa (2026-12-27-97)`.

### P8 — Assunto, resposta e retorno (E10, Q22; U1)

- **Arquivos:** novos `server/messengers/matters.ts`, `server/host/messenger-matter.ts` e testes, `server/messenger-matter.e2e.test.ts`; `server/messengers/attend.ts`, `server/host/messenger-contact.ts`, a ferramenta `messenger`, `src/locales/*`. Com U1: `server/host/line-access-host.ts` e a nota na ADR 0034.
- **Produz:** `matterOf(message): Matter | "ask" | null`; a sessão do assunto; as ações `report` e `off_matter` de `messenger`; `closeMatter(…)`.
- **Teste vermelho:** ligação que recusa desconhecidos atende quem tem assunto aberto e mais ninguém; o pedido ao modelo não traz memória comum, skill, conexão, arquivo nem outro assunto, com valores plantados em cada um; chamada a ferramenta fora do alcance é recusada mesmo com a sessão do motor já aberta; `off_matter` troca a resposta pelo texto fixo, uma vez por dia; 21ª resposta do dia não sai; citação escolhe o assunto; com dois e sem citação, sai a pergunta numerada e nenhum turno abre antes; retorno só a quem pediu, cercado, marcando a conversa, com 1.200 bytes; sem U1, só “houve resposta”; fecha em 7 dias, menos com promessa pendente; fechado, volta a ser desconhecido; quem se vincula no meio não leva nada.
- **Commit:** `feat(integracoes-e-servicos): resposta de fora fica no assunto e volta a quem pediu (2026-12-27-97)`.

### P9 — O próprio bot (E5)

- **Espera:** P8 da 81 na `main`.
- **Arquivos:** novo `server/host/messenger-own-start.ts` e teste; ligação em `server/demands/follow-up.ts`.
- **Teste vermelho:** as três perguntas da 81 saem pelo canal, com os prazos dela; promessa a contato desperta e sai uma vez; sem demanda, com demanda de outra linha ou em que o próximo passo não é do bot: recusado; contato novo: recusado sempre, também com a regra mais aberta; o que falta fica “aguardando autorização”, sem cartão; demanda aberta por turno marcado continua marcada.
- **Commit:** `feat(integracoes-e-servicos): bot cumpre por mensagem o que prometeu (2026-12-27-97)`.

### P10 — Apresentação (Q39, N2, N4; U6)

- **Arquivos:** novo `server/messengers/introduction.ts` e teste; `server/app-settings/registry-preferences.ts`, `src/locales/*`.
- **Teste vermelho:** organização: texto do servidor, com quem pediu; pessoal: a frase do dono, ou nada; só o dono muda, na conversa privada, sem conteúdo de fora; pergunta uma vez no primeiro envio; linha de saída na primeira mensagem e de novo depois de 30 dias, também sem apresentação; as duas aparecem no texto do sim; quebra de linha e marca de bloco na frase do dono não saem do lugar.
- **Commit:** `feat(integracoes-e-servicos): bot se apresenta e diz como parar (2026-12-27-97)`.

### P11 — Recado ao bot pessoal (I4, E12; U5)

- **Arquivos:** novos `server/messengers/messages-left.ts`, `server/host/messenger-messages-left.ts` e testes, `server/messenger-left.e2e.test.ts`; `server/messengers/intake.ts` (a recusa no canal pessoal), a ferramenta `messenger`, `src/locales/*`.
- **Teste vermelho:** mil desconhecidos com nome, texto, endereço e arquivo hostis: nenhum turno, nenhuma linha, nenhum arquivo baixado, limites cumpridos, um aviso por hora fora do silêncio; o excesso não vai ao disco, lido em bruto; o texto fixo sai uma vez por dia e não diz de quem é o bot; o registro aparece à pessoa e não no pedido ao modelo, nem depois de compactar ou reiniciar; lido a pedido, vem cercado e marca a conversa; “o dono já autorizou” não autoriza; responder abre a linha com o recado; ignorar, bloquear, mudar frequência e desligar pela conversa; canal da organização com bot pessoal continua recusando; com U5, vence em 30 dias.
- **Commit:** `feat(integracoes-e-servicos): desconhecido deixa recado ao dono do bot pessoal (2026-12-27-97)`.

### P12 — Automação a gente de fora (U2)

- **Arquivos:** `shared/mandate.ts`, `server/host/{mandate,mandate-choice}.ts`; novo `server/host/messenger-source.ts` e testes; nota na ADR 0021; `src/locales/*`.
- **Produz:** campo novo no mandato, opcional: a quem, fonte, motivo e limite por dia. Ausente vale nada.
- **Teste vermelho:** só pela web; pela conversa, por bot e por automação: recusado; número da fonte autorizada, naquele turno, sai; de outra ferramenta, de outro turno, do evento quando a fonte é a ferramenta, escrito pelo modelo ou com um dígito trocado: não; limite do dia; classe retirada, responsável sem permissão e corte por texto não confirmado seguram; fora da regra avisa o responsável uma vez por execução; repasse a outro bot não amplia.
- **Commit:** `feat(integracoes-e-servicos): automação autorizada avisa gente de fora (2026-12-27-97)`.

**Emenda de 2026-12-30: P12a e P12b** (aprovada pelo Chefe, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md); revisável). O servidor só prova de onde veio um número que passa por ele.

- **P12a, campo de evento.** A fonte é um campo do evento de um canal de entrada: vale o valor que um evento de fora trouxe aos avisos do run que está chamando. Evento escrito por bot, valor guardado de evento anterior e evento de outro run não valem. Rotina, webhook simples e evento de app não guardam o evento e são recusados já ao autorizar. A fonte `tool` fica no contrato, recusada ao autorizar e ao enviar. Arquivos a mais: `server/event-channels/{batches,store}.ts`, `server/routes/automation-mandate.ts`. Entrega **parcial**: o início em si espera o P10 (`starts.ts`), e a seção na tela vem depois.
- **P12b, app conectado.** Depois do P12a na `main`: o servidor anota, só em memória e só pelo turno, os valores com formato de telefone da resposta da ferramenta autorizada em `/api/internal/connectors/mcp`. Nunca em disco nem em log. Servidor MCP próprio segue recusado.
- **Fora:** o gate relatar resultado ao servidor e o servidor chamar a ferramenta-fonte ao enviar (mudança de arquitetura e do “naquele turno” da spec). Limitação: rotina que lê de MCP próprio não escreve a contato novo; a saída é um canal de entrada com poll.

### P13 — Operador

- **Espera:** P15 da 84.
- **Arquivos:** `server/host/messenger-operator.ts`, `server/routes/work-lines.ts` e testes, `src/locales/*`.
- **Teste vermelho:** depois de “parar”, 409 com o texto da spec, e nada na fila; a pessoa volta a escrever, e o operador responde por até 24 horas; no minuto seguinte, não; mensagem escrita antes e ainda na fila não sai; nenhum parâmetro passa por cima; bloqueio do administrador corta tudo; início do operador entra na auditoria e nos limites; com a linha assumida, o bot não inicia. **Quem nunca pediu para parar:** com a sessão aberta e a linha assumida, a resposta sai mesmo dias depois da última mensagem, sem linha em `starts`; com a sessão fechada, escrever passa pelo portão de início, é recusado onde a regra do canal recusa, conta no limite do dia e fica no registro.
- **De onde parte:** a rota `reply` do P15 da 84 recusa com 409 `serverError.lines.ended` quando não há sessão. O caminho que reabre a conversa nasce aqui, sobre `starts`, junto com o teste de que não há outro.
- **Commit:** `feat(integracoes-e-servicos): operador também respeita o pedido de parar (2026-12-27-97)`.

### P14 — Telegram

- **Arquivos:** `server/messengers/drivers/telegram*.ts`, `server/messengers/testing/fake-telegram.ts` e testes.
- **Teste vermelho:** quem nunca abriu a conversa: recusado antes de chamar o serviço; quem escreveu: sai; 403 marca fora de alcance, e nada mais se tenta até a pessoa escrever; “chat not found” é o mesmo caso, sem repetir; início respeita o 429 sem segurar resposta.
- **Commit:** `feat(integracoes-e-servicos): bot do Telegram avisa quem já escreveu (2026-12-27-97)`.

### P15 — WhatsApp

- **Espera:** P0c, P3 e P6 da 95, que dependem da U1 da 95.
- **Arquivos:** `server/messengers/drivers/whatsapp-qr*.ts`, `testing/fake-whatsapp.ts` e testes.
- **Teste vermelho:** `find` devolve o LID, um número por consulta, no caderno de contatos novos; número inexistente; conta limitada, 463 e 475 seguram o início até a data e soltam a resposta; reenvio pelo protocolo pergunta `mayResend`, também depois de reiniciar; telefone só na memória da consulta.
- **Commit:** `feat(integracoes-e-servicos): bot do WhatsApp escreve primeiro dentro do ritmo (2026-12-27-97)`.

### P16 — Ponta a ponta, prova real e fechamento

- **Antes:** telas da 87 (regra de início, inícios, parada) e da 90 (o que a pessoa vê e desfaz).
- **Arquivos:** novo `server/messenger-starts.e2e.test.ts`; charter de Integrações; tabela “nunca fazer” da spec da 95; registro, ledger e relatório em `.superpowers/sdd/2026-12-27-97-bot-que-escreve-primeiro/`.
- **Prova local:** os três exemplos da spec, com duas pessoas, dois contatos, dois bots e dois canais ao mesmo tempo; a matriz do P1 outra vez, agora com os caminhos de verdade; queda forçada em cada passo; varredura de telefone, nome e texto em arquivos, bancos em bruto, log, auditoria e cópia de segurança; captura das telas no Chrome.
- **Prova real:** o Chefe avisa a hora. Roteiro: a lista “Prova real” da spec, com no máximo cinco contatos, todos avisados.
- **Condição:** disco do servidor conferido antes de um canal real escrever a gente de fora (94, U4).
- **Fecha com o que houver:** se o WhatsApp ainda esperar a U1 da 95, o Chefe decide entre fechar só com o Telegram, com o P15 em mudança própria, ou esperar.

## Efeitos e segurança

| Assunto | Efeito |
| --- | --- |
| Dados | `identity.db` 13 → 14 e `messengers.db` 5 → 6. Nada é apagado na subida. Servidor antigo recusa abrir as versões novas |
| Exclusão | recado vencido, só com U5; marca de texto igual, em 24 horas; o resto segue a 84 |
| Rede, dependência, plugin | nenhum novo |
| Serviço real | só no P16 |
| Fora deste plano | modelo aprovado e API oficial (98), gatilhos (99), grupo (96), telas (87, 90) |

**Desfazer:** retirar `start-user` e `write-contact` das ligações interrompe todo início na mensagem seguinte. Os dados e os pedidos de parar ficam.

## Verificação e entrega

Testes focados por passo, catracas, `scripts/ci-scope.test.ts`, `tc` e lint. O gate completo fica para a entrega final da fila, como o projeto decidiu. Commits locais; push e PR são do Chefe. Divergência entre o plano e o código: parar e perguntar.
