# Plano — Canais C2: Telegram (2026-12-27-94)

**Aprovado pelo Chefe em 2026-12-28, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).** [Spec](../specs/2026-12-27-canal-do-telegram.md), aprovada · [ADR 0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md) · [registro](../../../changes/registro/2026-12-27-94.md).

**Objetivo:** ligar bots do Telegram como canais do DmzBot, com o contrato e o núcleo da 84.

**Arquitetura:** três acréscimos ao núcleo, numa entrega própria; depois, a conexão em `server/messengers/drivers/`, provada contra um Telegram falso local. **Stack:** a do projeto. Nenhum pacote novo (U1).

## Restrições globais

- TDD: teste vermelho lido, implementação mínima, verde, commit. Motor falso e Telegram falso. Nenhum teste chama `api.telegram.org`; token de teste é inventado e montado em execução.
- O token nunca vai a log, erro, rota, auditoria, commit ou argumento de processo. Nenhum erro de rede sai da camada de chamada como veio.
- Fora de `drivers/`, `testing/` e do registro, nada cita o Telegram (`core.guard.test.ts`).
- A conexão só entra em `registry.ts` no P8, depois das travas da spec.
- `server/index.ts` não é tocado. Arquivo novo tem até 1.000 linhas. Código e comentários em inglês; textos em `en.json` e `pt-br.json`.
- Valores: espera de leitura 50 s; prazo de uma chamada 30 s e de um arquivo 2 min; texto 4096; legenda 1024; baixar 20 MB; foto 10 MB; demais 50 MB; 10 botões; 1 envio por segundo por conversa e 30 por canal; 429 sem prazo, 5 s; 409 tolerado por 1 min; 5 falhas de gravação até `down`; `cursor` ignorado com mais de 6 dias.

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc` e `vaga pnpm lint`. Cada passo termina com os testes dele e os de quem importa os arquivos tocados verdes, e `tc` limpo.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| número da atualização sorteado depois de uma semana parado | nenhuma mensagem é confirmada sem ser lida | P5 |
| atualização malformada | não trava o canal | P5 |
| banco não grava | segura a ordem e nada some | P5 |
| token trocado por outro bot | mensagem nova não parece repetida | P5 |
| erro de rede com o endereço | token ausente do erro e do log | P3 |
| resposta do Telegram perdida depois de enviar | `unknown`, não `later` | P6 |
| texto de fora com HTML ou Markdown | sai literal, sem link escondido | P2 |
| aplicativo modificado manda dado de botão falso | não vira escolha | P7 |

## Passos

| Passo | Em uma linha | Depende | Entrega |
| --- | --- | --- | --- |
| P1 | Três acréscimos ao núcleo (feito pela exec-84b) | — | A |
| P2 | Texto com entidades | — | B |
| P3 | Camada de chamada e Telegram falso | — | B |
| P4 | Abrir, estado e link | P1, P3 | C |
| P5 | Receber | P4 | C |
| P6 | Enviar e baixar | P2, P4 | C |
| P7 | Botões | P5, P6 | C |
| P8a | Provas pelas rotas, com o Telegram fora do registro | P7; 84 (P8, P10, P12, P15) | D |
| P8b | Transferência e linha do registro pronta | P8a; 84 P11 | D |
| P9 | Prova com bot real | 87 T20; hora combinada pelo Chefe (U2: sim); disco conferido (U3) | D |
| P9b | Telegram no registro de canais | P9; disco do servidor conferido (U3) | D |
| P10 | Fechamento | P9b | D |

**Entregas.** A vai à `main` antes de C começar. B não depende de A e pode andar ao lado. C entra na `main` sem ligar nada, porque a conexão ainda não está no registro. Disputados: `src/locales/*` no P1 e no P8; `driver.ts`, `db.ts`, `intake.ts` e `testing/contract.ts` no P1.

### P1 — Três acréscimos ao núcleo (T2)

- **Arquivos:** `server/messengers/{driver,db,secrets,supervisor,invites,intake,notices}.ts`, `server/messengers/drivers/simulated.ts`, `server/messengers/testing/contract.ts`, `server/host/{messenger-host,messenger-outage}.ts`, `src/locales/{en,pt-br}.json` e os testes ao lado.
- **Produz:**
  - `DriverContext.address(value: string): void` e `MessengerRef.address?: string`. Tabela `addresses (channel PRIMARY KEY, sealed)`, apagada com a credencial. `link(channel, text)` lê `channel.address`.
  - `RefusedBecause = "banned" | "signed-out" | "credentials" | "in-use"`.
  - `Incoming` de `message` ganha `unsupported?: "sticker" | "location" | "contact" | "poll" | "other"`; `IntakeNotice` ganha `"unsupported"`.
  - `ContractRig` ganha `ids?: { conversation(name: string): string; sender(name: string): string }`. Hoje a bateria exige que a conversa se chame `c1`, e no Telegram os ids são números; sem `ids`, vale o nome.
- **Banco:** `SCHEMA_VERSION` 2. Ao abrir um arquivo na versão 1, numa transação: recria `refusals` com os quatro motivos, copiando as linhas, e cria `addresses`.
- **Teste vermelho:** arquivo na versão 1, com canal, vínculo e recusa, abre na 2 sem perder nada, e uma queda no meio deixa a 1 inteira; o endereço não aparece nos bytes do banco nem no log, volta depois de reiniciar e some ao trocar a credencial; conexão já fechada não grava endereço; `in-use` persiste, não reabre sozinha e avisa o administrador com texto próprio; mensagem só com `unsupported` gera um aviso e nenhum turno, e de desconhecido recebe só a recusa de sempre; com texto junto, o texto segue. O simulado e a bateria exercem os três.
- **Commit:** `feat(integracoes-e-servicos): conexão informa endereço, recusa por uso e tipo não aceito (2026-12-27-94)`.

### P2 — Texto com entidades (T3)

- **Arquivos:** novo `server/messengers/drivers/telegram-text.ts` e teste.
- **Produz:** `toTelegram(markdown: string): { text: string; entities: Entity[] }`, com `Entity = { type: "bold" | "italic" | "strikethrough" | "code" | "pre" | "text_link"; offset: number; length: number; url?: string; language?: string }`; `fromTelegram(text: string, entities: readonly RawEntity[] | undefined): string`.
- **Teste vermelho:** negrito, itálico, riscado, código, bloco com linguagem, título e link dão texto e posições exatas, em UTF-16, com emoji antes e dentro; marca sem par, `<b>` e `&` saem literais; link que não é `http` ou `https` vira texto; código não contém outra entidade; o texto nunca fica maior que o original, em 1.000 entradas geradas; 1 MB de marcas repetidas leva tempo proporcional; na volta, endereço escondido aparece entre parênteses e entidade com posição absurda é ignorada.
- **Commit:** `feat(integracoes-e-servicos): Markdown em texto com entidades do Telegram (2026-12-27-94)`.

### P3 — Camada de chamada e Telegram falso

- **Arquivos:** novos `server/messengers/drivers/telegram-api.ts`, `server/messengers/testing/fake-telegram.ts` e testes.
- **Consome:** `SafeFetch` de `server/safe-fetch.ts`, com `maxRedirects: 0`.
- **Produz:** `createTelegramApi({ token: () => string, fetch: SafeFetch, signal }): { call<T>(method: string, body: object, options?: { timeoutMs?: number; file?: OutMedia & { field: string } }): Promise<Answer<T>>; download(path: string, to: MediaSink): Promise<void> }`, com `Answer<T> = { ok: true; result: T } | { ok: false; code: number; retryAfterMs?: number; missing?: "chat" | "formatting" } | { ok: false; code: "not-sent" | "in-doubt" }`. `TelegramCallError` traz só método e código. `createFakeTelegram()` devolve um `SafeFetch` que responde na memória, sem abrir porta, e os controles do teste.
- **Teste vermelho:** token ausente da mensagem, do `stack`, do `cause` e do `inspect` de todo erro, em falha de nome, conexão recusada, corte no meio, prazo e resposta que não é JSON; antes de conectar é `not-sent`, depois é `in-doubt`; redirecionamento não é seguido; `retry_after` vira milissegundos; arquivo enviado em partes, sem ler tudo antes; download para no primeiro byte acima do limite; outro destino que não `api.telegram.org` é recusado; método fora da lista do falso faz o teste falhar.
- **Commit:** `feat(integracoes-e-servicos): chamada à Bot API sem token em erro, e Telegram falso (2026-12-27-94)`.

### P4 — Abrir, estado e link (T1)

- **Arquivos:** novo `server/messengers/drivers/telegram.ts` e teste.
- **Produz:** `createTelegram({ fetch, now? }): MessengerDriver`, com `kind: "telegram"`, `setup: [{ name: "token", secret: true }]`, `can` como na tabela da spec, `identitySpace: () => "telegram"` e `link` em `https://t.me/<endereço>?start=<código>`.
- **Teste vermelho:** token recusado dá `credentials`; webhook ativo dá `in-use`, sem chamar `deleteWebhook` e sem o endereço dele em log ou erro; dois canais com o mesmo bot: o segundo dá `in-use` e o primeiro continua; `getMe` informa o endereço a cada abertura; `link` sem endereço, ou com código fora de `[A-Za-z0-9_-]{1,64}`, é nulo; nenhum método que mude o bot é chamado; aberta e abortada no meio, rejeita e libera o bot para outro canal.
- **Commit:** `feat(integracoes-e-servicos): conexão do Telegram abre e diz seu estado (2026-12-27-94)`.

### P5 — Receber

- **Arquivos:** `server/messengers/drivers/telegram.ts`; novo `server/messengers/drivers/telegram-updates.ts` e testes.
- **Produz:** `readUpdate(update: unknown, bot: { id: number; username: string }): { is: "news"; message: Incoming } | { is: "nothing" } | { is: "unreadable"; type: string }`, pura.
- **Teste vermelho:**
  - Tradução: cada linha da tabela da seção 5 da spec; de outro bot, de canal ou em nome de grupo é `nothing`; `via_bot` conta como encaminhada; edição sem data é ignorada; `/start <código>` não traz texto.
  - Malformada: sem autor legível é `unreadable`, só o tipo vai ao log e as seguintes entram; com autor, é `unsupported`; o canal segue `on`. 500 atualizações com campos trocados ou ausentes nunca lançam.
  - Gravação: falha segura a ordem e oferece a mesma com o mesmo id; na quinta, `down`; ao voltar, nada sumiu.
  - Confirmação: `offset` só na chamada depois de gravar; número menor que o anterior é entregue; `cursor` com 7 dias é ignorado.
  - Outro bot no mesmo canal, com os mesmos `message_id`: tudo entra.
  - 409 por menos de um minuto continua; por mais, `in-use`. 401, `credentials`. Rede ou 5xx, `down`.
- **Commit:** `feat(integracoes-e-servicos): mensagens do Telegram chegam em ordem e sem perda (2026-12-27-94)`.

### P6 — Enviar e baixar

- **Arquivos:** `server/messengers/drivers/telegram.ts`; novo `server/messengers/drivers/telegram-send.ts` e testes.
- **Teste vermelho:** cada linha da tabela de respostas da seção 8 da spec; foto, voz ou áudio recusado pelo formato vai como documento, uma vez; legenda acima de 1024 é `too-large` sem chamada; formatação recusada reenvia uma vez sem entidades; prévia de link desligada em todo envio; conversa de outro bot é `gone`; 5 envios seguidos à mesma conversa saem espaçados sem nenhum `later`, e outra conversa não espera por eles; `getFile` acima do limite dá `MediaTooLargeError`; `show("typing")` com falha não lança, e `show("read")` não chama nada; fechar no meio dá `unknown`, e depois `later`.
- **Bateria comum:** roda inteira contra o falso, inclusive nota gravada, nota encaminhada e arquivo de som. Depende de essas marcas terem chegado à `main` (`330bd32b5e`).
- **Commit:** `feat(integracoes-e-servicos): respostas e arquivos pelo Telegram (2026-12-27-94)`.

### P7 — Botões (Q12)

- **Arquivos:** `telegram-updates.ts`, `telegram-send.ts` e testes.
- **Teste vermelho:** opção com 200 caracteres vai e volta inteira, porque o dado é só a posição; o toque chega com a escolha e o id da pergunta; `answerCallbackQuery` só depois de gravado; falha nele ou ao retirar os botões não muda a escolha; posição falsa, dado estranho e mensagem inacessível não viram escolha e mostram o aviso; toque repetido entra uma vez.
- **Commit:** `feat(integracoes-e-servicos): perguntas simples respondidas por botão no Telegram (2026-12-27-94)`.

### P8 — Registro, textos e ponta a ponta

- **Adiantado em 2026-12-28 (pedido do Chefe):** textos em português e inglês, e `server/messenger-telegram.e2e.test.ts` com os três exemplos, um contato de fora, as quedas, a parada normal e a varredura. A conexão entra só no servidor do teste (`server/messengers/testing/telegram-hooks.mjs`); o registro não mudou, porque o plano não prevê chave desligada e a trava das partes da 84 continua. **Falta:** registro; conectar, convidar e a regra do canal pessoal pelas rotas do servidor, que a 84 liga no P10; bloqueio e transferência; convite vencido; modal no Chrome.
- **Emenda de ordem (Chefe, 2026-12-28).** O P8 esperava o modal da 87, e o modal (T20 da 87) esperava a 94. O que se constrói não muda; a ordem passa a ser P8a, P8b, T20 da 87, P9 e P10:
  - **P8a, já:** conectar, convidar, convite vencido, bloquear, apagar contato e a regra do canal pessoal, pelas rotas do servidor, em `server/messenger-telegram-routes.e2e.test.ts` (novo). O Telegram continua fora do registro.
  - **P8b, com o P11 da 84 na `main`:** a transferência no ponta a ponta e a linha do registro pronta, mas sem valer em produção enquanto o disco do servidor não for conferido (U3). Como o T20 e os testes enxergam o Telegram até lá é proposta do P8b ao Chefe; chave de configuração nova só com o sim dele.
  - **P8b, como ficou (2026-12-28):** transferência em `server/messenger-telegram-routes.e2e.test.ts`. A linha pronta é `createTelegram({ fetch: safeFetch })`, montada por `registry.test.ts`, que falha se ela entrar no registro antes da U3. Sem chave nova: o T20 e os testes veem o Telegram por `telegram-hooks.mjs`.
  - **Tela:** a conferência do modal no Chrome, contra o Telegram falso e com captura, passa ao T20 da 87, que depende só do P8b.
- **Antes do P8b:** conferir na `main` o P11 da 84. Faltando, parar e avisar o Chefe.
- **Arquivos:** `server/messengers/registry.ts`; `src/locales/*`; novo `server/messenger-telegram.e2e.test.ts`.
- **Costura do teste:** o servidor de teste troca só o `fetch` da conexão pelo falso, por injeção na montagem. Não há variável de ambiente que mude o destino em produção.
- **Teste vermelho:** os três exemplos da spec; convite aberto por outra pessoa, nos quatro casos da seção 6; servidor derrubado entre receber e gravar e entre enviar e saber que enviou; varredura do token, do id e do nome de teste em arquivos, bancos em bruto, log, auditoria e backup; canal pessoal proibido ou restrito ao Telegram (Q41); a guarda do núcleo segue verde.
- **Commit:** `feat(integracoes-e-servicos): Telegram disponível como canal (2026-12-27-94)`.

### P9 — Prova com bot real (U2)

O usuário disse sim em 2026-12-28: “Prova final do Telegram com um bot real de teste, com o token digitado por você? Recomendo sim, no fim da 94.” Resposta: “Todas recomendações”. O Chefe avisa a hora. No ambiente funcional, com bot criado por ele e token digitado por ele na web. Roteiro: a lista “Prova real” da spec. Cada divergência vira correção no falso, com teste vermelho, antes da correção na conexão. A nota de voz encaminhada sem autor responde ao fato por trás da U4. O token é revogado no @BotFather ao fim, se o usuário quiser.

- **Passo a passo:** [prova-real.md](../../../../.superpowers/sdd/2026-12-27-94-telegram/prova-real.md), com o que falta antes, o que se espera de cada passo e as três dúvidas que só a prova responde.
- **O que falta antes:** a T20 da 87, a hora com o usuário e a linha do Telegram no registro, que é mudança de código feita por quem executa o P9.
- **Onde (U3, decidida pelo usuário em 2026-12-28):** na VM de desenvolvimento, só com bot de teste e sem contato de fora. O servidor que receber canais de verdade precisa de disco cifrado, com a chave à parte.

### P9b — Telegram no registro de canais

Emenda do Chefe de 2026-12-29, revisável pelo usuário. A linha não tinha passo próprio. Na `main`, ela mostra o Telegram a quem administra canais em toda instalação atualizada; por isso vem depois da prova. Para a prova, a linha vale só na versão que o Chefe põe no ambiente funcional.

- **Condição que já existe:** o teste do registro manda mudar a lista só depois de conferido o disco de quem roda o servidor (U3). Nada mais no produto impede hoje um contato de fora num disco sem cifra.
- **Arquivos:** `server/messengers/registry.ts` (a linha `createTelegram({ fetch: safeFetch })` e o comentário), `server/messengers/registry.test.ts`, registro e ledger.
- **Teste vermelho:** o caso “ships without Telegram, whose line is ready” vira o contrário: `kinds` é `["simulated", "telegram"]`, e falha antes da linha. As divergências achadas no P9 já têm teste contra o Telegram falso. `server/messenger-telegram.e2e.test.ts` e `server/messenger-telegram-routes.e2e.test.ts` passam pelo registro real, com o falso só no `fetch`. A guarda do núcleo segue verde.
- **Commit:** `feat(integracoes-e-servicos): Telegram no registro de canais (2026-12-27-94)`.

### P10 — Fechamento

Charter de Integrações, tabela do contrato na spec da 84, registro, ledger e relatório em `.superpowers/sdd/2026-12-27-94-telegram/`. **Condição (U3), que vale também para o P16 da 84:** antes de um canal real aceitar contato externo, conferir a proteção do disco do servidor onde ele roda e levar o resultado ao usuário. Pergunta: “Conferir a cifra do disco antes de ligar canal com contato externo, pelos termos do Telegram? Recomendo sim.” Resposta, em 2026-12-28: “Todas recomendações”. A U4 (“Nota de voz encaminhada sem autor conta como fala da pessoa? Recomendo manter.”) teve a mesma resposta e fica como está.

## Efeitos e segurança

| Assunto | Efeito |
| --- | --- |
| Dados | banco de canais da versão 1 para a 2, no P1, sem perda. Um servidor antigo recusa abrir a versão 2, como a 84 já prevê |
| Rede | um destino novo, `api.telegram.org`, só com canal ligado |
| Dependência, serviço, plugin | nenhum |
| Serviço real | só no P9 |
| Fora deste plano | grupos, bot que escreve primeiro, telas, e a confirmação do convite na web, que é da 84 |

**Desfazer:** tirar a conexão do registro. O cadastro fica, sem conectar.

## Verificação e entrega

Testes focados por passo, catracas, `tc` e lint. O gate completo fica para a entrega final da fila, como o projeto decidiu. Quatro PRs, um por entrega. Commits locais; push e PR são do Chefe. Divergência entre o plano e o código: parar e perguntar.
