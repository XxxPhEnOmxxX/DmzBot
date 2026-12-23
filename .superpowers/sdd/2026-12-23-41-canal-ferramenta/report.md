# Relatório 2026-12-23-41, ferramenta do bot e cartão do canal

## Resultado

- **Ferramenta:** `server/drivers/agents-event-channel-tool.ts` e a rota interna `server/routes/event-channel-tool.ts`. Ela age com o acesso de quem pediu o turno: um canal que essa pessoa não vê responde como inexistente.
- **Cartão, recibo e desfazer:** `server/host/event-channel-cards.ts`. O pedido vale pelo que o banco do canal guardou, não pelo que está no cartão.
- **Conferência de um canal ligado:** uma mudança que o deixaria sem algo de que ele precisa é recusada, também pela ferramenta. A primeira ligação não acusa falta de segredo, porque o sim o cria.
- **Tela:** frases no idioma da pessoa, botão com o nome da ação e atalho para o canal.

## Medida

| Lista de ferramentas | Antes | Depois |
| --- | --- | --- |
| Catálogo completo | 79.959 bytes | 80.658 bytes |
| Motores com ponte | 24.290 bytes | 24.305 bytes |
| Antigravity, sem ponte | 29.016 bytes | 29.520 bytes |

O CI completo achou três falhas que o gate da VM não rodou. Medidas do conserto, em bytes:

| Medida | Antes | Depois | Teto |
| --- | --- | --- | --- |
| Definição inteira | 698 | 629 | 700 |
| Definição no corte mínimo | 554 | 414 | 425 |
| Nomes adiados no Claude, bot especialista | 1.241 | 1.238 | 1.238 |

Com a definição de antes, uma sessão do Antigravity com 74 ferramentas de aplicativos perdia uma delas. Agora não perde nenhuma. O terceiro conserto foi gerar de novo o `app-host.html`.

## Prova de ponta a ponta

`server/event-channel-tool.e2e.test.ts`, com servidor isolado e motor falso. O teste faz as chamadas da ferramenta com a credencial do turno em curso; não prova o julgamento de um modelo.

| Passo | O que se viu |
| --- | --- |
| O bot cria e testa o canal | canal em `draft`, recibo com “Desfazer”, resultado “acordaria” |
| Pede para ligar e encerra o turno | cartão aberto; canal ainda em `draft` |
| A pessoa diz sim | canal `on`; o mesmo bot recebe a decisão |
| Evento no endereço real | HTTP 202; turno com o evento |
| Esse turno tenta pausar e mudar | HTTP 403; canal igual |
| Procura do segredo na conversa e no log | ausente |

## Quem pode o quê

- **Aprovar o cartão:** qualquer pessoa que poderia mudar o canal pela tela; ao aprovar a ligação, ela passa a ser o autor. Ninguém perde um poder que tinha, porque antes desta entrega não havia cartão. Ser o autor não basta: quem criou o canal e já não edita os bots dele é recusado.
- **Mudar pelo bot ou desfazer:** quem pede ou desfaz também passa a ser o autor, com a conferência feita para essa pessoa. Se ela não pode responder pelo canal, nada é gravado e o cartão continua aberto para quem pode.
- **Ler pelo bot:** pede poder conversar com todos os bots do canal, como na página (Q624).
- **Turno do bot:** vê e muda o mesmo que a pessoa por trás dele na tela. Um teste compara os dois em 12 perfis de acesso e 12 canais.
- **Desfazer:** a resposta não traz conteúdo do canal, e o recibo guarda só nomes de passos e o número da revisão. Voltar a uma revisão com um bot que a pessoa não edita é recusado. O segredo não faz parte das revisões.

## Conferência na tela

Cartão aberto, vencido, recibo e painel de resposta, em português: Midnight a 900 px e Daylight a 390 px. A primeira foto mostrou o painel cortando as frases que pedem o sim; elas passaram para o começo.

## Testes e gate

Os comandos e resultados estão no corpo do PR.

## Pendências

- `capacidade-propria-dos-canais`: capacidade só para os canais, separada de `automations`. Até lá, bots com os perfis Atendimento e Analista, que desligam `automations`, ficam sem a ferramenta.
