# Plano — Canais C4: grupos (2026-12-27-96)

**Aprovado em 2026-12-28 pelo Chefe, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).** [Spec](../specs/2026-12-27-canais-em-grupo.md) · [ADR 0034](../../../architecture/decisions/0034-linha-por-chave-e-operador-do-bot.md) · [ADR 0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md) · [registro](../../../changes/registro/2026-12-27-96.md).

- **G1 e G3 a G14:** aceitas pelo Chefe em 2026-12-28, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).
- **U1 a U4:** aceitas pelo usuário em 2026-12-28. A prova real (P14) é em hora combinada com ele.

**Objetivo:** um bot participa de grupos de WhatsApp e de Telegram que já existem, nos modos Chamado, Acompanha e Atua.

**Arquitetura:** o descarte, o estado e a autoridade ficam no núcleo dos canais e no hospedeiro dos turnos, provados com o canal simulado. As conexões só traduzem entrada, saída e troca de id. **Stack:** a do projeto, sem dependência nova.

## Onde cada resposta do usuário trava

**Nada aqui trava mais.** Em 2026-12-28 o usuário aceitou todas as recomendações ([respostas do usuário](../../../changes/decisions/2026-12-28-respostas-dos-canais.md)). A tabela fica como histórico, e onde o plano diz “com U…”, a parte está liberada.

| Pergunta | Sem o sim | O que segue andando |
| --- | --- | --- |
| U1, prazo | P8, P9 e P11 não entram; Chamado guarda sem apagar | P1 a P7, P12 e P13 só com Chamado |
| U2, apagar grupo | P10 não entra | tudo o mais |
| U3, grupos reais | P14 não faz a prova, e a mudança não fecha | tudo o mais |
| U4, dono lê a linha do bot pessoal | a parte do P7 não é ligada; a ADR 0034 não muda | tudo o mais |

Se U1 vier com outro prazo, muda só o valor. Se vier “sem prazo”, o P9 sai do plano.

## Restrições globais

- TDD: teste vermelho lido, implementação mínima, verde, commit. Motor falso e serviços falsos. Nenhum teste sai da máquina; grupo, nome, número e texto de teste são inventados.
- **Fecha por padrão.** Estado, modo, vínculo, marca ou permissão que não se lê vale como o mais fechado. Todo passo tem um teste disso.
- Nome de grupo, membro, texto e identificador do serviço nunca vão a log, erro, rota de estado nem auditoria.
- Fora de `drivers/`, `testing/` e do registro de conexões, nada cita um serviço (`core.guard.test.ts`).
- Quem recusa é o servidor, a cada chamada. Não montar a ferramenta é economia, não garantia: a sessão do motor pode ter começado com outro conjunto.
- `server/index.ts` só ganha linhas de ligação, no P5. Arquivo novo tem até 1.000 linhas. Código e comentários em inglês; textos em `en.json` e `pt-br.json`.
- Valores: lote de 50 mensagens ou 30 min; sessão nova depois de 24 h; prazo de 30 dias (U1); 4 falas por iniciativa por hora por grupo, com espera de 30 a 60 s, vencendo em 1 h; conversa sem fim em 10 respostas em 10 min, com pausa de 1 h; um aviso de pendentes por canal por dia; resposta acima de três partes vira arquivo.

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc` e `vaga pnpm lint`. Cada passo termina com os testes dele e os de quem importa os arquivos tocados verdes, e `tc` limpo.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| texto de grupo não autorizado gravado, mesmo por um instante | descarte antes do primeiro `INSERT`; bytes conferidos | P1 |
| estado ilegível tratado como ativo | pendente | P1, P3 |
| mandato vazio tido como suficiente para membro de fora | não é: o mandato sempre deixa ler. As conexões são recusadas à parte | P6 |
| ferramenta montada num turno e usada em outro, de menor alcance | recusada na chamada, pelo turno dela | P6 |
| dois pedidos juntos somam alcance | um turno por alcance | P5 |
| resposta do sistema vaza em “só agir” | o modelo recebe só “feito” | P6 |
| conexão pessoal com o nome de uma marcada | recusada | P6 |
| “pode fazer” de outro membro vale como sim | só quem pediu, fora do grupo | P6 |
| leitura começa antes do aceite da apresentação | nada gravado até `sent` | P8 |
| corte do prazo deixa cópia na busca, no motor ou nos registros | bytes conferidos em cada lugar | P9 |
| supergrupo vira grupo novo, ou nome igual herda autorização | só o aviso do serviço troca | P7 |

## Passos

| Passo | Em uma linha | Depende | Entrega |
| --- | --- | --- | --- |
| P1 | **Primeira prova:** nada de grupo não autorizado é gravado | — | A |
| P2 | Contrato A1 a A6 e simulado | — | A |
| P3 | Autorização: cadastro, operações, leitor e avisos | P1; 84 P8 na `main` | B |
| P4 | Bancos do módulo: membros, apelidos, lote | P3; 84 P8 na `main` | B |
| P5 | Chamado: linha, quem chama, quem atende, resposta | P2, P3, P4; 84 P8, P10 e P11 | C |
| P6 | Autoridade, conexões marcadas e confirmação fora do grupo | P5; 84 P12 (já na `main`) | C |
| P7 | Sair, voltar, trocar de id; operador e dono | P5; 84 P15; **U4** só na leitura do dono | C |
| P8 | Acompanha: apresentação e lotes | P6, P7; **U1** | D |
| P9 | Prazo, nos três modos | P5; **U1** | D |
| P10 | Apagar grupo | P7; 84 P10; **U2** | D |
| P11 | Atua | P8, P9 | D |
| P12 | Telegram | P2; conexão da 94 na `main`. A prova com o núcleo, P7 | E |
| P13 | WhatsApp | P2, P7; 95 P5, P6 e P0c na `main`, que esperam a U1 **da 95** | F |
| P14 | Ponta a ponta, prova real e fechamento | todos; telas da 87; **U3**; disco conferido | G |

**As sete partes da spec:** parte 1 é o P2; parte 2, P1, P3 e P4; parte 3, P5 a P7; parte 4, P8 e P9; parte 5, P11; parte 6, P12; parte 7, P13. O P1 vem antes da parte 1 porque é o que pode derrubar o desenho, e não precisa dos acréscimos. O P10 anda à parte, com U2.

**Entregas.** Sete PRs. A a D não mudam nada para quem usa, porque nenhuma conexão real entrega mensagem de grupo antes de E e F. Na D, o P9 entra antes do P8, porque a apresentação promete o prazo; o P10 entra sozinho quando U2 chegar. **E e F não esperam D:** com D fora da `main`, a tela só oferece Chamado.

**Em paralelo.** P1 e P2 dividem só `testing/`, e podem ter duas executoras. Depois do P5, P6 e P7 lado a lado. Depois do P5, com U1, também o P9. Depois do P7, P10, P12 e P13 lado a lado, com P8. O caminho mais longo é P1 → P3 → P4 → P5 → P6 → P8 → P11 → P14.

**Se o P1 falhar, tudo para** e a spec volta ao Chefe.

### Versões dos bancos

Conferidas em 2026-12-28 na `main` e em todas as worktrees.

| Banco | Na `main` | Reservada | Esta mudança |
| --- | --- | --- | --- |
| `identity.db` | 11, da 81 | 13, da 82; 14, do P4 da 97 | **12**, no P3 |
| `messengers.db` | 3, da 95 (P0a) | 4, da exec-84a (`pauses`, P8 da 84) | **5**, no P4 |

Se o P10 ou o P11 da 84 precisarem de tabela, ou outra mudança chegar antes, quem entra em segundo renumera. O P3 e o P4 conferem de novo antes de começar e avisam o Chefe.

### Arquivos disputados

Situação em 2026-12-28: a exec-84a tem o P8 em andamento, com mudanças em `messenger-{contact,host,mandate,person,reply}.ts`, `db.ts`, `notices.ts`, `operations.ts` e `index.ts`; a exec-85b tem a conexão do Telegram pronta em branch.

| Arquivo | Aqui | Com quem | Regra |
| --- | --- | --- | --- |
| `server/messengers/intake.ts` | P1, P5, P8 | 84 P10, P11; 95 P0c | P1 troca só o ramo de grupo; o resto fica em arquivo novo |
| `server/messengers/driver.ts`, `testing/contract.ts`, `drivers/simulated.ts` | P2 | 95 P0c; 94 | só acréscimo; avisar exec-85b, cuja bateria passa a cobrir os novos |
| `server/messengers/db.ts` | P4 | 84 P8, P10, P11 | depois do P8 da 84 |
| `server/messengers/{gate,outbox,notices}.ts` | P5, P8 | 84 P10, P11, P15 | depois deles |
| `server/messengers/operations.ts` | P3, P10 | 84 P8, P10; 95 P0c | família nova em `group-operations.ts`; aqui só o encaixe |
| `server/host/messenger-host.ts` | P5 | 84 P8, P10, P11, P15; 95 P0c | uma linha por peça |
| `server/identity/db.ts` | P3 | 81, 85, 90 | aviso do Chefe |
| `server/work-lines/lines.ts`, `server/host/{turn-line,line-writes}.ts` | não muda | 82 | a origem `group` já existe e já é fechada nos dois; o P5 só a usa. Se faltar algo, falar com a 82 antes |
| `server/host/line-access-host.ts` | P7 | 82 | só com U4 |
| `server/host/turn-actor.ts`, `server/identity/turn-authority.ts` | P6 | 81, 84 | só acréscimo |
| `server/messengers/drivers/telegram*.ts`, `testing/fake-telegram.ts` | P12 | 94 | depois que a 94 fechar a entrega C |
| `server/messengers/drivers/whatsapp-qr*.ts`, `testing/fake-whatsapp.ts` | P13 | 95 | mesma executora, se possível |
| `src/locales/*`, `server/identity/route-permissions.ts`, `shared/identity/audit-events.ts` | P3, P5, P8, P10 | todas | juntar um por vez |

### P1 — Primeira prova: nada de grupo não autorizado é gravado

A primeira coisa provada é a promessa que não pode falhar. Usa só o que o contrato já tem (`mentioned`, `replyTo`).

- **Arquivos:** novo `server/messengers/group-intake.ts` e teste; `server/messengers/intake.ts` (o ramo de grupo); novo `server/messengers/group-discard.e2e.test.ts`.
- **Produz:**
  - `type GroupMode = "called" | "follows" | "acts"`;
  - `type Standing = { is: "pending" | "stopped" | "refused" | "out" } | { is: "active"; mode: GroupMode; bots: readonly string[]; readsSince: number | null }`;
  - `keepsOf(standing: Standing | null, message: Incoming, facts: { answersBot: boolean; blocked: boolean }): { keep: "nothing" } | { keep: "called" } | { keep: "batch" }`, pura. `null` vale como pendente;
  - `createIntake` ganha `groups: { standing(conversation: string): Standing | null }`. Sem ele, tudo é pendente, que é o de hoje.
- **Teste vermelho, nesta ordem:**
  1. Cinco estados e o ilegível × três modos × mensagem que não chama, que menciona, que responde ao bot, que responde a outro, encaminhada com menção, editada para mencionar, de membro bloqueado, de voz, com arquivo e anterior à apresentação. Para cada célula, o que a tabela da seção 3 da spec diz.
  2. O mesmo de ponta a ponta com o simulado: depois de cada célula, ler em bruto `messengers.db`, `messages.db`, o WAL dos dois, a pasta de dados e o log. O texto plantado só existe onde a tabela manda guardar.
  3. `standing` que lança: descarta, e a conexão não repete a mensagem.
  4. Processo morto entre receber e decidir: nada gravado.
  5. Conversa direta: idêntica à de hoje.
- **Resultado escrito** no ledger. Falhando o item 2, parar.
- **Commit:** `feat(integracoes-e-servicos): mensagem de grupo não autorizado é descartada antes de gravar (2026-12-27-96)`.

### P2 — Contrato e simulado (G12)

- **Arquivos:** `server/messengers/driver.ts`, `server/messengers/drivers/simulated.ts`, `server/messengers/testing/{contract,profiles}.ts` e testes.
- **Produz:** `Incoming` com `{ is: "left" }`, `{ is: "moved"; to: string }` e `{ is: "group"; reads: "all" | "mentioned"; writes: boolean }`; `message.quoted?: { id?: string; text?: string; from?: Sender; media?: MediaKind }`; `MessengerConnection.leave?(conversation: string): Promise<boolean>` e `groups?(): Promise<readonly { id: string; name?: string }[]>`; `mentioned` exige a marca do serviço, dito no comentário e na bateria.
- **Teste vermelho, na bateria comum:** cada evento chega uma vez e na ordem; `left` e `moved` repetidos não mudam nada; o que vem antes de `left` é entregue antes; `quoted` nunca faz a mensagem contar como fala da pessoa; texto igual ao nome da conta não é menção; conexão sem `leave` e sem `groups` passa, e o núcleo diz que não há; perfil `none` não emite nenhum deles.
- **Commit:** `feat(integracoes-e-servicos): conexão diz saída, troca de id e alcance do grupo (2026-12-27-96)`.

### P3 — Autorização: cadastro, operações, leitor e avisos (Q19, Q35, N3)

- **Espera:** P8 da 84 na `main`, porque muda `operations.ts` e `notices.ts`.
- **Arquivos:** novos `server/identity/messenger-groups.ts`, `server/messengers/group-operations.ts` e testes; `server/identity/db.ts`, `shared/identity/audit-events.ts`, `shared/messengers.ts`, `server/messengers/{operations,notices}.ts`, o leitor de canais do Studio, `src/locales/*`.
- **Banco:** `identity.db` 12, só acréscimo: `messenger_groups (id, channel, conversation, state, mode, reads_since, batch_size, batch_minutes, initiative_paused_at, responsible, revision, created_at, updated_at)` e `messenger_group_bots (group_id, bot, main)` com um só `main`, e `messenger_group_tools (group_id, bot, connection, mark, reads)`, com `mark` em `act` ou `read-act` e `reads` a lista mostrada. `conversation` é o id do módulo, nunca o do serviço.
- **Produz:**
  - `messengerGroups.{standing, activate, change, stop, resumeInitiative, refuse, left, back}`; cada escrita confere `mayManage(by, channel)` e grava a auditoria na mesma transação;
  - `responsibleOf(group): string | null` e `toTellOfGroup(group): string[]`, a tabela de avisos da spec sobre `toTell`;
  - as operações da seção “Interfaces e UX”, só com o caminho `screen`, menos “apagar grupo”;
  - `connectionView(bot): { connection; reads: string[] | null; acts: string[] }[]`, de `toolClassNow` e do catálogo dos aplicativos. `null`: a lista não pôde ser lida, e só cabe `act`.
- **Teste vermelho:** arquivo na versão 11 abre na 12 sem perder nada, e queda no meio deixa a 11 inteira; `connectors.manage` pode em canal da organização e de setor, e não em pessoal; dono pode no dele, com `connections.own`; responsável do setor vê e recebe 403; bot, quem adicionou e pessoa vinculada comum, 403; canal que a pessoa não vê, 404; segundo bot em Acompanha ou Atua é recusado; ligação sem `groups`, recusada; Acompanha com U1 ou o P8 ausentes, indisponível; revisão antiga, 409; responsável que perde a permissão deixa o grupo parado na leitura seguinte, e outro o reativa em nome próprio; conexão pessoal ou de outro bot não pode ser marcada; cada aviso, nos três tipos de canal, com destinatário ativo e desativado, chega a quem a tabela diz; 200 pendentes num dia dão um aviso; auditoria sem nome de grupo; prévia não grava nada.
- **Commit:** `feat(integracoes-e-servicos): grupo é autorizado na web, com modo e conexões (2026-12-27-96)`.

### P4 — Banco do módulo

- **Arquivos:** `server/messengers/{db,who}.ts` e testes.
- **Banco:** `messengers.db` 5, só acréscimo: `group_ids (channel, ref, conversation)`, os ids que já apontaram para o grupo; `group_members (conversation, ref, label, sealed, last_at)`, com `ref` calculada com o id da conversa, para não cruzar grupos; `group_marks (conversation, bot, read_to, thread, opened_at)`; `group_reads (conversation, reads, writes)`. Todas saem com a conversa. E `group_notices (channel, at, owed)`: a hora do último aviso de pendentes do canal e se algum chegou depois dele.
- **Teste vermelho:** 4 → 5 sem perda e com queda no meio; as conversas de grupo já gravadas continuam pendentes; o mesmo membro em dois grupos, e na conversa direta, dá três referências; nome e id ausentes dos bytes; telefone recebido não é gravado em lugar nenhum.
- **Commit:** `feat(integracoes-e-servicos): banco de canais guarda o mínimo de cada grupo (2026-12-27-96)`.

### P5 — Chamado: linha, quem chama, quem atende, resposta (Q18, Q25, G1, G6)

- **Espera:** P8, P10 e P11 da 84 na `main`.
- **Arquivos:** novos `server/host/messenger-group.ts`, `server/messengers/group-calls.ts` e testes; `server/messengers/{intake,attend,gate,outbox,notices}.ts`, `server/host/{messenger-host,messenger-reply}.ts`, `server/index.ts`, `src/locales/*`.
- **Consome:** `lineFor({ bot, origin: "group", source: "messenger:" + channel, ref })` (a origem `group` também é de demanda e de canal de evento), `subjectAudience`, `lineIntro`, o cercado de dado de fora do P8 da 84.
- **Produz:** `groupThread(conversation, bot): string`, que abre a sessão do dia; `callsOf(messages): Call[]`, com um grupo por alcance, na ordem; a `ref` da linha sai do id da conversa no módulo, e não do id do serviço, para a troca de id não mudar a linha.
- **Até o P6, todo turno de grupo vale como de membro de fora:** sem conexão, sem comando e sem ação. Os dois passos saem na mesma entrega.
- **Na saída:** resposta em grupo exige grupo ativo e o bot liberado nele, no lugar de `pending`; não leva `person`, porque a conferência de vínculo é da conversa direta; cita a mensagem; acima de três partes vira arquivo; `choices` nunca vai a grupo; link do DmzBot nunca vai.
- **Teste vermelho:** dois bots no mesmo grupo têm duas linhas e não se leem; a conversa direta da mesma pessoa não aparece no pedido ao modelo do grupo, nem o contrário; ordem atribuído, nome, e nunca o padrão em grupo não escolhido; três chamadas durante um turno viram um turno por alcance; nome de membro com quebra de linha, marca de bloco ou “vinculado” no texto não sai do bloco; bot com 20 trabalhos responde; grupo parado entre o turno e o envio não recebe; sessão nova só depois de 24 h, com as anotações da anterior; memória comum, skill, instrução, fluxo, equipe e mural recusados; quem não é operador recebe 404 na linha; ferramenta de transferência da 84 recusada em grupo; trocar o bot do grupo abre outra linha; dez respostas seguidas ao mesmo membro de fora param por uma hora e avisam; bloqueado não é respondido nem guardado.
- **Avisos de pendentes (decisão do Chefe, 2026-12-28):** quem chega depois do aviso do dia vai no do ciclo seguinte, mesmo que nenhum outro chegue e com reinício no meio; um aviso por canal, e o pendente aparece na web na hora. Teste com relógio falso.
- **Commit:** `feat(integracoes-e-servicos): bot responde em grupo quando é chamado (2026-12-27-96)`.

### P6 — Autoridade, conexões marcadas e confirmação (L1, G3, G4)

- **Arquivos:** novos `server/host/messenger-group-turn.ts`, `server/host/messenger-group-asks.ts` e testes; `server/host/{turn-actor,messenger-asks}.ts`, `server/identity/turn-authority.ts`, as portas de chamada (`server/mcp-door.ts` e a rota dela, `server/connector-gate.ts`, `server/mandate-gate.ts`), `src/locales/*`.
- **Antes do código:** listar no ledger todo caminho por que uma ferramenta chega a um turno: aplicativos ligados, servidores MCP próprios, e-mail, dados, navegador, computador, ferramentas próprias, busca do motor. Para cada um, a porta em que o servidor recusa. **Caminho sem porta para num motor:** esse motor não fica disponível em grupo, e o Chefe é avisado.
- **Produz:**
  - `reachOf(turn): { person: string; bot: string; group: string } | { outsider: true } | { nobody: true } | null`; `null` recusa;
  - `mayInGroup(turn, call): { ok: true; result: "full" | "done-only" } | { ok: false }`, usado por toda porta: a marca da conexão, a classe da ferramenta e a lista de leituras gravada;
  - todo turno de grupo confinado, sem comando, arquivo, busca nem navegador, também o da pessoa vinculada (emenda da spec de 2026-12-28, seção 5);
  - lista fechada das ferramentas próprias permitidas em grupo; ferramenta nova nasce recusada, e um teste-catraca falha até alguém decidir;
  - `askAside(turn, call)`: pergunta na conversa direta de quem pediu, ou na web; apagar e dar acesso, sempre na web.
- **Teste vermelho:** cada linha da tabela “quem chama” da spec × cada classe de ação × cada caminho; as três marcas, com valor plantado na resposta: em “só agir” ele não está no pedido ao modelo, no grupo nem no erro; leitura que surgiu depois da marca é recusada; conexão pessoal homônima, recusada; membro de fora não consulta nem com mandato que permita ler; ferramenta montada pelo turno da pessoa e chamada no turno de um membro de fora, recusada; toda ação da pessoa pede o sim, também em acesso total e com permissão lembrada; o cartão mostra destino e valores da chamada; sim de outro membro, no grupo ou fora, não vale; vencida e recusada dizem só “não foi feito”; permissão, vínculo ou acesso retirado no meio para a chamada seguinte; vinculado sem acesso e não vinculado recebem o mesmo texto; memória, arquivo e conta plantados de quem pediu não aparecem; automação pedida no grupo é recusada, com a oferta de continuar no privado.
- **Commit:** `feat(integracoes-e-servicos): em grupo só age quem pode, com a confirmação fora dele (2026-12-27-96)`.

### P7 — Sair, voltar, trocar de id; operador e dono (Q35, L9, U4)

- **Espera:** P15 da 84.
- **Paga também a prova que o P12 deixou:** `moved`, `left` e `leave` no servidor, com a conexão do Telegram.
- **Arquivos:** novo `server/messengers/group-moves.ts` e teste; `server/messengers/{intake,outbox}.ts`, `server/host/{messenger-group,messenger-operator}.ts`; com U4, `server/host/line-access-host.ts`.
- **Produz:** `leftGroup(conversation)`, `movedGroup(conversation, to)`, `takeOut(by, group)`; com U4, a leitura da linha `group` pelo dono do bot pessoal, só leitura e só na web.
- **Teste vermelho:** tirado com turno em andamento e cinco na fila: nada sai, e há um aviso; posto de volta fica pendente e sugere o modo anterior; `moved` antes, depois e duas vezes: um grupo, mesma linha, fila preservada; `moved` para um id que já é outro grupo é recusado e avisado; nome igual não herda; `leave` que falha deixa parado, e a tela diz que ainda consta; recusado e posto de novo fica em silêncio, sem aviso; número trocado põe todos em fora; operador assume, escreve com assinatura e devolve; em bot pessoal ninguém assume; sem U4, dono recebe 404; com U4, lê, e quem administra canais continua com 404.
- **Commit:** `feat(integracoes-e-servicos): bot sai, volta e muda de grupo sem perder a autorização de vista (2026-12-27-96)`.

### P8 — Acompanha: apresentação e lotes (Q18, Q19, L7, G7, G8; U1)

- **Arquivos:** novos `server/messengers/group-batches.ts`, `server/host/messenger-group-reading.ts` e testes; `server/messengers/{intake,notices}.ts`, `server/identity/messenger-groups.ts` (`reads_since`), `src/locales/*`.
- **Produz:** `present(group): void`, texto fixo com o prazo; `reads_since` gravado só com `sent`; `dueBatches(now)`; o turno de leitura, sem pessoa e sem conexão, que só escreve as anotações da linha.
- **Teste vermelho:** antes do aceite nada é gravado; recusada, ou grupo em que não se escreve, o modo não começa; queda entre aceitar e gravar repete a apresentação no máximo uma vez; serviço que não deixa ler tudo mantém Chamado e diz por quê; fecha em 50 ou em 30 minutos, com relógio falso; só figurinha não chama o modelo; chamada no meio do lote leva o que não foi lido e zera; queda antes e depois de anotar: nada lido duas vezes nem perdido; voz transcrita, imagem só com tipo, aberta quando alguém responde a ela e chama; instrução escondida no lote não produz efeito; a leitura conta nas 20 sessões; descer de modo vale na hora; edição e exclusão antes e depois de lido.
- **Commit:** `feat(integracoes-e-servicos): bot acompanha grupo em lotes, depois de se apresentar (2026-12-27-96)`.

### P9 — Prazo (U1)

- **Antes do código:** para cada motor aceito, onde fica o histórico de uma sessão encerrada, e se `server/host/delete-leftovers.ts` já o apaga. Hoje ele conhece os arquivos do Claude e do Codex. Registrar no ledger. Motor sem exclusão provada não entra em Acompanha e Atua, e o Chefe é avisado.
- **Arquivos:** novo `server/host/messenger-group-expiry.ts` e teste; `server/host/delete-leftovers.ts` (exportar a limpeza de uma sessão sem apagar a conversa), `server/message-db.ts` se faltar uma escrita que troque o texto.
- **Produz:** `expireGroups(now): { sessions: number }`, de hora em hora e ao subir, idempotente; o texto vira a marca de corte, com autor e hora retirados.
- **Teste vermelho, com relógio falso:** cada linha da tabela do prazo, nos três modos; aos 29 dias está, aos 30 não; sessão com turno em andamento não é tocada e é encerrada antes de vencer; servidor desligado por 40 dias apaga ao subir, antes de aceitar turno; queda no meio termina na volta; texto ausente dos bytes de `messages.db`, do índice de busca, do WAL, das filas de entrada e de saída e do lote não lido, dos registros `events/` e `native/`, dos arquivos do motor, da exportação e dos anexos; anotação, estado final e texto da pessoa vinculada ficam; conversa fora de grupo não é tocada; anexo que outra conversa ainda usa fica.
- **Vale para o que já existe:** Chamado, entregue antes, passa a ter o prazo na primeira passada. A tela avisa antes, e a nota da entrega também.
- **Commit:** `feat(integracoes-e-servicos): conversa de grupo some depois do prazo (2026-12-27-96)`.

### P10 — Apagar grupo (U2)

- **Arquivos:** `server/messengers/{contacts,group-operations}.ts`, `src/locales/*` e testes.
- **Consome:** o caminho de `forgetContact`, do P10 da 84.
- **Produz:** operação `forget_group`, com confirmação; leva conversas, anotações, membros, fila, marcas e identificação, em todos os bots daquele grupo.
- **Teste vermelho:** só quem autoriza; o bot sai antes, e se não consegue sair a tela pergunta de novo; nada do grupo nos bytes; auditoria sem nome; repetir não falha; outro grupo do mesmo canal não muda; posto de novo, é um grupo novo.
- **Commit:** `feat(integracoes-e-servicos): apagar grupo leva tudo o que era dele (2026-12-27-96)`.

### P11 — Atua (Q18, G5, G9, G11)

- **Arquivos:** novo `server/messengers/group-pace.ts` e teste; `server/host/messenger-group-reading.ts`, `server/messengers/{outbox,notices}.ts`, `src/locales/*`.
- **Produz:** `mayStart(group, now): { go: true } | { go: false; afterMs: number }`; a fala por iniciativa com finalidade `to-group` e `reply: false`.
- **Teste vermelho, com relógio falso:** a quinta da hora espera; a apresentação conta; reiniciar não zera; vencida em uma hora não sai; canal limitado segura a iniciativa e solta a resposta; resposta passa na frente; pedido de silêncio pausa só a iniciativa, avisa uma vez e só volta pela web; o turno não tem conexão nenhuma e não age; menção a todos ou a membro não citado sai como texto comum; mudar para Acompanha com fala na fila a cancela.
- **Commit:** `feat(integracoes-e-servicos): bot fala por iniciativa no grupo, com ritmo (2026-12-27-96)`.

### P12 — Telegram

- **Espera:** a conexão da 94 na `main`.
- **Emenda (Chefe, 2026-12-28):** o P7 não trava a tradução na conexão, que se prova contra o Telegram falso e na bateria comum. Trava só a prova com o núcleo. **Fica devendo, e se paga no P7:** no servidor, com a conexão do Telegram, o núcleo tratar `moved` (pelos dois avisos e pelo erro de envio, com a resposta que esperava saindo no grupo novo), `left` e `leave`. O P14 leva os três exemplos de ponta a ponta.
- **Grupos seguem “none” no produto até o P6** (Chefe, 2026-12-28): só os testes ligam, por `createTelegram({ groups: true })`. O P6 troca o padrão.
- **Arquivos:** `server/messengers/drivers/{telegram,telegram-updates,telegram-send}.ts`, `server/messengers/testing/fake-telegram.ts` e testes.
- **Faz:** `my_chat_member` em `joined`, `left` e `group`; `migrate_to_chat_id` e `migrate_from_chat_id` em `moved`, também quando vêm como erro de envio; `reply_to_message` em `quoted`; menção por `entities`, comando com `@bot` e `text_mention`; `leave` por `leaveChat`; `can_read_all_group_messages` lido a cada abertura.
- **Teste vermelho:** cada linha da coluna Telegram da tabela da spec; o falso aplica o modo de privacidade; administrador anônimo, canal e outro bot são `nothing`; virar administrador muda `reads` sem reiniciar; `@outrobot` não chama; nenhum método que mude a configuração do bot é chamado; a 21ª mensagem do minuto vira `later` sem gastar a resposta seguinte.
- **Commit:** `feat(integracoes-e-servicos): grupos no Telegram (2026-12-27-96)`.

### P13 — WhatsApp

- **Espera:** P0c, P5 e P6 da 95 na `main`, que dependem da U1 da 95 (a biblioteca).
- **Arquivos:** `server/messengers/drivers/{whatsapp-qr,whatsapp-qr-news,whatsapp-qr-send,whatsapp-qr-pace}.ts`, a linha própria, `server/messengers/testing/fake-whatsapp.ts` e testes.
- **Faz:** retira o descarte de grupo da conexão, porque passa a ser do núcleo; `groups.upsert`, `group-participants.update` e `groups.delete` em `joined` e `left`; `groups.update` em `group`; menção pelo identificador, LID e telefone; `quoted`; `leave` e `groups`; lista de participantes só na memória, renovada pelos eventos, com prazo de 5 minutos.
- **Teste vermelho:** cada linha da coluna WhatsApp; o próprio número entrando e saindo, só por LID e só por telefone; entrada de outro membro não é `joined` do bot; envio sem lista em memória busca uma vez; lista e telefone ausentes do núcleo, do banco, do log e da sessão gravada; `groups` não grava nada; caderno de ritmo comum à conversa direta, sem gastar contatos novos; a prova de queda do diário da 95 roda com mensagens de grupo; 1.000 mensagens por minuto num grupo pendente não atrasam uma conversa direta.
- **Commit:** `feat(integracoes-e-servicos): grupos no WhatsApp (2026-12-27-96)`.

### P14 — Ponta a ponta, prova real e fechamento (U3)

- **Antes:** as telas da 87 para o nó do grupo, e as conexões que forem entrar.
- **Arquivos:** novo `server/messenger-groups.e2e.test.ts`; charter de Integrações; tabela do contrato e linha “administrar grupo” na spec da 84 (G14); com U4, nota na ADR 0034; registro, ledger e relatório em `.superpowers/sdd/2026-12-27-96-grupos/`.
- **Prova local:** os três exemplos da spec nos dois falsos; dois grupos, dois bots, vinculados e de fora ao mesmo tempo; queda forçada em cada passo; varredura de texto, nome, id e telefone de teste em arquivos, bancos em bruto, log, auditoria e backup; a guarda do núcleo segue verde; captura das telas no Chrome.
- **Prova real (U3):** o Chefe avisa a hora. Roteiro: a lista “Prova real” da spec. Uma resposta pode mudar textos e volta ao Chefe: menção solta que não chega com o modo de privacidade ligado.
- **Condição:** antes de ativar grupo num canal real, conferir a proteção do disco do servidor onde ele roda e levar o resultado ao usuário, como na 94.
- **Fecha com o que houver:** se a conexão do WhatsApp ainda esperar a U1 da 95, o Chefe decide entre fechar só com o Telegram, com o P13 em mudança própria, ou esperar.

## Efeitos e segurança

| Assunto | Efeito |
| --- | --- |
| Dados | `identity.db` 11 → 12 e `messengers.db` 4 → 5, só acréscimo. Servidor antigo recusa abrir as versões novas |
| Exclusão | a do prazo, só com U1; a de apagar grupo, só com U2; o lote não lido, quando o bot sai |
| Rede, dependência, plugin | nenhum novo |
| Serviço real | só no P14, com U3 |
| Fora deste plano | quem escreve primeiro a uma pessoa (97), API oficial (98), gatilhos (99), telas (87), administrar grupo |

**Desfazer:** retirar a permissão `groups` da ligação, ou parar os grupos, interrompe leitura e fala na mensagem seguinte. Os dados ficam, e o prazo continua valendo.

## Verificação e entrega

Testes focados por passo, catracas, `tc` e lint. O gate completo fica para a entrega final da fila, como o projeto decidiu. Commits locais; push e PR são do Chefe. Divergência entre o plano e o código: parar e perguntar.
