# Plano — Canais C1: núcleo do módulo de canais (2026-12-27-84)

**Aprovado pelo Chefe em 2026-12-27, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).** As duas reservas da aprovação, D8 (“apagar contato”) e D9 (`ffmpeg`), foram respondidas no mesmo dia, como a spec registra; nenhum passo segue bloqueado por elas.

[Spec](../specs/2026-12-27-nucleo-do-modulo-de-canais.md) · [ADR 0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md), aceita · [registro](../../../changes/registro/2026-12-27-84.md). Segue as decisões D1 a D9 da spec.

**Objetivo:** cadastrar canais, ligá-los a bots, vincular pessoas e conversar por eles, com uma entrada e uma saída únicas.

**Arquitetura:** `server/messengers/` tem o núcleo e as conexões; `server/host/messenger-*.ts` o liga a turnos, linhas e cartões; `server/identity/messengers.ts` guarda o que dá acesso. **Stack:** a do projeto; nenhum pacote npm novo; `ffmpeg` na imagem do servidor (D9).

## Restrições globais

- TDD: teste vermelho lido, implementação mínima, verde, commit. Motor falso e canal simulado; nenhum serviço real.
- `server/index.ts` não cresce: quem o toca extrai pelo menos o que acrescenta. Arquivo novo tem até 1.000 linhas.
- Código e comentários em inglês; documentos em PT-BR; textos em `en.json` e `pt-br.json`.
- O núcleo não compara o tipo do canal nem usa palavra de um processo de negócio; testes de guarda varrem `server/messengers/`. O nome WAHA não aparece no código nem nos textos (Q15).
- Nenhuma ferramenta de bot lê ou muda configuração de canal (N3).
- Segredo, identificador, telefone e nome de contato nunca em log, auditoria, erro ou endereço.
- Não tocar em agentes externos nem em `server/event-channels/`.
- Valores: 6 dígitos, 10 minutos, 5 tentativas por remetente e 30 por canal; convite de 72 horas; id de repetida por 30 dias; 6 tentativas de envio; queda avisada em 10 minutos; junção acima de 20 mensagens por minuto; resumo de 1.200 bytes; ferramenta `messenger` com 700 bytes.

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc` e `vaga pnpm lint`. Cada passo termina com os testes dele e os de quem importa os arquivos tocados verdes, e `tc` limpo. Commits `feat(integracoes-e-servicos): … (2026-12-27-84)`.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| servidor cai depois de gravar e antes de abrir o turno | a mensagem é entregue uma vez ao voltar | P5, P7 |
| servidor cai entre enviar e saber que enviou | resposta repete no máximo uma vez; mensagem iniciada não repete | P6 |
| permissão retirada com a resposta na fila | não sai, e a web diz por quê | P6 |
| estranho adivinha um código de 6 dígitos | nada se vincula sem a pessoa confirmar na web | P4 |
| pessoa desativada escreve | é desconhecida já nessa mensagem | P5 |
| duas mensagens do mesmo contato chegam juntas | uma linha, um dono, na ordem | P5, P8 |
| bot chama uma operação de canal | `wrong-path`, em qualquer turno | P14 |

## Passos

Marcas de arquivo disputado: **IDX** `server/index.ts`; **RP** permissões de rota; **LOC** `src/locales/*`; **AG** catálogo de ferramentas e goldens; **DB** `server/identity/db.ts`; **IMG** `Dockerfile`.

| Passo | Em uma linha | Depende | Marcas |
| --- | --- | --- | --- |
| P1 | Contrato da conexão e canal simulado | — | — |
| P2 | Banco e selo do módulo | — | — |
| P3 | Cadastro, ligações, permissões e política | aviso do Chefe sobre a versão do banco | DB |
| P4 | Vínculo da pessoa | P2, P3 | RP LOC |
| P5 | Entrada: gravar, ordenar, quem é, quem atende | P1, P2, P3 | — |
| P6 | Saída única, conversão e assinatura | P1, P2, P3 | LOC |
| P7 | Conversa da pessoa, de ponta a ponta | P4, P5, P6; 82 até o P9 | IDX |
| P7-A | Automação com texto não confirmado | P7 | IDX RP LOC |
| P8 | Contato externo | P7-A | LOC |
| P9 | Mídia e voz | P7 | IMG |
| P10 | Bloqueio; apagar contato | P8 | LOC |
| P11 | Transferência e ferramenta `messenger` | P8 | AG RP |
| P12 | Uma pergunta por vez | P7 | IDX LOC |
| P13 | Supervisor: estado, queda e pareamento | P1, P2, P3 | LOC |
| P14 | Operações, leitor do Studio e rotas | P3, P13; 85 até a F10 | RP LOC |
| P15 | O operador responde pelo canal | P8; 82 até o P8 | RP |
| P16 | Provas, capacidade e documentos | todos | — |

**Em paralelo.** P1 e P2 começam já, sem esperar a 82 nem a 85, e não dividem arquivo. Depois do P3, P4, P5, P6 e P13 correm lado a lado; só P4, P6 e P13 tocam os catálogos, e juntam um por vez. Depois do P7, P8, P9 e P12; depois do P8, P10, P11 e P15. O P14 anda ao lado do P7 em diante. Quem toca IDX, RP, LOC ou AG junta uma por vez. O caminho mais longo é P2 → P3 → P5 → P7 → P8 → P11 → P16.

**Com as outras mudanças.** A 82 toca `server/index.ts`, `server/host/event-channel-*.ts` e o catálogo; a 85, `server/studio/` e as permissões de rota. O DB segue a ordem 82, F9 da 85 e depois este P3, com o aviso do Chefe.

### P1 — Contrato da conexão e canal simulado (Q15, Q29, L10)

- **Arquivos:** novos `server/messengers/{driver,registry,abilities}.ts`, `server/messengers/drivers/simulated.ts`, `server/messengers/testing/contract.ts` e testes.
- **Produz:** os tipos da spec (`MessengerDriver`, `MessengerAbilities`, `DriverContext`, `MessengerConnection`, `Incoming`, `Outgoing`, `Sent`); `Outgoing = { conversation: string; id: string; reply: boolean; replyTo?: string; text?: string; media?: OutMedia; choices?: string[] }`; `driverOf(kind): MessengerDriver | null`; `permissionGaps(can: MessengerAbilities): Partial<Record<MessengerPermission, GapReason>>`; `messengerContract(name, make)`, a bateria que as 94, 95 e 98 vão reusar.
- **Teste vermelho:** a bateria roda no simulado com três perfis de capacidade, os da tabela da spec: `receive` só resolve depois de gravado, e uma falha ao gravar não avança o `cursor`; `close` encerra sem envio pendente; `later`, `refused` e `unknown` saem quando pedidos; mídia acima do limite é recusada sem baixar tudo; conexão que não declara uma capacidade é recusada pelo registro; a guarda acha comparação de tipo fora de `drivers/`.

### P2 — Banco e selo do módulo

- **Arquivos:** novos `server/messengers/{db,seal}.ts` e testes; `server/bot-box/brokered-spawn.ts` (`PROTECTED_SERVER_FILES`), `server/doctor/checks/secret-modes.ts` (`SECRET_FILES`). `deploy/backup.sh` já copia todo `*.db`.
- **Produz:** `openMessengers(dataDir): MessengerDb`, com `messengers.db` (0600, WAL, `secure_delete`, STRICT) e as tabelas `contacts`, `conversations`, `inbox`, `outbox`, `asks`, `blocks`, `secrets` e `cursors`; `seal(purpose, bound, value)`, `open(…)` e `refOf(space, id): string`, HMAC em base64url de 43 caracteres, o formato que `lineFor` aceita.
- **Teste vermelho:** nenhum valor de teste (id, telefone, nome, token, texto) aparece nos bytes do banco, do WAL ou do nome de arquivo; valor selado para uma linha não abre em outra; o mesmo id em dois espaços dá referências diferentes; arquivo ilegível, sem a chave ou de versão mais nova lança erro com o motivo e não é recriado; a caixa dos bots não vê os dois arquivos.

### P3 — Cadastro, ligações, permissões e política (Q2, Q24 a Q27, Q34, Q40, Q41)

- **Arquivos:** novos `shared/messengers.ts`, `server/identity/messengers.ts` e testes; `server/identity/db.ts` (próxima versão livre), `shared/identity/audit-events.ts`.
- **Produz:** tabelas `messenger_channels`, `messenger_links`, `messenger_people`, `messenger_codes` e `person_email_proofs`; chave `messengers.personal` em `settings`; e:
  - `MESSENGER_PERMISSIONS = ["reply-direct", "start-user", "write-contact", "groups", "media", "manage-group"]`; `presetOf(permissions): PresetId | null`;
  - `type Place = { at: "company" } | { at: "unit"; id: string } | { at: "bot"; id: string }`; `type LinkTarget = { bot: string } | { own: true }`;
  - `messengers.{add, change, remove, link, changeLink, unlink, setPolicy}(by, …)`, `channel(id)`, `linksOf(channel)`, `linkFor(channel, bot, person?)`, `mayManage(person, channel)`, `maySee(person, channel)`.
- **Teste vermelho:** ligação nasce só com `reply-direct` e recusando desconhecidos; canal pessoal nasce ligado ao bot do dono com tudo menos `manage-group`, e recusa bot de outra pessoa; `own` resolve o bot de quem escreve e nunca o de outra; canal sem bot padrão é recusado, e desligar o padrão exige outro; o tipo não muda; aceitar desconhecidos sem mandato é recusado; responsável vê e não muda; política “proibir” desliga e não apaga os canais pessoais; bot apagado leva as ligações; cada escrita tem auditoria na mesma transação, sem telefone nem identificador; duas mudanças sobre a mesma revisão, a segunda recebe 409.

### P4 — Vínculo da pessoa (Q9, Q31, I3, ST Q16)

- **Arquivos:** novos `server/identity/messenger-people.ts`, `server/messengers/invites.ts`, `server/routes/my-messengers.ts` e testes; `server/identity/{onboarding,sign-in,challenges,mail,route-permissions}.ts`, `src/locales/*`.
- **Consome:** `refOf`, `messenger_people`, `messenger_codes`, a fila de e-mail.
- **Produz:** `startCode(person, channel): { code; link; until }`, `offerCode(channel, sender, text): Offer`, `confirmCode(person, codeId)`, `invite(by, person, channel, bot?)`, `acceptInvite(channel, sender, token)`, `bindByHand(by, contact, person)`, `unbind(by, id)`, `personOf(space, ref): string | null`, `emailProven(person): boolean`; as rotas `/api/me/messengers`.
- **Teste vermelho:** código certo não vincula antes do sim na web; quem confirma vê o nome de quem enviou; sexta tentativa do remetente e trigésima primeira do canal são recusadas; código vencido, usado ou de outro canal não serve; token de convite vale uma vez e prende também a conversa ao bot do convite; identificador já vinculado a outra pessoa é recusado sem dizer a quem; o mesmo identificador em dois canais do mesmo espaço dá a mesma pessoa; convite de conta entregue à mão não prova o e-mail, e o vínculo pede o código por e-mail; pessoa desativada responde `null`; vínculo à mão avisa a pessoa; código e token não aparecem em log.
- **Emenda de 2026-12-27**, aprovada pelo Chefe por delegação, num commit depois do P4: `POST …/codes` e `POST …/codes/:id/confirm` exigem a reautenticação das ações sensíveis (`messenger.link`), pelo mecanismo de `server/identity/reauth.ts`. **Teste vermelho:** sem reautenticação recente as duas respondem 401 com `reauth_required` e nada muda; bloqueio de recuperação responde 403; ver e desfazer passam. A tela que pede a senha fica com a [2026-12-27-90](../../../changes/registro/2026-12-27-90.md).

- **Emenda de 2026-12-28, convite confirmado na web.** Pergunta do Chefe: “Convite por link exige confirmação na web? Hoje, quem abre o link primeiro fica vinculado como a pessoa convidada. Recomendo sim.” Resposta do usuário, a seis perguntas apresentadas juntas, repassada pelo Chefe: “Todas recomendações.” (2026-12-28) As regras estão na spec, seção 5. Muda `acceptInvite`, que responde `invited`, e `confirmCode`, que serve também ao convite; entram `refuseCode`, `waitsForYes` e a rota `DELETE /api/me/messengers/codes/:id`. Nenhuma tabela nova. A lista `codes` de `GET /api/me/messengers` traz as pendências, com `how: "invite"`.

### P5 — Entrada (Q21, Q25, L3)

- **Arquivos:** novos `server/messengers/{intake,who,attend}.ts` e testes.
- **Consome:** `personOf`, `linkFor`, `inbox`, `conversations`.
- **Produz:** `createIntake({ db, deliver, … }).receive(channel, message)`; `whoIs(channel, sender): { person: string } | { contact: string }`; `attends(conversation, message): Attend`, com `Attend = { bot: string; link: string; by: "owner" | "named" | "default" } | { refuse: "strangers" | "no-permission" | "no-bot" }`; `type Deliver = (item: Received) => Promise<void>`.
- **Teste vermelho:** repetida é ignorada, também depois de reiniciar; queda depois de gravar entrega uma vez; mesma conversa em ordem, conversas diferentes em paralelo, e uma travada não segura as outras; ordem dono, nome, padrão; nome citado com dono não troca; dono sem ligação cai para a ordem; pessoa sem acesso ao bot vale como desconhecida; recusa sai uma vez por dia; grupo novo fica pendente e nada dele é guardado além de id e nome selados (Q35); mensagem do próprio número por outro aparelho não acorda bot; editada ou apagada antes do turno muda ou sai; a 21ª mensagem do minuto se junta e nada some; o conteúdo é apagado depois da entrega.

### P6 — Saída única, conversão e assinatura (I5, L8)

- **Arquivos:** novos `server/messengers/{outbox,gate,convert,sign,notices}.ts` e testes; `src/locales/*`.
- **Produz:** `enqueue(item: OutItem): string`, com `OutItem = { conversation; purpose: Purpose; bot?: string; person?: string; text?; files?; choices?; from?: { thread: string; message: string } }` e `Purpose = "reply" | "question" | "notice" | "notify-user" | "to-contact" | "to-group"`; `mayLeave(item): Leave`; `convert(message, can, link): Outgoing[]`; `onOutcome(listener)`, para a web mostrar o estado.
- **Teste vermelho:** cada finalidade pede a permissão dela, conferida na hora de enviar; permissão retirada, canal desligado ou bot que deixou de ser dono seguram o envio, com motivo; uma por vez em cada conversa; `later` respeita o prazo; `unknown` repete resposta uma vez e não repete aviso a usuário nem mensagem a contato; com `sameIdOnRetry`, repete com o mesmo id; seis falhas encerram; assina só com dois bots ou mais ligados; tabela 8 por 4 vira lista, e a nona linha vira arquivo; sem mídia, link; contato nunca recebe link da web; corte de texto não quebra link nem bloco; segredo no texto é retirado; uma guarda acha `send(` de conexão fora do `outbox`.

### P7 — Conversa da pessoa, de ponta a ponta (L5, I5, I7)

- **Arquivos:** novos `server/host/{messenger-host,messenger-person,messenger-reply}.ts` e testes, `server/messenger-person.e2e.test.ts`; `server/identity/turn-authority.ts`, `server/host/turn-actor.ts`, `server/turn-taint.ts` (fonte `messenger`), `server/index.ts`.
- **Consome:** `acceptDirectSend`, `mainThread`, e da 82 `lineOfThread`, `replyRoute`, `registerRoute`, `routeNote`, `takesPlace`, `onWorkWaiting`, `heldLine`.
- **Liga:** `judgeWith`, `botGone`, o banco, e o supervisor com `createMessengerOutage` (do P13): `start` depois de o servidor escutar, `stop` antes de fechar o banco. E `disconnect` de cada canal que `botGone` desligou.
- **Produz:** `createMessengerHost(deps)`, uma linha no `index.ts`; `turnSettled({ bot, threadId, turnId, ok })`, chamado onde `replyVoiceNotes.turnSettled` já é; o corte da D4 em `turn-authority.ts`.
- **Teste vermelho:** a mensagem da pessoa cai na conversa principal dela e a resposta sai pelo canal; a seguinte, pela web, sai só na web; mensagem que entra no meio do turno por outro canal muda o destino; entrega repetida não abre outro turno; só a mensagem final e os anexos saem; turno interno, falho ou parado não envia texto de erro cru, e sim um aviso fixo; encaminhada marca leitura de fora, e o texto próprio não; com `connectors.manage`, a mesma pessoa pode pela web e não pelo canal, e `bots.trust` continua valendo; trabalho que espera vaga dá um aviso só; bot com 20 trabalhos responde; linha pausada guarda a mensagem; as mensagens do período fora viram um turno por conversa (do P13); na web, prompt e catálogo idênticos aos de hoje, byte a byte.

- **Em duas partes (Chefe, 2026-12-27).** A primeira entra sem esperar a 82: ligação ao servidor, mensagem da pessoa, resposta, corte da D4, marca de leitura de fora e aviso de espera. Para depois do P8 e do P9 da 82 ficam `heldLine`, com o teste da linha pausada, e `registerRoute`, `routeNote` e `replyRoute`. O destino da resposta sai da própria mensagem gravada, cujo `sendId` leva uma referência que só a chave do módulo produz (`server/messenger-lines.ts`). A ligação do P14 é do P10.
- **Emenda da saída** (Chefe, por delegação): o que a conferência barra falha de vez, com motivo, em vez de ficar guardado; e ela confere se a conta ainda é da pessoa para quem se escreveu.

### P7-A — Automação com texto não confirmado (emenda de 2026-12-27)

- **Decisão do usuário** (2026-12-27). Pergunta: “A. A automação alterada pelo mensageiro roda com o corte de permissões até a pessoa confirmar na web (recomendo). B. Recusar essa mudança pelo mensageiro. C. Deixar como está.” Resposta, a esta e a outras duas perguntas apresentadas juntas: “Prossiga com as recomendações.” Vale a A, com o caso vizinho de linha de item ou evento. Regra completa na emenda da ADR 0021.
- **Arquivos:** novos `server/host/unconfirmed-words.ts`, `server/routes/automation-confirm.ts`, `src/components/automations/UnconfirmedNotice.tsx` e testes, `server/messenger-automation.e2e.test.ts`; `server/host/{automation-authority,turn-actor,mandate-surface}.ts`, os gerentes das quatro automações, os pedidos por cartão, os backups, `server/index.ts`, `server/identity/route-permissions.ts`, a tela de Automações e `src/locales/*`.
- **Produz:** `authority.unconfirmed(id)` para qualquer tipo, `authority.unconfirmedRun(runId)`, `turnActors.lastThroughMessenger(threadId, workId?)`, `POST /api/automations/:id/confirm { seen }`.
- **Teste vermelho:** texto trocado pelo canal numa rotina com mandato `write` e `run_now`: `mcp-servers add` e `tools` respondem 403, e voltam depois de confirmar na web; o mesmo na criação, no webhook e quando outro motor assume a execução; execução na fila mantém o corte depois da confirmação; desfazer, assumir, ligar e mudança por bot não tiram a marca; confirmar versão antiga dá 409, e quem não é o autor não confirma.

### P8 — Contato externo (Q21, L2, I2; LU R4 Q7)

- **Arquivos:** novos `server/host/{messenger-contact,messenger-mandate}.ts` e testes, `server/messenger-contact.e2e.test.ts`; `shared/mandate.ts` (origem `messenger`), `server/host/{automation-authority,mandate}.ts`, `packages/phone-protocol/src/task-provenance.ts` (tipo `contact`), `src/locales/*`.
- **Consome:** `lineFor`, `openSession`, `subjectAudience`, `lineIntro`; o cercado de `server/host/event-channel-prompt.ts`.
- **Produz:** `contactThread(channel, bot, contact): string`; `linkResponsible(link): string | null`.
- **Teste vermelho:** dois contatos do mesmo bot não se leem por prompt, busca, notas ou tabela; o mesmo contato em dois bots são duas linhas; o turno não tem pessoa e age pelo mandato da ligação; responsável sem a permissão pausa o atendimento a desconhecidos e é avisado; “a partir de agora faça X” não vira memória, skill nem instrução fora da linha; pedido de aprovação do motor nunca chega ao contato; desconhecido no canal pessoal recebe a recusa e nenhum turno começa; quem se vincula passa à própria linha e nada é copiado; quem não é operador recebe 404 na linha do contato.
- **Como ficou:** a conversa do contato não encerra com a demanda, por decisão do Chefe (spec, seção 6). A pausa de uma ligação fica na tabela `pauses` do `messengers.db`, versão 4. O teste da linha pausada, que o P7 deixou para depois da 82, está aqui.

### P9 — Mídia e voz (Q13, D9)

- **Antes do código:** conferir quais transcritores o DmzBot aceita e quais deles recebem Ogg/Opus, com a documentação de cada um, e registrar a lista no ledger. É ela que decide quando o áudio vai sem converter.
- **Arquivos:** novos `server/messengers/{media,audio}.ts` e testes; `server/tts/hearing.ts`, `server/host/reply-voice-notes.ts`, `Dockerfile`.
- **Consome:** `server/attachments.ts`, `hearingSource`, `connection.media`.
- **Produz:** `takeMedia(item): Promise<Taken>`; `toWav(file)`, `toVoice(file)`.
- **Teste vermelho:** imagem, documento e áudio entram como anexos da mensagem; o áudio traz a transcrição, marcada como tal; transcritor que aceita Ogg/Opus recebe o áudio original, e o conversor não roda; o que não aceita recebe o áudio convertido; sem chave de voz, ou sem `ffmpeg` quando era preciso converter, vai como arquivo, e o bot sabe que não foi transcrito; o conversor recusa lista de reprodução disfarçada de áudio e para no tempo limite; sem a permissão de mídia, nada é baixado e a pessoa é informada; arquivo de um contato não é lido por outra linha; a nota de voz sai sempre convertida para o formato da conexão, ou, sem `ffmpeg`, como arquivo.
- **Como ficou:** os três transcritores recebem Ogg/Opus, com WAV de reserva se algum recusar o formato; a lista está no ledger. A nota de voz de saída é convertida em `outbox.ts`. `reply-voice-notes.ts` só avisa quando a nota ficou pronta, para ela seguir a resposta.

- **Emenda de 2026-12-27, nota de voz da própria pessoa.** Pergunta do Chefe: “A nota de voz gravada pela pessoa vinculada, sem marca de encaminhada, vale como fala dela, igual a texto digitado? Continuo recomendando sim, com duas condições: cada driver real precisa de um teste que exija as duas marcas; áudio sem marca clara continua contando como conteúdo de fora.” Resposta do usuário, repassada pelo Chefe: “Todas as recomendações.” (2026-12-27) Vale na função `bringsOutside`. O contrato dos drivers (`server/messengers/testing/contract.ts`) passa a exigir as duas marcas, nota de voz e encaminhada, e a tratar o que não é claro como arquivo de áudio.

### P10 — Bloqueio e apagar contato (L3, D8)

- **Arquivos:** novos `server/messengers/{blocks,contacts}.ts` e testes; `server/messengers/gate.ts`, `src/locales/*`.
- **Liga (Chefe, 2026-12-27):** o P14 ao servidor: `messengers` em `createStudioHost`, `createMessengerRoutes` e `studioChanged` no `changed` do supervisor. Fica aqui, e não no P7, porque as rotas exigem `block`, `unblock` e `forgetContact`.
- **Produz:** `block(channel, contact, why: "asked" | "admin", by)`, `unblock(…)`, `asksToStop(text, language): boolean`, `forgetContact(by, contact)`.
- **Teste vermelho:** “parar” sozinho bloqueia e “vou parar a máquina” não; vale para todos os bots do canal e não para outro canal; pedido da pessoa segura o que o bot inicia e deixa a resposta; o do administrador corta os dois lados e nem abre turno; sai uma confirmação só; escrever “voltar” libera o pedido próprio e nunca o do administrador; uma pessoa vinculada também pode pedir; apagar contato leva conversas, notas, fila e identificador em todos os bots do canal, fica na auditoria sem nome, e repetir não falha.

- **Como ficou:** `asksToStop(text)` não recebe idioma, porque ninguém sabe o de quem escreve de fora: as frases de todos os idiomas do servidor valem sempre. `block`, `unblock` e `forgetContact` são assíncronas. O pedido é lido em `intake.ts`, antes do código e do vínculo, e guarda a hora em que a mensagem chegou ao servidor. Bloquear e pedir para parar encerram as sessões abertas em todos os bots do canal; apagar usa a mesma exclusão de conversas da web, que leva notas, tabelas e arquivos enviados. Desde a decisão do usuário de 2026-12-28, as linhas de `blocks` ficam como marca, e a pasta com os arquivos que o bot fez sai antes da conversa (`takeWhole`, em `server/host/conversation-folder-cleanup.ts`).
- **Veio junto:** o P14 ligado ao servidor; a nota do canal avisa que arquivo não sai quando a ligação não tem a permissão de mídia; e, do P15, o que quem assumiu a linha escreve na web vai ao interlocutor, assinado (`server/host/messenger-operator.ts`). A rota `reply` do P15, com `sendId`, segue no P15.

### P11 — Transferência e ferramenta `messenger` (I6)

- **Arquivos:** novos `server/messengers/owner.ts`, `server/host/messenger-transfer.ts`, `server/drivers/agents-messenger-tool.ts`, `server/routes/internal-messenger.ts` e testes; `server/drivers/{agents-catalog,agents-catalog-profile,agents-call}.ts` e goldens, `server/action-class.ts`, `server/identity/{internal-route-permissions,route-permissions}.ts`.
- **Consome:** `endSession(thread, "handed-over", to)`, `openSession(line, thread, from)`, `recordLine`, as regras de texto de `server/compaction-summary.ts`.
- **Produz:** `transfer(conversation, to, by: { bot: string; turn: string } | { person: string }): Promise<Transferred>`; `POST /api/bots/:id/lines/:line/transfer`; ferramenta `messenger({ action: "transfer" | "stop_messages", to? })`.
- **Teste vermelho:** troca de dono única, também com duas ao mesmo tempo; no contato, a sessão nova traz o estado final e nenhuma nota; na pessoa, nada se encerra e o resumo entra só no primeiro turno; do bot pessoal, o resumo só vai com o sim; bot fora do canal, sem permissão ou que a pessoa não usa é recusado, e a conversa fica com o dono; a mensagem que pediu é respondida pelo novo bot; a resposta atrasada do antigo não sai; ida e volta entre dois bots para na terceira sem mensagem nova da pessoa; fora de turno de mensageiro, a ferramenta não aparece e o catálogo é idêntico; teto de 700 bytes.
- **Como ficou:** `transfer({ thread, bot, to, by, summary? })` é síncrona e devolve o motivo da recusa; o que passa com a conversa entra pela caixa de entrada, selado, e sobrevive a uma parada do servidor. No contato, o novo bot recebe a mensagem sem resposta e o estado final da sessão, sem resumo e sem notas. O resumo da pessoa usa `deterministicSummary`, até 1.200 bytes, sem chamar modelo. A pergunta do bot pessoal é um cartão de duas opções, respondido na web ou no mensageiro. A ferramenta fica na lista de toda conversa que já recebeu mensagem de mensageiro, para o catálogo não mudar entre turnos, e é recusada no turno que não responde a uma. `stop_messages` só grava em `blocks`; o alcance é o de `gate.ts`.
- **Veio junto:** as decisões do Chefe de 2026-12-28 (spec, antes da seção 8): o que o bot antigo tinha repassado continua, e o resultado chega ao dono atual como informação, sem o conteúdo quando a regra entre setores impede; a demanda aberta fecha como transferida e a do novo bot continua dela.
- **Segunda entrega (2026-12-28):** a falha do trabalho repassado chega ao dono atual (`failed` em `PassedOn`, `workLost` em `messenger-reply.ts`); `messengers.db` 7, só acréscimo, com `passes` e `passes_at` em `conversations`; o estado final entra também na sessão já aberta do destino (`handedIntro`).

### P12 — Uma pergunta por vez (Q12, I8)

- **Arquivos:** novos `server/messengers/{asks,answer-words}.ts`, `server/host/messenger-asks.ts` e testes; `server/index.ts` (o gancho de `request.opened` e `request.resolved`), `src/locales/*`.
- **Consome:** `respondToCard`, `QuestionRequestCardData`.
- **Produz:** `simpleAsk(card): Simple | null`; `readAnswer(ask, message): Answer | null`; a autoridade de quem respondeu pelo canal, sem sessão da web, conferida como a dela.
- **Teste vermelho:** a segunda pergunta espera a primeira e sai quando ela é respondida ali, na web ou vence; toque, “2”, o texto da opção, “sim”, “pode” e “yes” respondem; “sim, mas troca o prazo” não aprova: segue como mensagem, e a pergunta fica; a ambígua entre duas opções não escolhe nenhuma; revisão de skill, perfil ou texto sai como link e não ocupa a vez; aprovação que pede permissão administrativa sai como link; quem não pode responder na web não pode pelo canal; pergunta de duas conversas não se cruza; reinício conserva a vez.

- **Correção de 2026-12-27** (aceita pelo Chefe): o módulo ouve as mudanças do `store`, em vez dos ganchos de `request.opened` e `request.resolved`. Cartões nascem e se resolvem também por outros caminhos, que esses dois eventos não veem. Entra também `server/host/messenger-authority.ts`, com a autoridade de quem responde pelo canal.

### P13 — Supervisor: estado, queda e pareamento (Q36)

- **Correção de 2026-12-27** (Chefe): `server/index.ts` sai deste passo, e quem liga o supervisor é o P7, porque ninguém abre o `messengers.db` em execução antes dele. O teste de um turno por conversa vai para o P7; aqui se prova a ordem e a marca `missed`, com que o P5 junta as mensagens.
- **Arquivos:** novos `server/messengers/{supervisor,secrets,pairing}.ts`, `server/host/messenger-outage.ts` e testes; `server/host/person-inbox.ts` (aviso que se encerra sozinho), `server/messengers/db.ts` (tabela `refusals`), `server/identity/messengers.ts` (`toTell`), `src/locales/*`.
- **Produz:** `createSupervisor(deps)` com `start`, `stop`, `connect(channel, fields)`, `disconnect(channel)`, `stateOf(channel)`, `pairingOf(channel, person)`, `connectionOf(channel)`; `createMessengerOutage(deps)`; e chama `receive(channel, message, { missed })`.
- **Teste vermelho:** uma conexão por canal, também com dois pedidos juntos; espera crescente até 5 minutos; dez minutos fora avisam uma vez, e voltar encerra o aviso; recusa não religa sozinha; canal que cai não afeta os outros; parar o servidor fecha todos sem perder o ponto; o passo de pareamento vence, não vai a log e só quem conecta o lê; trocar a credencial apaga a antiga; as mensagens do período fora chegam uma vez, em ordem e marcadas.

### P14 — Operações, leitor do Studio e rotas (N3, Q29, Q34)

- **Arquivos:** novos `server/studio/channels.ts`, `server/messengers/operations.ts`, `server/routes/messengers.ts`, `server/messengers/refusal-lines.ts` e testes; `server/studio/{apply,view}.ts`, `server/host/studio-host.ts`, `server/identity/{messengers,route-permissions}.ts`, `server/messengers/secrets.ts`, `shared/messengers.ts`, `src/locales/*`.
- **Consome:** `StudioView`, `nodeId`, `createOperations`, as rotas da F10, `org_changes`.
- **Produz:** as sete operações da spec com `["screen"]`; o leitor de canais; as rotas `/api/messengers`; o quadro `{ kind: "studio" }` a cada mudança e troca de estado, este ligado pelo P10. As rotas de bloquear, liberar e apagar contato chamam as funções do P10.
- **Teste vermelho:** cada operação chamada com `via: "bot"` responde 403 `wrong-path`, em turno de pessoa, de administrador e de automação; prévia de aceitar desconhecidos mostra o mandato e pede o sim; desfazer devolve ligação e permissões, e remover não tem desfazer; quem não vê o canal não recebe nó, linha, contagem nem mudança de versão; membro, responsável, administrador e dono recebem o que a spec diz; permissão que o tipo não cumpre vem com motivo; nenhuma resposta traz credencial, e só `contacts` traz nome e fim do telefone; token de script recebe 403; toda rota está na tabela, e `simulate` recusa canal que não é simulado.

### P15 — O operador responde pelo canal (L9)

- **Arquivos:** novos `server/host/messenger-operator.ts` e teste; `server/routes/work-lines.ts`, `server/identity/route-permissions.ts`.
- **Consome:** `heldLine`, `reachLine`, `enqueue`.
- **Produz:** `POST /api/bots/:id/lines/:line/reply { text, sendId }`.
- **Teste vermelho:** só quem assumiu escreve; sai com o nome da pessoa e fica na conversa com autoria; sem assumir, 409; operador retirado, 404; enquanto assumida, a mensagem que chega não abre turno; devolvida, o bot lê o que houve; repetir com o mesmo `sendId` não envia duas vezes; contato bloqueado pelo administrador não recebe.
- **Como ficou:** a operação está em `server/host/line-reply.ts`, e o contrato, na seção 12 da spec. Se o servidor parar entre gravar e pôr na fila, repetir o mesmo `sendId` em até um dia envia. O motivo `blocked` da saída, que juntava três casos, virou `blocked`, `asked` e `blocked-by-them`. A tela é o T21 da [2026-12-27-87](../../../changes/registro/2026-12-27-87.md).

### P16 — Provas, capacidade e documentos

- **Arquivos:** novos `server/messengers.e2e.test.ts` e `scripts/messenger-load.mjs`; charters de Integrações, Identidade e acesso, Servidor e conversas e Provedores e ferramentas; registro, ledger e relatório.
- **Prova:** os três exemplos da spec, com dois contatos, duas pessoas, dois bots e dois canais ao mesmo tempo, cada um com um perfil de capacidade; queda forçada em cada passo da entrada e da saída; varredura dos arquivos de dados e dos logs atrás dos valores de teste.
- **Prova com driver real (Chefe, 2026-12-27):** nota de voz gravada na hora, nota de voz encaminhada e arquivo de áudio chegam com as marcas certas de cada serviço, conforme o contrato. Sem driver real nesta mudança, a prova é feita quando o primeiro existir, antes de ele ser ligado.
- **Trava (Chefe, 2026-12-27):** a decisão entrou no P7-A; nenhum canal real é ligado antes de ele estar na `main`. Texto original: nenhum canal real é ligado antes de implementada a decisão do usuário sobre a automação com mandato cujo texto muda pelo canal (ledger, “Automação com mandato”).
- **Medida:** 50 e 200 contatos escrevendo juntos, com e sem a porta de memória: tempo até a resposta, memória e mensagens perdidas (zero). O número vai ao relatório; se 200 não couber sem a porta, a mudança propõe o ajuste antes de fechar.
- **Como ficou, até aqui:** a prova usa três canais, um por perfil. A de quedas achou dois defeitos, corrigidos: a confirmação de “parar” e “voltar” se perdia, e a resposta pronta não saía se o servidor morresse antes de pô-la na fila. A medida achou um terceiro: com 20 contatos juntos, o servidor ficava 10,9 s sem responder a mais nada. `intake.ts` passou a começar uma conversa de cada vez, sem esperar o fim da anterior, e o maior silêncio caiu para 2,1 s. Com 50 contatos e a porta ligada, os 50 foram respondidos, nenhum duas vezes, em 15 a 104 s; os números estão no ledger. Com 200, todos foram respondidos nos dois modos, nenhum duas vezes, e a última resposta saiu em 449 s com a porta e em 241 s sem ela. É indicação, com motor falso e a VM carregada, e não alvo. O exemplo de Compras ficou completo: Cotações atende o fornecedor, passa a conversa, e Entregas responde com o próprio nome, sabendo até onde a conversa foi e sem ler o que se disse. Esse resumo é o estado final da sessão, escrito por uma chamada à parte depois de cada resposta: se a conversa passar antes de ele ficar pronto, vai só a mensagem que motivou a passagem. Falta a prova de áudio com um driver real, com [roteiro escrito](../../../../.superpowers/sdd/2026-12-27-84-canais/prova-de-audio.md), na mesma hora da prova real da 94.

## Efeitos e segurança

- **Dados:** cinco tabelas no `identity.db` e um arquivo novo, só acréscimo. Nada a converter. Apagar contato é a única exclusão, sempre pelo administrador, com confirmação (D8).
- **Dependências:** `ffmpeg` na imagem do servidor, usado só quando o transcritor não aceita Ogg/Opus e na saída como nota de voz (D9). Nenhum pacote npm. Baileys e as outras bibliotecas ficam para as mudanças delas.
- **Serviços externos e provedores reais:** nenhum. **Subagentes:** nenhum previsto.
- **Git:** commits locais por passo; push e PR conforme o `AGENTS.md`.
- **O que muda para quem usa:** nada na web até existir uma conexão real.

## Verificação e entrega

Testes focados de cada passo, `tc` e lint; o gate completo só roda quando o usuário pedir. Não há tela nesta mudança: a conferência visual é da 87. O teste funcional do usuário começa com o canal simulado pelas rotas, e o real, com o Telegram, na 94. A qualidade do resumo de transferência com modelo real se mede no ambiente funcional.

Entregue, a C1 pode entrar na `main` por partes, na ordem dos passos: até a 94, nenhum canal real existe para ser ligado.
