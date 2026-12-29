# Plano — Canais C6: WhatsApp pela API oficial (2026-12-27-98)

**Aprovado pelo Chefe em 2026-12-28, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md). Pendentes do usuário: U1, U2, U3 e U4.** [Spec](../specs/2026-12-27-canal-do-whatsapp-api-oficial.md), aprovada · [ADR 0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md), sem mudança · [registro](../../../changes/registro/2026-12-27-98.md).

**Objetivo:** ligar números registrados na Meta como canais do DmzBot, com janela de 24 horas, modelos aprovados e botões oficiais.

**Arquitetura:** primeiro o núcleo aprende, sem citar serviço, a ser chamado de fora, a respeitar uma janela, a usar modelos e a renomear uma identidade, tudo provado no canal simulado. Depois vem a conexão, em `server/messengers/drivers/`, provada contra um serviço falso. **Stack:** a do projeto. Nenhum pacote novo.

## Conferência de 2026-12-29

Por leitura, contra a `main` em 52b30ca6fc. O desenho aprovado não muda.

- **Bancos:** `identity.db` está em 16 e `messengers.db` em 8, com a 9 da 96. Os números 14 e 6 deste plano venceram.
  - **Decisão do Chefe, 2026-12-29:** um número por banco para esta mudança, `identity.db` 18 e `messengers.db` 11, depois da 17 e da 10, que são da 99. Por isso P4, P5 e P6 saem numa entrega só, com uma migração por banco.
- **Arquivos que ainda não existem e não são daqui:** `server/host/messenger-order.ts` (P7 da 97) e `src/components/studio/channels/` (T19 da 87). O P8 e o P14 já mandam conferir antes.
- **P3:** a conexão do WhatsApp por QR Code está na `main`, com receber e enviar.
- **P1 e P2** podem começar. `needsPublicAddress`, `replyWindowMs`, `find` e `firstDoor` existem como o plano supõe.
- **“84 fechada”,** no P13, lê-se “código da 84 na `main`” (Chefe, 2026-12-29). A prova de áudio real, que espera o usuário, não prende P13 nem P14.
- **Ledger:** nasceu com o P1, em [`.superpowers/sdd/2026-12-27-98-whatsapp-oficial/`](../../../../.superpowers/sdd/2026-12-27-98-whatsapp-oficial/ledger.md).
- **Impacto visual,** proposto pela [classificação](../../../../.harness/design/classification.md); os outros passos são D0:
  - **P14, D3:** os passos da conexão reusam o modal da 87, que seria D2, mas a família “Modelos” no nó, com estado e uso de cada um, é peça nova. O protótipo cobre só ela.
  - **P17, D3:** cadastrar um contato e iniciar por telefone é interação nova. Só existe com o sim à U4.

## Restrições globais

- TDD: teste vermelho lido, implementação mínima, verde, commit. Motor falso, relógio falso e serviço falso. Nenhum teste chama a Meta; token, chave e PIN de teste são inventados e montados em execução.
- Token, chave do aplicativo, PIN e código de verificação nunca vão a log, erro, rota, auditoria, commit ou argumento. Nenhum erro de rede sai da camada de chamada como veio.
- Fora de `drivers/`, `testing/` e do registro, nada cita o serviço (`core.guard.test.ts`).
- A conexão fica fora de `registry.ts` até o P15, e um teste falha se entrar antes, como na 94.
- Só `outbox.ts` envia. Só `starts.ts` põe na fila o que um bot inicia.
- Arquivo novo até 1.000 linhas. Código e comentários em inglês; textos em `en.json` e `pt-br.json`. `server/index.ts` só na linha que monta a porta.
- **Valores.** Da Meta: corpo 3 MB; janela 24 h; botão 3 × 20; lista 10 × 24, descrição 72; texto 4.096, com botão 1.024; legenda 1.024; imagem 5 MB, áudio 16 MB, documento 100 MB; 80 por segundo por número; por pessoa 1 a cada 6 s, rajada de 45; endereço de até 200 caracteres. Nossos: resposta da porta em 15 s; 8 corpos sem prova ao mesmo tempo, com 10 s mais o tempo do tamanho; vínculo à espera do sim 24 h; folga da janela 5 min; pendência guardada 7 dias (24 h sem a U3); espera por `delivered` 5 s; espera pelo aviso de um envio sem resposta 20 s; item com mais de 8 dias descartado; campo de modelo 200 caracteres; releitura de modelos e situação a cada hora.

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc` e `vaga pnpm lint`. Cada passo termina com os testes dele e os de quem importa os arquivos tocados verdes, e `tc` limpo.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| 200 respondido antes de gravar | morte do servidor perde a mensagem: proibido | P2 |
| assinatura conferida sobre o JSON refeito | sempre sobre os bytes | P2, P10 |
| canal inexistente responde diferente ou mais rápido | mesma resposta, mesmos passos | P2 |
| `renamed` leva o acesso à conta | vínculo espera o sim na web | P4 |
| fila da pessoa vinculada sai para o novo identificador | retida até o sim | P4 |
| morte entre os dois bancos libera alguém | a identidade é travada primeiro | P4 |
| corpos falsos ocupam o receptor inteiro | teto próprio de 8, antes da prova | P2 |
| código de verificação no log | é segredo: máscara e varredura | P2, P13 |
| modelo de marketing escapa da E8 | só utilidade é isenta | P8 |
| junção perde um “parar” | valem os dos dois | P4 |
| resposta retida trava a conversa inteira | modelo e pendência passam à frente | P6 |
| pendência enviada a cada mensagem retida | uma por janela fechada | P6 |
| janela contada da chegada, e não da escrita | mensagem atrasada não abre janela nova | P6 |
| modelo editado na Meta depois de ligado | desliga até alguém olhar | P5 |
| falha tardia repetida como envio novo | só muda o resultado | P7 |
| conexão toma o número de outro sistema | recusa e não muda nada | P9 |
| resposta perdida vira mensagem em dobro | espera o aviso com o id | P11 |

## Passos

| Passo | Em uma linha | Depende | Entrega |
| --- | --- | --- | --- |
| P1 | Contrato: acréscimos A1 a A10, no simulado e na bateria | — | A |
| P2 | Porta de entrada assinada | P1 | A |
| P3 | Alcance de “parar” pelo serviço | P1; conexão da 95 na `main` | B |
| P4 | Identidade renomeada e fila retida | P1 | B |
| P5 | Modelos do canal | P1 | B |
| P6 | Janela e pendência | P4, P5; U3 só no prazo | B |
| P7 | Falha depois do aceite | P1 | B |
| P8 | Início por modelo | P4, P5, P6; **P7 da 97**, e P12 da 97 na parte da automação | C |
| P9 | Camada de chamada, serviço falso, abrir e estados | P1, P2 | D |
| P10 | Receber | P4, P9 | D |
| P11 | Enviar | P7, P9 | D |
| P12 | Modelos na conexão | P5, P10, P11 | D |
| P13 | Rotas, textos e ponta a ponta, fora do registro | P8, P12; 84 fechada | E |
| P14 | Tela | P13; 87 T19 e T20 | E |
| P15 | Registro e prova real | P14; **U1, U2**, disco conferido (U3 da 94) | F |
| P16 | Fechamento | P15 | F |
| P17 | **Só com o sim à U4:** contato cadastrado e início por telefone | P8, P12, P14; **U4** | G |

**Começam já, depois de aprovados:** P1 e, em seguida, a linha do núcleo. **Seis entregas, um PR cada, e uma sétima, a G, que só existe com o sim à U4.** Nenhum passo de P1 a P16 depende dela. A e B não mudam nada para quem usa: só o simulado declara o que elas acrescentam. D entra na `main` sem ligar nada.

**Em paralelo: duas linhas, uma executora cada.** Os passos do núcleo dividem `supervisor.ts`, `messenger-host.ts`, `outbox.ts` e `src/locales/*`, e por isso não andam lado a lado.

| Linha | Ordem | Dona de |
| --- | --- | --- |
| núcleo | P1 → P2 → P4 → P5 → P7 → P6 → P3 → P8 | tudo em `server/messengers/` fora de `drivers/whatsapp-official*`; `server/identity/`, `server/host/`, `server/index.ts`, `src/locales/*` |
| conexão | P9 → P10 → P11 → P12, depois do P2 | `drivers/whatsapp-official*` e `testing/fake-whatsapp-official.ts` |

P10 e P11 tocam os dois a montagem em `whatsapp-official.ts`, e também são um depois do outro. O P10 pede o P4 na `main`; o P11, o P7; o P12, o P5. A linha da conexão não acrescenta textos: os que faltarem entram no P13. As duas se juntam no P13, e daí em diante é uma só. O caminho mais longo é P1 → P2 → P4 → P5 → P7 → P6 → P3 → P8 → P13 → P14 → P15.

### Arquivos disputados

| Arquivo | Passos daqui | Com quem |
| --- | --- | --- |
| `server/messengers/driver.ts`, `abilities.ts`, `drivers/simulated.ts`, `testing/{contract,profiles}.ts` | P1 | 95, 96, 97 |
| `server/messengers/{outbox,gate}.ts` | P4, P6, P7 | 84, 96, 97 |
| `server/messengers/{intake,who,blocks}.ts` | P3, P4 | 84, 96, 97 |
| `server/messengers/supervisor.ts` | P2, P4, P7 | 95 |
| `server/messengers/starts.ts`, `server/host/messenger-order.ts`, ferramenta `write_first` | P8 | 97 |
| `server/messengers/db.ts` | P4, P6 | 95, 96, 97 |
| `server/identity/db.ts`, `server/identity/messenger-people.ts` | P4, P5 | 81, 88, 89, 90, 97, 99 |
| `server/messengers/operations.ts`, `server/routes/messengers.ts` | P5, P13 | 84, 88, 97 |
| `server/host/messenger-host.ts` | P2 a P8 | 84, 95, 96, 97 |
| `server/index.ts`, `server/webhook-ingress.ts`, `deploy/caddy/Caddyfile.template` | P2 | 81, 87, 89 |
| `src/components/studio/channels/*` | P14 | 87, 88 |
| `src/locales/*` | P5, P6, P7, P8, P13, P14 | todas |

### Versões dos bancos

Hoje o `identity.db` está em 14 e o `messengers.db` em 6. O P4 e o P5 mudam o primeiro; o P4 e o P6, o segundo. **O número de cada um é dado pelo Chefe no dia:** outras mudanças já pediram os próximos dos dois bancos. Só tabelas novas; nenhuma é refeita e nenhuma linha é convertida.

## Entrega A — o núcleo pode ser chamado

### P1 — Contrato (seção 3 da spec)

- **Arquivos:** `server/messengers/{driver,abilities,convert}.ts`, `drivers/simulated.ts`, `testing/{contract,profiles}.ts` e testes.
- **Produz:**

```ts
interface CallRequest { method: "GET" | "POST"; header(name: string): string | undefined; query: URLSearchParams; body: Buffer }
interface CallKeys { secret(name: string): Buffer; token: string }
type CallProof = { is: "echo"; text: string } | { is: "proven" } | null;
// MessengerDriver. `mayRead` sees the headers only, before the body is read.
calls?: { mayRead(request: Omit<CallRequest, "body">): boolean; proves(request: CallRequest, keys: CallKeys): CallProof };
// MessengerConnection
called?(body: Buffer): Promise<void>;
templates?(): Promise<readonly MessageTemplate[]>;
interface MessageTemplate { name: string; language: string; category: string; text: string; fields: readonly string[]; usable: true | "state" | "unsupported"; state: string }
// Outgoing
template?: { name: string; language: string; values: Readonly<Record<string, string>> }; openChoices?: string;
// Incoming
{ is: "renamed"; to: Sender }
// DriverContext
call?: { url: string; token: string; ours(url: string): "this" | "other" | null };
notDelivered(id: string, why: RefusedSend): void;
```

  `RefusedSend` ganha `template`, `held-back` e `payment`; `limited` ganha `why?: "payment"`; `MessengerAbilities` ganha `service?: string` e `choiceChars?: number`. `convert` numera em texto a pergunta com opção acima de `choiceChars`.
- **Teste vermelho:** conexão que declara `needsPublicAddress` sem `calls` é recusada pelo registro; o simulado, com o perfil `templates`, prova uma chamada, lista modelos, recusa texto livre fora da janela, aceita modelo e avisa falha depois; opção com 73 caracteres vira texto numerado, com 72 não; Telegram e o modo por QR Code passam na bateria sem mudar.
- **Commit:** `feat(integracoes-e-servicos): contrato de conexão chamada de fora, com modelos e janela (2026-12-27-98)`.

### P2 — Porta de entrada (O1, O2; seção 4)

- **Arquivos:** novos `server/messengers/calls.ts` e `calls.test.ts`, `server/messengers/calls-crash.test.ts`; `server/messengers/supervisor.ts`, `server/host/messenger-host.ts`, `server/webhook-ingress.ts` (vagas e prazo desta porta), `server/index.ts` (acrescentar a porta a `firstDoor`), `deploy/caddy/Caddyfile.template` e o teste dele.
- **Consome:** `IngressDoor`, `readRawBytes`, `json`; `webhookIngressStatus()`, com o endereço de `DMZ_WEBHOOK_PUBLIC_URL`; `needsPublicAddress`; `MessengerDriver.calls`; `connectionOf`.
- **Produz:** `createCalls(deps): { door: IngressDoor; addressOf(channel): { url; token } | null }`. O código vem de `refOf("call", canal)`. `addressOf` é nulo com o receptor parado, sem `https://`, com endereço local ou com mais de 200 caracteres. O supervisor não abre, sem ele, conexão que declara `needsPublicAddress`.
- **Teste vermelho:** POST sem assinatura bem formada ou sem tamanho declarado é recusado sem o corpo ser lido; com 8 corpos sem prova chegando, o nono recebe 503 sem ser lido, e `wh_` e `ch_` seguem aceitos; corpo lento é cortado no prazo; canal que existe e que não existe recebem os mesmos bytes; 3 MB passa, um byte a mais dá 413; GET ecoa com o código certo, também com o canal conectando; código errado, desafio com `<`, vazio ou de 129 caracteres, outro `hub.mode` e canal inexistente recebem os mesmos bytes do 401; eco em texto puro; sem conexão aberta, `called` que rejeita e que passa de 15 s dão 503, e a repetição não dobra; endereço público que some derruba o canal com aviso, e a volta o religa; **processo morto** depois do corpo, depois da gravação e antes da resposta: nada perdido, nada dobrado; nada do corpo nem o código de verificação no log; a máscara do Caddy cobre `/hooks/mg_…`; as portas `wh_` e `ch_` seguem iguais.
- **Conferir:** se o filtro do Caddy deixa passar 3 MB de JSON na rota de hooks.
- **Commit:** `feat(integracoes-e-servicos): canal recebe por chamada assinada e só confirma o que gravou (2026-12-27-98)`.

## Entrega B — janela, modelos e identidade

### P3 — Alcance de “parar” (O9)

- **Arquivos:** `server/messengers/blocks.ts`, `server/host/messenger-host.ts`, a declaração em `drivers/whatsapp-qr*.ts` e testes.
- **Produz:** `reachOf({ service, owner })`, em que `service` é o da declaração ou, sem ele, o tipo.
- **Teste vermelho:** dois tipos com o mesmo `service`: “parar” com telefone num vale no outro, e “voltar” também; sem telefone, vale só onde foi dito; canal pessoal continua à parte; tipo sem `service` não muda.
- **Commit:** `feat(integracoes-e-servicos): parar vale em todos os modos do mesmo serviço (2026-12-27-98)`.

### P4 — Identidade renomeada e fila retida (O6, A5; seção 5)

- **Arquivos:** novos `server/messengers/{rename,held}.ts` e testes, `server/messengers/rename-crash.test.ts`; `server/messengers/{db,intake,who,blocks,gate,outbox,supervisor}.ts`, `server/identity/{db,messenger-people}.ts`, `server/host/messenger-host.ts`, `src/locales/*`.
- **Banco, `messengers.db`:** `held (out PRIMARY KEY, why, until)`, com `why` em `window` ou `confirm`, apagada com a linha da `outbox`.
- **Banco, `identity.db`:** `messenger_renames (space, from_ref, to_ref, person_id, at)`, chave `(space, to_ref)`.
- **Ordem entre os bancos:** (1) `identity.db`: grava a troca; (2) `messengers.db`, numa transação: move ou junta e retém a fila da pessoa; (3) pergunta à pessoa; (4) 200. Cada etapa é idempotente, e a partida termina as trocas que ficaram na 1.
- **Muda em `messenger-people.ts`:** `speaks` devolve nulo para `from_ref` e `to_ref` enquanto há troca aberta; `askAgain`, que hoje acha a pessoa pela marca do remetente e não acharia a do novo identificador, passa a procurar também em `messenger_renames`; `confirmCode` com o sim liga o novo, desfaz o antigo e fecha a troca numa transação; o não e o vencimento desfazem o antigo e fecham.
- **Produz:** `renamed(channel, from, to): "moved" | "joined" | "same"`; `held.hold`, `held.release`, `held.expire`.
- **Teste vermelho:** contato, conversa, dono, assuntos e inícios seguem; novo id já existente junta, com os bloqueios dos dois e um dono só; repetido, ou com o antigo desconhecido, não muda nada; **resposta na fila para a pessoa vinculada não sai antes do sim, sai depois dele, e com o não ou em 24 h falha e é apagada**; fila de contato sem vínculo segue sem esperar; aviso novo à pessoa não sai enquanto espera; o novo id não abre a conversa dela; `askAgain` acha a pessoa pelo novo id; **processo morto depois de cada etapa**: nada sai para a identidade não confirmada, e a partida e a repetição chegam ao mesmo fim; linha retida não impede as outras conversas; nenhum id nem telefone no log.
- **Commit:** `feat(integracoes-e-servicos): pessoa que muda de identificador mantém a conversa e o pedido de parar (2026-12-27-98)`.

### P5 — Modelos do canal (O4, O10; seção 6)

- **Arquivos:** novos `server/messengers/templates.ts` e teste; `server/identity/{db,messengers}.ts`, `server/messengers/operations.ts`, `server/routes/messengers.ts`, `shared/{messengers,identity/audit-events}.ts`, `src/locales/*`.
- **Banco:** `messenger_templates (channel, name, language, text_mark, category, reminder, by, at)`, chave `(channel, name, language)`, no máximo uma pendência por canal.
- **Produz:** `usableOn(channel)`; `rendered(template, values)`; `saysHowToStop(text)`, com as palavras de `blocks.ts`; operação `set_channel_templates`; `GET …/templates`.
- **Teste vermelho:** nenhum ligado ao nascer; só quem administra o canal liga; bot, script e turno recebem `wrong-path`; pausado, com botão, com mídia ou de autenticação não liga; texto ou categoria mudados desligam e dizem por quê; pendência com campo é recusada; campo com quebra de linha, vazio ou com 201 caracteres é recusado; duas pendências, não; quem só vê o canal recebe a contagem; auditoria e desfazer.
- **Commit:** `feat(integracoes-e-servicos): quem administra escolhe os modelos que os bots usam (2026-12-27-98)`.

### P6 — Janela e pendência (I9, O5, U3; seção 6)

- **Arquivos:** novos `server/messengers/reply-window.ts` e teste; `server/messengers/{outbox,gate,notices,db}.ts`, `src/locales/*`.
- **Banco:** só a tabela nova `reminders (conversation PRIMARY KEY, at)`, apagada com a conversa. A retida usa a `held` do P4, com `why = 'window'`: a linha da `outbox` continua `waiting`, e o `CHECK` de `state` não muda.
- **Consome:** `replyWindowMs`, `conversations.last_at` (hora em que a pessoa escreveu) e a pendência do P5.
- **Produz:** `openUntil(can, lastAt)`; na fila, a marca de retida, que a escolha da próxima pula e que não gasta tentativa; o motivo `window` só depois do prazo.
- **Teste vermelho:** 23h54 sai livre, 23h56 não; mensagem escrita há dois dias e recebida agora não abre janela; três respostas retidas geram uma pendência; a pessoa escreve, e as três saem na ordem, antes da resposta nova; prazo vencido falha com motivo e apaga o conteúdo; “parar” no meio falha tudo; sem pendência escolhida ou sem permissão, falha na hora; modelo sai mesmo com resposta retida antes dele; `window` inesperado cai no mesmo caminho; conexão com `replyWindowMs` nulo não muda; reiniciar no meio não manda segunda pendência; a pendência não traz nada do conteúdo.
- **Commit:** `feat(integracoes-e-servicos): resposta fora do prazo espera, e a pessoa é lembrada uma vez (2026-12-27-98)`.

### P7 — Falha depois do aceite (seção 8)

- **Arquivos:** `server/messengers/{outbox,supervisor}.ts`, `server/host/{messenger-host,messenger-outage}.ts`, `src/locales/*` e testes.
- **Produz:** `outbox.notDelivered(channel, id, why)`; o ouvinte de resultado recebe a mudança de `sent` para `failed`; aviso de limite por pagamento.
- **Teste vermelho:** falha tardia muda a linha, uma vez mesmo que o aviso se repita, avisa a web e o registro de inícios, e não envia de novo; duas falhas da mesma mensagem avisam uma vez; id de outro canal, desconhecido ou já apagado não faz nada; parte 2 de 3 que falha marca a mensagem; início que falhou depois continua contando no limite de insistência. Os três motivos novos (`template`, `held-back`, `payment`) vão no dado; o texto deles na tela é do P14.
- **Commit:** `feat(integracoes-e-servicos): mensagem aceita e não entregue aparece com o motivo (2026-12-27-98)`.

## Entrega C — início por modelo

### P8 — O bot escreve primeiro com modelo (O7; seção 6)

- **Primeiro:** ler o P7 e o P12 da 97 como ficaram na `main` e corrigir aqui os nomes. Faltando o P7, parar e avisar o Chefe.
- **Arquivos:** `server/messengers/{starts,same-text}.ts`, `server/host/messenger-order.ts`, `server/drivers/agents-write-first-tool.ts` e goldens, `src/locales/*`, e2e novo `server/messenger-template.e2e.test.ts`; a emenda da E8 na spec da 97.
- **Produz:** `StartRequest.template`; `write_first` aceita modelo e campos onde a conexão pede; o sim com o texto final; a declaração “concordou em receber”.
- **Teste vermelho:** contato novo com texto livre é recusado e o bot sabe por quê; modelo desligado, inexistente ou sem palavra de saída não vai a contato novo; trocar um campo pede outro sim; “me deu o contato” não basta neste canal; automação sem a declaração na autorização não inicia; o sexto contato novo com o mesmo modelo de utilidade sai; com o mesmo modelo de marketing, com campos diferentes, para a ligação; categoria desconhecida conta como marketing; limite do dia segura o de utilidade; com o mesmo texto livre, noutro canal, para; tudo isso no canal simulado, que tem `find`; com `find` nulo nada sai a telefone novo, e quem pediu fica sabendo; limite do dia, horário, insistência e “parar” valem; conversa na janela aceita texto livre; catálogo de ferramentas idêntico onde não há canal com modelo; bytes acrescentados no relatório.
- **Commit:** `feat(integracoes-e-servicos): bot inicia conversa com modelo aprovado (2026-12-27-98)`.

## Entrega D — a conexão

### P9 — Camada de chamada, serviço falso e abrir (O3; seções 9 e 10)

- **Arquivos:** novos `drivers/whatsapp-official{,-api}.ts`, `testing/fake-whatsapp-official.ts` e testes.
- **Consome:** o `fetch` seguro injetado; `DriverContext.{call,account,address,secrets}`.
- **Produz:** `createWhatsAppOfficial({ fetch }): MessengerDriver`; `call(method, path, body)`, com prazo de 30 s, 2 min para arquivo, e erro próprio com método e código; `calls.proves`.
- **O falso faz:** assina as chamadas, repete sem 200, guarda o endereço por aplicativo, conta e número, verifica por GET, cobra a janela, lista modelos, e responde qualquer erro da tabela, na hora ou depois.
- **Teste vermelho:** token recusado, número de outra conta, número sem registro, com e sem PIN; PIN usado uma vez, apagado e nunca repetido ao reabrir; endereço vazio ou nosso no aplicativo: aponta o número; de outro sistema em cada um dos três lugares, ou de outro canal no número: `in-use`, e nenhuma chamada que mude algo; desligar tira só o endereço que pôs; situação relida a cada hora encerra o limite; erro de rede não traz token; redirecionamento recusado; assinatura com maiúsculas, curta ou de outro corpo é recusada; `link` aponta para o número certo.
- **Commit:** `feat(integracoes-e-servicos): conexão do WhatsApp oficial abre e reconhece as chamadas (2026-12-27-98)`.

### P10 — Receber (seção 5)

- **Arquivos:** novo `drivers/whatsapp-official-news.ts` e teste; `drivers/whatsapp-official.ts`.
- **Produz:** `newsOf(body, phoneNumberId): { incoming: Incoming[]; settled: Settled[] }`; `media()`.
- **Teste vermelho:** cada linha da tabela da spec; mensagem sem telefone entra, sem identificador não; lote de 1.000 com um malformado; dois números na mesma chamada; ordem por hora em cada conversa; voz gravada, encaminhada e arquivo de som; escolha de botão e de lista volta com o texto inteiro; as duas formas de `renamed`, com e sem o anterior; gravação que falha no meio devolve erro, e a repetição completa o resto; item com mais de 8 dias é descartado, também `renamed` e situação; hora no futuro vale a da chegada; arquivo baixado só de destino permitido, com o endereço renovado quando vence, e parado no limite; bateria comum da entrada.
- **Commit:** `feat(integracoes-e-servicos): WhatsApp oficial recebe mensagens, arquivos e escolhas (2026-12-27-98)`.

### P11 — Enviar (seção 8)

- **Arquivos:** novo `drivers/whatsapp-official-send.ts` e teste; `drivers/whatsapp-official.ts`.
- **Produz:** `send`, `show` e o cálculo de ritmo.
- **Teste vermelho:** identificador vai em `recipient`, e nunca há `to`; 3 rótulos de 20 viram botões; 4 opções, rótulo de 21, rótulos iguais ou texto de 1.025 viram lista; título longo aparece inteiro na descrição; cada linha da tabela de erros, na resposta e no aviso; resposta perdida com e sem aviso em 20 s; segunda mensagem espera `delivered` ou 5 s; rajada de 46 espera sem gastar tentativa; arquivo vai por id; imagem fora da lista vai como documento; CSV e Markdown como texto simples; bateria comum inteira.
- **Commit:** `feat(integracoes-e-servicos): WhatsApp oficial envia texto, arquivos, botões e listas (2026-12-27-98)`.

### P12 — Modelos (seções 6 e 7)

- **Arquivos:** `drivers/whatsapp-official{,-send,-news}.ts` e testes.
- **Produz:** `templates()`, com todas as páginas; envio de modelo com campos por nome e por posição; `find`, que devolve nulo sem rede.
- **Teste vermelho:** lista com três páginas; botão, mídia e autenticação saem como não suportados; `find` devolve nulo sem chamada nenhuma; modelo recusado, pausado ou com campo a menos devolve `template`; campos na ordem certa nos dois formatos.
- **Commit:** `feat(integracoes-e-servicos): WhatsApp oficial lista e envia modelos (2026-12-27-98)`.

## Entrega E — de ponta a ponta e na tela

### P13 — Rotas, textos e ponta a ponta (Q29, Q32)

- **Arquivos:** `server/routes/messengers.ts`, `server/messengers/operations.ts`, `src/locales/*`; novos `server/messenger-whatsapp-official.e2e.test.ts` e `server/messengers/testing/whatsapp-official-hooks.mjs`; `registry.test.ts` (a linha pronta, fora do registro).
- **Teste vermelho:** `kinds` diz indisponível sem endereço HTTPS público, e cadastrar é recusado; endereço e código só a quem administra; os três exemplos; servidor morto entre receber e gravar, e entre enviar e saber; varredura de token, chave, PIN, código de verificação, telefone, identificador e texto em arquivos, bancos em bruto, log, auditoria e backup; canal pessoal proibido pela regra da empresa; transferência entre bots; guarda do núcleo.
- **Commit:** `feat(integracoes-e-servicos): WhatsApp oficial provado de ponta a ponta, fora do registro (2026-12-27-98)`.

### P14 — Tela (seção 9; Q29, N3)

- **Primeiro:** ler `src/components/studio/channels/` como a 87 entregou. Sem T19 e T20 na `main`, parar.
- **Arquivos:** `ConnectModal.tsx`, `ChannelNode.tsx`, `ChannelLink.tsx`; novos `ChannelTemplates.tsx` e teste; `src/locales/*`. As telas continuam sem citar o serviço: os textos vêm pelo tipo.
- **Teste vermelho:** passos da conexão na ordem, com endereço para copiar e sem segredo de volta; tipo indisponível diz por quê; família “Modelos” no nó, com estado, categoria e se serve ao primeiro contato; quem não vê o canal não vê nem a contagem; nada de grupo ou enquete; aviso ao ligar “o bot pessoal de quem escreve”; teclado, leitor de tela e celular.
- **Motivo da mensagem que não saiu** (vem do P7, decisão do Chefe em 2026-12-29). **Aceitação: a pessoa vê por que a mensagem não saiu, nos dois idiomas.** Aparece junto da mensagem, na tela que mostra a conversa do canal, só a quem já vê aquela conversa.
  - **Arquivos a mais:** `server/host/messenger-operator.ts`, a tela da conversa que a 87 entregou, `src/locales/*` e testes. Hoje `outOf` só diz o resultado do que uma pessoa escreveu; passa a dizer também o da resposta do bot.
  - **Teste vermelho:** `template`, `held-back` e `payment` têm texto próprio em inglês e português; todo valor de `LineNotOut` tem texto, e um novo sem texto quebra o teste; a falha tardia troca “enviada” pelo motivo sem recarregar a página; quem não vê a conversa não recebe o motivo.
- **Prova no Chrome:** contra o serviço falso, com captura.
- **Commit:** `feat(interface-e-desktop): conectar WhatsApp oficial e escolher modelos no Studio (2026-12-27-98)`.

## Entrega F — real

### P15 — Registro e prova real — **com o usuário presente**

- **Antes, tudo:** U1 respondida (a U4 não trava este passo); U2 com hora marcada pelo Chefe; disco do servidor conferido, se houver contato de fora; endereço HTTPS público.
- **Na VM de desenvolvimento:** só com o celular do próprio usuário. Nenhum contato de fora.
- **Faz:** roteiro em `.superpowers/sdd/2026-12-27-98-whatsapp-oficial/prova-real.md`, com a lista “Prova real” e os pontos N1 a N7 da spec, cada um com o que muda se for falso. Token, chave e PIN digitados pelo usuário na web. Cada divergência vira correção no serviço falso, com teste vermelho, e só então na conexão. A linha entra em `registry.ts` com a prova passada.
- **Ao fim:** o usuário decide se revoga o token.
- **Commit:** `feat(integracoes-e-servicos): WhatsApp oficial disponível como canal (2026-12-27-98)`.

### P16 — Fechamento

Charter de Integrações, tabela do contrato na spec da 84 (inclui “sem grupos”, O8), frase da spec da 95, guia de instalação, registro, ledger e relatório em `.superpowers/sdd/2026-12-27-98-whatsapp-oficial/`.

## Entrega G — só com o sim do usuário à U4

### P17 — Contato cadastrado e início por telefone (U4, A11; seção 7)

**Sem o sim, este passo não existe:** nada dele é escrito, nem o contrato. Com o sim, registrar a resposta antes de começar.

- **Arquivos:** `server/messengers/{driver,db,who,starts,rename,operations}.ts`, `drivers/simulated.ts`, `testing/{contract,fake-whatsapp-official}.ts`, `drivers/whatsapp-official{,-send,-news}.ts`, `server/host/messenger-order.ts`, `server/routes/messengers.ts`, `shared/{messengers,identity/audit-events}.ts`, `src/components/studio/channels/*`, `src/locales/*` e testes; a emenda ao passo 2 da seção 3 na spec da 97.
- **Banco, `messengers.db`:** `provisional (contact PRIMARY KEY, by, at)`, com quem cadastrou, e `contact_phones (channel, ref, contact)`, com o telefone só como marca embaralhada. Somem com o contato. O número da versão é dado pelo Chefe no dia.
- **Produz:** `MessengerConnection.byPhone?(phone): { id: string; conversation: string }`, sem rede e nunca junto de um `find` que consulta; operação `add_contact`, só pela web, por quem administra o canal, um por chamada; `contactByPhone(channel, phone)`.
- **Teste vermelho:** telefone fora do cadastro não sai; bot, script e turno não cadastram; lista é recusada pelo formato; só modelo com palavra de saída vai ao provisório; limite do dia, insistência, horário, “parar” pelo telefone e registro valem; provisório nunca se vincula; telefone já conhecido usa o contato dele; vai em `to`, nunca com `recipient`; primeiro aviso com identificador gera um `renamed`, e só um; a pessoa responde antes do aviso: `renamed` antes da mensagem; número brasileiro devolvido com outro prefixo encontra a mesma conversa; número inexistente falha depois, com `gone`, e quem pediu é avisado; conexão sem `byPhone` segue a 97 sem mudar; nenhum telefone no log.
- **Prova real:** com o usuário presente, para um celular dele.
- **Commit:** `feat(integracoes-e-servicos): WhatsApp oficial inicia conversa com contato cadastrado (2026-12-27-98)`.

## Efeitos e segurança

| Assunto | Efeito |
| --- | --- |
| Dados | duas tabelas novas no `identity.db` e duas no `messengers.db`, sem conversão nem tabela refeita; com o P17, mais duas no segundo. Servidor antigo recusa abrir a versão nova, como já faz |
| Exclusão | conteúdo retido pela janela some da fila no prazo da U3; o retido por troca de número, em 24 h, o prazo que a fila já tem |
| Rede, entrada | um caminho novo no receptor público que já existe |
| Rede, saída | `graph.facebook.com` e `lookaside.fbsbx.com`, só com canal ligado |
| Permissão | nenhuma nova; configurar continua só na web |
| Dependência, serviço, plugin | nenhum |
| Serviço real | só no P15 |

**Desfazer:** tirar a conexão do registro. Canais e modelos escolhidos ficam, sem conectar. A porta passa a responder como a um canal que não existe.

## Verificação e entrega

Testes focados por passo, catracas, `tc` e lint. O gate completo segue a regra da fila. Commits locais; push e PR são do Chefe. Divergência entre o plano e o código: parar e perguntar.
