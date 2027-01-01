# Relatório — 2026-12-27-96, canais em grupo

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-27-canais-em-grupo.md) · [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-27-canais-em-grupo.md) · [ledger](ledger.md)

## Resultado

Um bot participa, em **Chamado**, de um grupo que alguém autorizou. Os modos **Acompanha** e **Atua** estão ligados no produto (`WHOLE_READS = true`), por sim do usuário em 01/01 (“Todas recomendações”). O registro de conexões do produto só tem o canal simulado, então nenhum grupo real é alcançado hoje.

P1 a P13 entraram na `main` pelos pull requests citados no ledger. O restante está em `mudanca/2026-12-27-96` (978198687d): skill do MCP pessoal do dono fora de toda conversa vinda de fora, exclusão depois de lida, palavra de parar, filtro do endereço, textos e telas do grupo C, saída anotada, ponta a ponta local e o roteiro da prova com motor real.

### A entrar antes de fechar

| Entrega | Estado |
| --- | --- |
| skill do MCP pessoal do dono fora de conversa vinda de fora (exec-96a) | **entrou** (978198687d); os testes dela são da entrega dela, ver o ledger |
| filtro do endereço na fala por gatilho (exec-96a) | **entrou** (`e03f85a5e6`, e `a8ef147d5a` para a nota de voz) |

## Testes e gate

**O gate completo não rodou.** Não há execução do CI, suíte inteira, `pnpm typecheck` nem `pnpm lint` inteiros (regra do goal: um gate no fim, sobre a integração). Rodou focado, na VM:

| Sobre | O quê | Resultado |
| --- | --- | --- |
| junção de b30591d1de | `server/messengers/`, `server/messenger-group*`, rota, telas de canais, locales, `scripts/ci-*`, guardas de `src`, catracas | 2542 passam, 103 pulados, 3 todo |
| o mesmo | quem importa os arquivos tocados e a lista “Source guards” | 716 passam; 2 e2e de navegador não abriram o Chrome sem `DMZ_BROWSER_SANDBOX=0` e passaram 2/2 com ele |
| 2ba95fe4fd | telas de canais e guardas; e2e de apagar grupo; catracas, `ci-*`, locales | 188/188; 6/6; 441 passam, 3 todo |
| fca8c290e6 | e2e de apagar grupo; catracas | 6/6; 67/67 |
| 6fde8e3de6, no fecho | autorização, família de operações, pedidos de confirmação e e2e do turno de grupo | 90/90 |
| prova 96.3 | Claude real (`claude-sonnet-5-6`), servidor de verdade, canal simulado | 10 de 10 |

Tipos conferidos só nos arquivos tocados: servidor 0 erros; web só 5 erros de globais em arquivos não tocados.

A prova 96.3 não exercitou a barreira de execução: o modelo recusou sem tentar, e ela é provada com o motor falso (foi no passo 8 do roteiro). A versão commitada do roteiro não foi repetida com o motor real. Também não provou a gravação da nota da linha pelo motor real.

## Conferência

Capturas com o Telegram falso e dados sintéticos, Midnight e Daylight, 390 e 1440: recusado, fora, fora porque já estava saindo, saída anotada, recusado visto por quem responde pelo setor e a lista de grupos; autorizado e as confirmações vêm de capturas anteriores. As de 1440 só valem com a correção do mapa 2026-12-29-31 aplicada. Lidas e aprovadas pelo Chefe. Não houve roteiro contra serviço real.

## Desvios

| Desvio | Quem decidiu |
| --- | --- |
| Codex, e motor que não confina, fora de grupos em todos os modos | Chefe, por delegação |
| todo turno de grupo confinado, também o de quem vinculou a conta | Chefe, por delegação (emenda da seção 5) |
| Acompanha e Atua ficaram desligados até 01/01 e foram ligados | Chefe, por delegação de 31/12; usuário, em 01/01 |
| pedido de silêncio em frase livre é reconhecido pelo modelo; só a palavra fixa não depende dele | usuário (96.4) |
| nome de quem é de fora apagado aos 30 dias | usuário (96.8) |
| saída com o canal desligado anotada; autorizar durante a saída | usuário e Chefe (emenda da seção 9) |

## Defeitos achados pelos exemplos, consertados em 01/01

- WhatsApp em grupo já conhecido nunca gravava o que o bot lê: em Acompanha e Atua não saía a apresentação e tudo era descartado. Vale o que a conexão declara.
- O pedido de confirmação feito num grupo nunca chegava à conversa direta de quem pediu, em nenhum serviço: ficava só na web. A consulta agora vai pelo contato; o teste de unidade anterior dublava essa consulta.

## Limites conhecidos

- Falha isolada de `messenger-group-forget.e2e` (apagar sem deixar byte): caiu 1 vez em 7, não se repetiu em 20 rodadas, causa não encontrada. Se voltar no gate, a asserção se identifica.
- A explicação “já estava saindo” depende de uma marca só em memória (`overtaken`): reinício entre o pedido de saída e a resposta deixa o grupo “fora” sem ela. O mesmo se o serviço não confirmar a saída e só avisar que o bot saiu.
- Base de desenvolvimento que já está no passo 13 do `messengers.db` sem a coluna `bot_was_leaving` **quebra a tela de canais**: não reaproveitar pasta de dados; a `main` está no passo 12. Vigiar na integração quem mais escreve no passo 13.
- A regra das skills pessoais não alcança o webhook que escreve numa conversa do bot que já existia.
- Grupo que o serviço renumerou com saída anotada: o cancelamento usa o id guardado no grupo. Visto por leitura.
- Autorizar enquanto a saída está sendo pedida: o bot sai mesmo e o grupo fica “fora”.
- O que o bot respondeu ou anotou a partir de mensagem depois apagada fica; o histórico do motor, por até 30 dias. O Telegram não avisa exclusão.
- Alargar a janela de 390 para 1440 fecha o painel do grupo aberto.

## Pendências

- Prova com Telegram e WhatsApp reais, nos dois grupos de teste (U3, do usuário).
- Gate completo sobre a integração.

## Rastreabilidade da entrega

Critérios de sucesso da spec. “Rodou” quer dizer na primeira linha de testes acima.

| Requisito | Teste e resultado observado | Lacuna |
| --- | --- | --- |
| 1. três exemplos de ponta a ponta | `server/messenger-groups.e2e.test.ts`: condomínio e obra em Chamado; obra em Atua e pesquisa em Acompanha, com os modos ligados só no teste (o produto os tinha desligados); rodou em 01/01 | não rodado de novo com os modos ligados no produto; Telegram e WhatsApp reais |
| 2. grupo sem autorização não grava nem roda | `server/messenger-group-discard.e2e.test.ts`; rodou | — |
| 3. Chamado não grava o que não chama | o mesmo e `messenger-groups.e2e.test.ts`; rodou | — |
| 4. nada lido antes da apresentação aceita | `server/messenger-group-acts.e2e.test.ts`, com os modos ligados só no teste (o produto os tinha desligados); rodou | não rodado de novo com os modos ligados no produto |
| 5. turno de grupo não alcança o que é de uma pessoa | `server/messenger-group-turn.e2e.test.ts`; rodou; prova 96.3 | Telegram e WhatsApp reais |
| 6. não vinculado não age nem consulta | o mesmo; rodou | — |
| 7. nenhum cartão, código ou link no grupo | `messenger-group-turn.e2e.test.ts` e `server/host/messenger-group-asks.test.ts`; rodaram no fecho | — |
| 8. modo só muda pela web, com permissão e auditoria | `server/identity/messenger-groups.test.ts` e `server/messengers/group-operations.test.ts`; rodaram no fecho | — |
| 9. tirado do grupo, nada mais sai | `server/messenger-group-moves.e2e.test.ts`; rodou | — |
| 10. núcleo não cita serviço fora das conexões | `server/messengers/core.guard.test.ts`; rodou | a guarda cobre `server/messengers`; a tela tem ramos por serviço (abaixo) |

### Critério 10: ramos por serviço na tela

Aceitos como limite (Chefe, 01/01). Todos em `src/components/studio/`:

| Onde | O que muda por serviço |
| --- | --- |
| `channels/ChannelNode.tsx:77` | o botão de procurar grupos não aparece no Telegram |
| `channels/ConnectModal.tsx:119` | texto do formulário de conexão (onde fica o código) |
| `channels/GroupNode.tsx:94` | texto do limite de exclusão, que o Telegram não avisa |
| `channels/TriggerForm.tsx:131` | texto sobre o administrador no Telegram |
| `people/PersonChannels.tsx:97` e `:131` | texto ao desfazer o vínculo no Telegram |
