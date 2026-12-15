# Spec — Limites por pessoa de conexões e upload (2026-12-14-17)

Mudança [2026-12-14-17](../../../changes/README.md), feature de Provedores e ferramentas; toca Servidor e conversas e Interface e desktop. Decisões: o [grilling](../../../../.superpowers/sdd/2026-12-14-17-limites-de-recursos-por-pessoa/grilling.md) (Q250 a Q254 e Q258 a Q260; Q255 a Q257 caíram com “não quero a possibilidade de limite de turnos”) e [decisions.md](../../../changes/decisions.md#14-21-opcao-a-e-14-17-rodada-1). Base: a [spec da 2026-12-14-02](2026-12-14-limites-por-pessoa.md) (`usageCaps.profiles`/`people`, tela “Limites por pessoa”, dono isento) e o inventário só de leitura da mudança (scratch).

## Objetivo e experiência

No modo servidor, uma pessoa não consegue, sozinha, abrir conexões de eventos sem fim nem encher o servidor de arquivos num dia. O modo local não muda.

**Personagens**
- **Rui, Membro, com 12 abas abertas:** ao abrir a 11ª, a aba mais antiga para de atualizar e mostra “Aberto em outra janela”; ao voltar a ela, a aba religa e a mais antiga seguinte cede a vaga. Nenhuma aba fica caindo e religando sozinha.
- **Bia, Membro, num perfil com 500 MB por dia:** o envio que passaria do limite é recusado antes de subir, com “Você chegou ao limite de envio de hoje. Ele volta às 21:00.” (no horário dela).
- **Ana, dona:** sem limite de upload; conexões até 50, para o caso de uma sessão dela ser roubada.

## Escopo

**Entra**
- Teto de conexões do canal de eventos ao vivo (`/api/events`, SSE e WebSocket) por pessoa (Q250), somando sessões, aparelhos e tokens de script dela; no teto, a mais antiga fecha com motivo (Q251).
- Limites diários opcionais de upload por pessoa, em bytes e em arquivos (Q258), nas rotas `POST /api/attachments`, `POST /api/files` e `POST /api/bots/:id/browser/upload`.
- No máximo 2 uploads simultâneos por pessoa em `browser/upload` (Q259).
- Configuração em `usageCaps.resources` por perfil e por pessoa, na tela “Limites por pessoa” da 2026-12-14-02, com a Atividade (Q252).
- Padrões: conexões com teto padrão ajustável (Q254); upload sem limite até configurar.

**Fica fora**
- Limite de turnos por pessoa (decisão do usuário; revoga, para turnos, a Q219 e a Q220 da 2026-12-14-02).
- Cota de disco por pessoa: a instalação tem a cota da [2026-12-12-09](../../distribuicao-e-operacao/specs/2026-12-14-instalacao-por-empresa.md).
- Visualizações do navegador ao vivo (ficam com 8 no total e 2 por sessão), o proxy de lugares e o MCP do harness.
- `team-files` (sai na 2026-12-13-06).

## Design

### Configuração (Q252, Q253, Q254)

- `usageCaps.resources = { profiles: { [perfil]: Limits }, people: { [p_]: Limits } }`, com `Limits = { maxStreams?, dailyUploadBytes?, dailyUploadFiles? }`, num esquema próprio (não no `limitsSchema` de gasto, que vale para `server` e `bots`). A exceção da pessoa vale campo a campo sobre o perfil, como na 2026-12-14-02. Edição por `usage.manage`, pela mesma rota de `usageCaps`; cada mudança gera `budget.update` na Atividade.
- `server/person-limits.ts`: `effectivePersonLimits(config, person)` devolve os limites em vigor. Sem configuração: `maxStreams = 10`, upload sem limite. Dono: `maxStreams = 50`, upload sem limite, sem leitura da configuração (Q253).
- A pessoa é sempre a chave `p_` (`personKeyOf`), nunca o id cru do `identity.db`.

### Conexões (Q250, Q251)

- Um registro por pessoa das conexões abertas de `/api/events`, em ordem de abertura, no módulo `server/person-streams.ts`; `index.ts` só liga.
- Ao abrir uma conexão que passa do teto, o servidor fecha a mais antiga da pessoa com motivo: no SSE, um evento `stream_replaced` antes de encerrar; no WebSocket, o código de fechamento 4001 com o mesmo motivo. A nova fica.
- O cliente (`src/lib/live-events.ts`), diante desse motivo, não religa sozinho: a aba mostra “Aberto em outra janela” (traduzido) e religa quando volta a ter foco ou visibilidade. As outras causas de queda seguem religando como hoje.
- A conexão é solta do registro em todo fechamento (cliente, heartbeat, fila cheia, sessão expirada, troca de permissões, troca de público).

### Upload (Q258, Q259)

- `server/person-uploads.ts`: um registro por pessoa e dia UTC (bytes e arquivos), em `<data>/usage/uploads/<p_>.json`, gravado de forma atômica; dias anteriores somem ao gravar.
- Antes de ler o corpo: se o `Content-Length` declarado (ou o número de arquivos, quando conhecido) somado ao do dia passa do limite, recusa com 429, código `upload_cap`, frase traduzida e `resetsAt` (meia-noite UTC seguinte; a interface mostra no horário de quem lê). Depois de gravar, soma os bytes e arquivos que de fato chegaram; um corpo sem `Content-Length` conta pelos bytes recebidos e é cortado ao passar do limite.
- `browser/upload`: no máximo 2 em andamento por pessoa (Q259); o terceiro recebe 429 `upload_busy`, traduzido. Vale para todos, inclusive o dono, porque protege a memória do servidor.
- Os limites diários não se aplicam ao dono.

### Interface

- O cartão “Limites por pessoa” (2026-12-14-02) ganha, por perfil e por exceção de pessoa: conexões simultâneas, envio por dia (MB) e arquivos por dia; vazio é “sem limite” (para conexões, “padrão: 10”).
- As frases de recusa e o “Aberto em outra janela” entram nos catálogos.

## Verificação

| Decisão | Prova |
| --- | --- |
| Q250, Q251 | e2e no modo servidor: a 11ª conexão de uma pessoa fecha a mais antiga com o motivo; a de outra pessoa não é tocada; teste do cliente: o motivo não religa; foco religa; outra queda religa |
| Q252 | rota e esquema: `usageCaps.resources` aceito com `usage.manage`, recusado sem; campo da pessoa vence o do perfil; Atividade registra |
| Q253 | dono abre 50 e o 51º fecha o mais antigo; upload do dono sem limite diário |
| Q254 | sem configuração, teto 10; upload sem limite |
| Q258 | recusa cedo pelo `Content-Length` sem ler o corpo; contagem pelos bytes reais; arquivos por dia; virada do dia UTC zera; registro atômico |
| Q259 | terceiro `browser/upload` simultâneo da mesma pessoa recusado; de outra pessoa aceito |
| modo local | nenhum dos limites vale |

**Critérios de aceite**
1. Nenhuma pessoa mantém mais conexões de eventos que o seu teto, e as abas não entram em queda e religação.
2. O upload diário respeita os limites configurados e recusa antes de ler o corpo quando o tamanho é conhecido.
3. A configuração fica na tela e na rota da 2026-12-14-02, com Atividade.
4. Modo local intacto.

## Decisões desta spec

As do grilling e, do orquestrador:
1. O fechamento por motivo usa o evento `stream_replaced` no SSE e o código 4001 no WebSocket.
2. O dia do upload é o dia UTC, e a interface mostra a volta no horário local.
3. O teto de 2 uploads simultâneos do `browser/upload` vale também para o dono.
4. Uma conexão por token de script conta para a pessoa dona do token.
