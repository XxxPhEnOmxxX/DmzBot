# Plano — Canais C3: WhatsApp via QR Code (2026-12-27-95)

**Aprovado pelo Chefe em 2026-12-28, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).** [Spec](../specs/2026-12-27-canal-do-whatsapp-por-qr-code.md) · [ADR 0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md) · [registro](../../../changes/registro/2026-12-27-95.md).

- **W1 a W9:** aceitas pelo Chefe em 2026-12-28, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).
- **U1, U2, U3 e U5:** aceitas pelo usuário em 2026-12-28. A prova real (P10) é com ele presente, e a conferência do disco (U4) continua antes do primeiro contato externo.
- **P0:** não depende do usuário.

**Objetivo:** ligar números de WhatsApp como canais do DmzBot, por QR Code ou por código, com o contrato e o núcleo da 84.

**Arquitetura:** seis acréscimos ao núcleo, antes e à parte; depois, a conexão em `server/messengers/drivers/`, com a biblioteca numa linha própria por canal, provada contra um WhatsApp falso local. **Stack:** a do projeto, mais o Baileys (U1).

## Onde cada resposta do usuário trava

**Nada aqui trava mais.** Em 2026-12-28 o usuário aceitou todas as recomendações ([respostas do usuário](../../../changes/decisions/2026-12-28-respostas-dos-canais.md)). A tabela fica como histórico, e onde o plano diz “com U…”, a parte está liberada.

| Pergunta | Sem o sim | O que segue andando |
| --- | --- | --- |
| U1, biblioteca | P1 a P11 não começam; nada é instalado | P0 |
| U2, termos e risco | P9 não começa; a conexão não aparece no produto | P0 a P8, sem ligar nada |
| U3, número descartável | P10 não começa, e a mudança não fecha | P0 a P9 |
| U4, disco (já vale) | nenhum canal real aceita contato externo | tudo o mais |
| U5a e U5b, restaurar e remover | a parte correspondente do P8 não entra | o resto |
| U5c, cópia do enviado | a cópia fica só na memória; depois de reiniciar, o reenvio não é atendido | P6, com essa diferença |
| U5d, segredos antigos | os segredos ficam enquanto a sessão durar | P5, com essa diferença |

## Restrições globais

- TDD: teste vermelho lido, implementação mínima, verde, commit. Motor falso e WhatsApp falso. Nenhum teste sai da máquina; número, nome e chave de teste são inventados.
- Sessão, QR Code e código nunca vão a log, erro, rota, auditoria, commit ou argumento de processo. A biblioteca só recebe o registrador filtrado.
- Só `whatsapp-qr.worker.ts`, o que ele importa e o falso carregam a biblioteca. Uma guarda confere.
- Fora de `drivers/`, `testing/` e do registro, nada cita o WhatsApp (`core.guard.test.ts`). O nome WAHA não aparece no código nem nos textos.
- Versão exata, sem `^`, também das dependências principais, pelo `pnpm-lock.yaml`. Nenhum pacote opcional.
- `server/index.ts` não é tocado. Arquivo novo tem até 1.000 linhas. Código e comentários em inglês; textos em `en.json` e `pt-br.json`.
- Valores: resposta do servidor à linha 10 s; aceite do WhatsApp 20 s; 5 falhas de gravação até `down`; conteúdo que não vem, 2 min; “digitando” 1 s a cada 25 caracteres, de 1 a 12 s; espera de 30 a 60 s; 4 por contato por hora; contatos novos de 2 a 20 em 14 dias; espera de ritmo até 24 h; cópia do enviado 7 dias; segredos de mensagem 30 dias; texto 65 536; mídia 16 MB e documento 100 MB.

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc` e `vaga pnpm lint`. Cada passo termina com os testes dele e os de quem importa os arquivos tocados verdes, e `tc` limpo.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| processo morto entre abrir e entregar | nenhuma mensagem some nem se repete | P1 |
| transação recusada vira erro para a biblioteca | a linha é encerrada sem confirmar | P1 |
| sessão gravada pela metade | tudo ou nada | P0a, P1 |
| linha antiga e nova ao mesmo tempo | a antiga encerra antes | P1, P4 |
| número reciclado herda vínculo | telefone nunca identifica | P2, P5 |
| `sent` dito antes do aceite | `unknown` até o WhatsApp aceitar | P6 |
| espera de ritmo dada como falha, ou segurando uma resposta | não gasta tentativa; a resposta passa | P0b, P3 |
| QR Code gerado para sempre | `unpaired`, e para | P0a, P4 |
| nome permitido que resolve para dentro da rede | recusado na hora da conexão | P1, P7 |
| chave no log da biblioteca | só nível e código passam | P1 |

## Passos

| Passo | Em uma linha | Depende | Entrega |
| --- | --- | --- | --- |
| P0a | Sessão em lote, `unpaired` e relógio do pareamento (A1, A2, A5) | — | A1 |
| P0b | Conta limitada e espera de ritmo (A3, A4) | P0a | A2 |
| P0c | Troca de conta e reconfirmação (A6) | P0a | A3 |
| P1 | Biblioteca, linha própria e **prova de queda do diário** | **U1**; P0a | B |
| P2 | O que chega, traduzido para o contrato | P1 | C |
| P3 | Proteção do número | U1; P0b, P0c | C |
| P4 | Conectar, estados e troca de número | P1, P0b, P0c | C |
| P5 | Receber | P2, P4 | D |
| P6 | Enviar | P3, P4 | D |
| P7 | Mídia e voz | P5, P6 | D |
| P8 | Imagem do servidor, restaurar e remover | P4; **U5a, U5b** | D |
| P9 | Registro, textos e ponta a ponta | **U2**; P0 a P8; 84 (P8, P10, P11, P12, P15); telas da 87 | E |
| P10 | Prova com número descartável | **U3**; P9; hora combinada pelo Chefe | E |
| P11 | Fechamento | P10; disco conferido (U4) | E |

**Entregas.** Sete PRs: A1, A2, A3, B, C, D e E. As três A não mudam nada para quem usa. B a D entram na `main` sem ligar nada, porque a conexão ainda não está no registro.

**Em paralelo.** Depois do P0a, P0b e P0c podem ter duas executoras, juntando um por vez, porque dividem `driver.ts`, `supervisor.ts` e o simulado. Com U1, o P1 anda ao lado de P0b e P0c. Depois do P1, P2, P3 e P4 correm lado a lado, em arquivos diferentes. Depois, P5 e P6; P8 ao lado deles. O caminho mais longo é P0a → P1 → P4 → P6 → P7 → P9 → P10.

**Se o P1 falhar, tudo para.** A spec volta ao Chefe antes de P2 a P11. P0 continua valendo, porque não depende do encaixe.

### Arquivos disputados com a 84

P8, P10 e P11 da 84 estão em execução, segundo o Chefe. Em 2026-12-28 nenhuma worktree tinha mudança à frente da `main` em `server/messengers/`; a coluna da 84 vem do plano dela. **Antes de cada parte do P0**, atualizar a branch, conferir de novo e combinar com as donas.

| Arquivo | P0a | P0b | P0c | 84 |
| --- | --- | --- | --- | --- |
| `server/messengers/driver.ts` | x | x | x | — |
| `server/messengers/db.ts` | x | — | — | P10 e P11, se precisarem de tabela |
| `server/messengers/secrets.ts` | x | — | x | — |
| `server/messengers/supervisor.ts` | x | x | x | P10 liga o `changed` dele |
| `server/messengers/outbox.ts` | — | x | — | P8, P10 e P11 a consomem |
| `server/messengers/intake.ts` | — | — | x | P8, P10 e P11 |
| `server/messengers/{operations,notices}.ts` | — | x | x | P10 |
| `server/host/messenger-outage.ts` | x | x | — | — |
| `server/host/messenger-host.ts` | — | — | x | P8, P10 e P11 |
| `server/identity/messenger-people.ts`, `server/routes/my-messengers.ts` | — | — | x | — |
| `server/identity/route-permissions.ts` | — | — | x | P11 |
| `src/locales/*` | x | x | x | P8 e P10 |
| `server/messengers/drivers/simulated.ts`, `testing/contract.ts` | x | x | x | — |

Ordem proposta: P0a e P0b entram quando prontos, porque quase não encostam na 84. **P0c espera P8 e P10 da 84 na `main`**, porque muda o mesmo trecho da entrada. `blocks.ts`, `contacts.ts` e `owner.ts` não são tocados aqui. O P0c tocou `gate.ts`, `who.ts` e `outbox.ts`: a reconfirmação vale por canal.

### P0a — Sessão em lote, `unpaired` e relógio do pareamento (A1, A2, A5)

- **Arquivos:** `server/messengers/{driver,db,secrets,supervisor}.ts`, `server/messengers/drivers/simulated.ts`, `server/messengers/testing/contract.ts`, `server/host/messenger-outage.ts`, `src/locales/{en,pt-br}.json` e os testes ao lado.
- **Produz:**
  - `DriverContext.session: { read(names: readonly string[]): Map<string, Buffer>; names(kind: string): string[]; commit(change: { write?: readonly SessionEntry[]; remove?: readonly string[] }): void }`, com `SessionEntry = { name: string; value: Buffer; conversation?: string; until?: number }`. O nome tem a forma `tipo/id`.
  - `RefusedBecause` com `"unpaired"`, sem aviso ao administrador.
- **Banco:** `SCHEMA_VERSION` 3, numa transação só, já com tudo o que P0b e P0c usam:
  - `sessions (channel, kind, ref, conversation, until, sealed)`, chave `channel, ref`; `kind` e `ref` são referências, e o nome vai em `sealed`;
  - gatilho que apaga as linhas de uma conversa quando ela é apagada: assim “apagar contato”, do P10 da 84, as leva sem mudar;
  - `accounts (channel, ref, changed_at, sealed)` e `reconfirmed (channel, ref, at)`;
  - `refusals` recriada com o motivo novo.
- **Teste vermelho:** arquivo na versão 2, com canal, segredo, endereço e recusa, abre na 3 sem perder nada, e uma queda no meio deixa a 2 inteira; `commit` com falha na última escrita não grava nenhuma; processo morto no meio de um `commit` de 800 linhas volta com todas ou nenhuma; nome, valor e conversa ausentes dos bytes do banco; linha vencida não é lida e é apagada; `replace`, `endSession`, `forget` e `keepOnly` apagam as linhas do canal e só dele; conexão já fechada não grava; `unpaired` persiste, não reabre e não avisa; pareamento de 11 minutos não avisa queda, e canal que esteve no ar e caiu avisa aos 10.
- **Prova extra:** tempo de `commit` com 1, 10 e 800 linhas, no relatório.
- **Commit:** `feat(integracoes-e-servicos): sessão de canal gravada em lote e pareamento que vence (2026-12-27-95)`.

### P0b — Conta limitada e espera de ritmo (A3, A4)

- **Arquivos:** `server/messengers/{driver,supervisor,outbox,operations,notices}.ts`, `server/messengers/drivers/simulated.ts`, `server/messengers/testing/contract.ts`, `server/host/messenger-outage.ts`, `src/locales/*` e testes.
- **Produz:** `{ is: "on"; limited?: { until: number | null } }`; `{ is: "later"; afterMs: number; paced?: true }`. A hora em que a espera começou vai no valor selado da saída, sem coluna nova.
- **Teste vermelho:** 20 esperas de ritmo seguidas não perdem a mensagem; 24 horas de espera falham com o motivo; `later` comum continua gastando tentativa; resposta na mesma conversa sai antes da mensagem que espera; bloqueio pedido durante a espera ainda corta; reinício não recomeça a contagem; `limited` avisa uma vez, encerra ao acabar e o canal continua entregando respostas.
- **Commit:** `feat(integracoes-e-servicos): canal limitado e espera que não conta como falha (2026-12-27-95)`.

### P0c — Troca de conta e reconfirmação (A6, L11)

- **Espera:** P8 e P10 da 84 na `main`.
- **Arquivos:** `server/messengers/{driver,secrets,supervisor,intake,operations,notices}.ts`, `server/messengers/drivers/simulated.ts`, `server/messengers/testing/contract.ts`, `server/identity/{messenger-people,route-permissions}.ts`, `server/host/messenger-host.ts`, `server/routes/my-messengers.ts`, `src/locales/*` e testes.
- **Produz:**
  - `DriverContext.account(id: string): { read(): Buffer | null; write(value: Buffer): void }`.
  - A entrada pergunta, antes do turno, se o vínculo precisa ser reconfirmado; a saída faz o mesmo com o que o bot inicia.
  - A confirmação e a recusa na web, na sessão da própria pessoa, pelo mesmo caminho do convite.
- **Teste vermelho:** a mesma conta, inclusive depois de encerrada e pareada de novo, não muda nada; conta nova conserva ligações e permissões e segura todo vínculo do canal, sem tocar nos outros canais; a pessoa recebe um aviso só, e nenhum turno roda até o sim; recusar desfaz o vínculo; outra pessoa não confirma por ela; vínculo feito depois da troca não pede nada; conta diferente numa abertura que ninguém pediu dá `signed-out`; quem não pode conectar o canal recebe 403; a saída antiga falha; a auditoria diz quem trocou, sem número; o caderno sobrevive ao fim da sessão e some com o canal; conexão que não chama `account`, como a do Telegram, segue igual.
- **Commit:** `feat(integracoes-e-servicos): troca de número conserva o canal e pede confirmação às pessoas (2026-12-27-95)`.

### P1 — Biblioteca, linha própria e prova de queda do diário (U1, W1)

A primeira coisa provada é a que pode derrubar o desenho.

- **Antes de instalar:** escolher a versão pela regra da U1; reler os avisos de segurança; conferir licença e arquivos de cada dependência e o `THIRD_PARTY_LICENSES` do `baileys-core`; anotar no ledger. Dependência fora da lista da spec: parar e avisar o Chefe.
- **Arquivos:** `package.json`, `pnpm-lock.yaml`, `third_party/`; novos `server/messengers/drivers/{whatsapp-qr.worker,whatsapp-qr-store,whatsapp-qr-link,whatsapp-qr-net}.ts`, `server/messengers/testing/fake-whatsapp.ts` e testes.
- **Produz:**
  - `whatsapp-qr-link.ts`: o lado do servidor da linha: um pedido por passo, resposta, prazo, encerramento.
  - `whatsapp-qr-store.ts`: a sessão da biblioteca sobre `session`, e o embrulho de `makeSignalRepository` que põe a entrada do diário na mesma transação.
  - `whatsapp-qr-net.ts`: `createWhatsAppAgent(options?: { resolve?; isBlocked? }): Agent`, com `resolveName` e `isFixedBlock` do `safe-fetch.ts`.
  - O falso, no mínimo para parear por atalho, entregar, repetir e registrar confirmações.
- **Teste vermelho, nesta ordem:**
  1. Matar o processo (`SIGKILL`) em cada linha da primeira tabela da seção 5 da spec, 20 vezes cada: tudo chega uma vez, e o falso nunca vê confirmação do que não está gravado.
  2. As cinco falhas com o pedido em voo.
  3. Erro fatal na linha: os outros canais e o servidor seguem.
  4. Rede: nome fora da lista, nome que resolve para `127.0.0.1`, `10.0.0.0/8` e `169.254.169.254`, nome que muda entre a conferência e a conexão, e redirecionamento.
  5. Registrador: chaves de teste ausentes em todo nível, inclusive nos erros.
- **Medida:** memória de 1, 5 e 10 linhas paradas e trabalhando, e tempo de abertura. Se 10 linhas não couberem com folga na VM do funcional, W1 volta ao Chefe.
- **Resultado escrito** no ledger. Falhando o item 1 ou o 2, parar.
- **Commit:** `feat(integracoes-e-servicos): biblioteca do WhatsApp em linha própria, com diário que resiste a queda (2026-12-27-95)`.

### P2 — O que chega, traduzido (W5, W6)

- **Arquivos:** novo `server/messengers/drivers/whatsapp-qr-news.ts` e teste.
- **Produz:** `readNews(message: unknown, account: string): { is: "news"; message: Incoming } | { is: "nothing" } | { is: "unreadable"; type: string }`, pura.
- **Teste vermelho:** cada linha da tabela “O que vira o quê”; nota de voz exige `ptt` e nenhum sinal de encaminhamento, e a falta de um dos dois dá som ou encaminhada; mensagem dentro de temporária, de legenda ou de outro aparelho; só com telefone, o autor é desconhecido e não vinculável; edições seguidas têm ids diferentes; status, lista, canal e chamada são `nothing`; 500 mensagens com campos trocados nunca lançam, e só o tipo sai no erro.
- **Commit:** `feat(integracoes-e-servicos): mensagens do WhatsApp no contrato dos canais (2026-12-27-95)`.

### P3 — Proteção do número (Q33, I1, W8)

- **Arquivos:** novo `server/messengers/drivers/whatsapp-qr-pace.ts` e teste.
- **Produz:** `createPace({ notebook, limits, now, random }): { may(message: Outgoing): { go: true } | { go: false; afterMs: number }; sent(message: Outgoing): void; cap(status): void; lock(until: number): void }`.
- **Teste vermelho, com relógio falso:** resposta nunca espera; a segunda mensagem iniciada espera de 30 a 60 s; a quinta ao mesmo contato espera completar uma hora; o dia 1 deixa 2 contatos novos e o 14 deixa 20; contato que já escreveu não conta como novo; primeiro aviso da cota corta o limite pela metade, o segundo e a trava param; reiniciar e parear de novo a mesma conta não zeram; conta nova começa do dia 1; relógio que volta não libera nada; limite ajustado vale na hora.
- **Commit:** `feat(integracoes-e-servicos): ritmo que protege o número do WhatsApp (2026-12-27-95)`.

### P4 — Conectar, estados e troca de número (W3, W4)

- **Arquivos:** novo `server/messengers/drivers/whatsapp-qr.ts` e teste; `whatsapp-qr.worker.ts`, `fake-whatsapp.ts`.
- **Produz:** `createWhatsAppQr(options): MessengerDriver`, com `kind: "whatsapp-qr"`, `can` como na tabela da spec, `identitySpace: (channel) => "whatsapp-qr/" + channel.id`, `link` em `https://wa.me/<número>?text=`, `setup` com `phone` secreto e opcional e os quatro limites.
- **Teste vermelho:** QR Code trocado, vencido e lido; código aceito, recusado por excesso e sem insistência; `phone` some depois de usado; 515 não passa por `down`; códigos esgotados dão `unpaired` sem deixar sessão; cada linha da tabela da seção 10, sem religação onde não deve haver; dois canais com o mesmo número: o segundo é recusado, o primeiro segue; histórico recusado e conta não marcada como online; troca de número informa a conta nova; o mesmo LID em dois canais, para pessoas diferentes, não cruza acesso; aberta e abortada no meio, encerra a linha.
- **Commit:** `feat(integracoes-e-servicos): conexão do WhatsApp pareia e diz seu estado (2026-12-27-95)`.

### P5 — Receber

- **Arquivos:** `whatsapp-qr.ts`, `whatsapp-qr.worker.ts`, `fake-whatsapp.ts` e testes.
- **Teste vermelho:** o diário é entregue antes de conectar, e antes de declarar `signed-out`; uma conversa parada não segura outra; cinco falhas do núcleo dão `down`, e ao voltar nada sumiu; edição interrompida por queda chega; mensagem que não abre gera o aviso aos 2 minutos, e a verdadeira, vindo depois, entra; escrita no celular do número vem como `ownNumber`; mensagem de grupo é descartada sem abrir, e o grupo aparece pendente; segredo de mensagem vence aos 30 dias, com U5d.
- **Prova:** a de queda do P1 roda de novo pelo caminho inteiro, com o núcleo real.
- **Commit:** `feat(integracoes-e-servicos): mensagens do WhatsApp chegam em ordem e sem perda (2026-12-27-95)`.

### P6 — Enviar (W7, W9)

- **Arquivos:** novo `server/messengers/drivers/whatsapp-qr-send.ts`; `whatsapp-qr.ts`, `whatsapp-qr.worker.ts`, `fake-whatsapp.ts` e testes.
- **Teste vermelho:** cada linha da tabela da seção 8; `sent` só depois do aceite; o id é o mesmo em toda tentativa, e o falso guarda uma mensagem só; 463 e 475 não insistem antes da data; lida e “digitando” antes da resposta, com o tempo já mostrado descontado; pergunta com opções sai numerada; nenhuma prévia de link; pedido de reenvio é atendido depois de reiniciar, com U5c, e recusado a quem não era o destinatário; a cópia não aparece na busca nem na exportação, e some com o prazo, o contato e o canal.
- **Bateria comum:** roda inteira contra o falso.
- **Commit:** `feat(integracoes-e-servicos): respostas pelo WhatsApp com aceite conferido (2026-12-27-95)`.

### P7 — Mídia e voz (Q13)

- **Arquivos:** novo `server/messengers/drivers/whatsapp-qr-media.ts`; `whatsapp-qr-send.ts`, `fake-whatsapp.ts` e testes.
- **Teste vermelho:** arquivo com integridade errada não chega ao bot; apagado no servidor é pedido ao celular uma vez; endereço fora da lista, ou que resolve para dentro, é recusado; maior que o declarado para no limite; nada fica inteiro na memória, medido com 100 MB; a referência não vai a log; nota de voz sai com `ptt`, duração e Ogg/Opus; nota gravada, encaminhada e arquivo de som chegam com as marcas certas.
- **Commit:** `feat(integracoes-e-servicos): arquivos e notas de voz pelo WhatsApp (2026-12-27-95)`.

### P8 — Imagem do servidor, restaurar e remover (U5a, U5b)

- **Arquivos:** `scripts/bundle-server.mjs`, `Dockerfile`; `deploy/restore.sh` e a prova dele; `whatsapp-qr.ts`.
- **Faz:** leva a linha própria e os arquivos WebAssembly à imagem, que não tem `node_modules`, com os avisos de licença. Com U5a, o `restore.sh` apaga as sessões de canal antes de o servidor subir, ao lado do que já faz com as da web, e o canal volta como `signed-out`. Com U5b, remover o canal retira o aparelho do celular.
- **Teste vermelho:** no pacote construído, a linha abre e conversa com o falso, em x64 e arm64 onde houver máquina; restaurar um backup com sessão não abre conexão nenhuma e conserva canal, ligações e vínculos; remover sem rede apaga daqui e avisa na tela.
- **Commit:** `feat(integracoes-e-servicos): WhatsApp na imagem do servidor, e sessão encerrada ao restaurar (2026-12-27-95)`.

### P9 — Registro, textos e ponta a ponta (U2)

- **Antes de começar:** U2 respondida; conferir na `main` o P8, P10, P11, P12 e P15 da 84. Faltando algum, parar e avisar o Chefe.
- **Arquivos:** `server/messengers/registry.ts`; `src/locales/*`; novo `server/messenger-whatsapp.e2e.test.ts`.
- **Costura do teste:** o endereço e a raiz de confiança do falso entram por injeção na montagem. Não há variável de ambiente que os mude em produção.
- **Teste vermelho:** os três exemplos da spec; convite aberto por outra pessoa, nos casos da spec da 94; sem o aceite do risco, nenhum código aparece; canal pessoal proibido ou só Telegram (Q41); troca de número de ponta a ponta; varredura de sessão, QR Code, código, número e nome de teste em arquivos, bancos em bruto, log, auditoria e backup.
- **Emenda (Chefe, 2026-12-28, relatada pela exec-82d):** a conferência do modal no Chrome, contra o WhatsApp falso e com captura, passa à T20 da 87; o P9 deixa de esperar o modal.
- **Textos:** o convite para quem tem conta e nunca abriu a web é recusado com `server.messengers.refused.person`, sem dizer o motivo: a pessoa ainda não tem o próprio DmzBot. O texto passa a explicar isso (também na T20 da 87).
- **Commit:** `feat(integracoes-e-servicos): WhatsApp via QR Code disponível como canal (2026-12-27-95)`.

### P10 — Prova com número descartável (U3)

O Chefe avisa a hora. No ambiente funcional, com número do usuário, que lê o código no próprio celular. Roteiro: a lista “Prova real” da spec. Cada divergência vira correção no falso, com teste vermelho, antes da correção na conexão. Três respostas podem mudar o desenho e voltam ao Chefe: repetição com o mesmo id que aparece duas vezes (`sameIdOnRetry` vira falso), chave de acesso exigida no pareamento e “digitando” que só aparece com a conta online. Ao fim, o canal é removido e o aparelho sai da lista do celular.

### P11 — Fechamento

Charter de Integrações, tabela do contrato na spec da 84, registro, ledger e relatório em `.superpowers/sdd/2026-12-27-95-whatsapp/`. **Condição (U4):** antes de um canal real aceitar contato externo, conferir a proteção do disco do servidor onde ele roda e levar o resultado ao usuário.

## Efeitos e segurança

| Assunto | Efeito |
| --- | --- |
| Dados | banco de canais da versão 2 para a 3, no P0a, sem perda. Um servidor antigo recusa abrir a versão 3, como a 84 já prevê. Exclusões só as da U5, aprovadas |
| Rede | `web.whatsapp.com` e `*.whatsapp.net`, só com canal ligado |
| Dependência | Baileys e as que ele traz, no P1, só com U1 |
| Serviço real | só no P10, com U3 |
| Fora deste plano | grupos (96), quem inicia conversa (97), API oficial (98), telas (87) |

**Desfazer:** tirar a conexão do registro. O cadastro fica, sem conectar. Os acréscimos do P0 ficam sem uso.

## Verificação e entrega

Testes focados por passo, catracas, `tc` e lint. O gate completo fica para a entrega final da fila, como o projeto decidiu. Commits locais; push e PR são do Chefe. Divergência entre o plano e o código: parar e perguntar.
