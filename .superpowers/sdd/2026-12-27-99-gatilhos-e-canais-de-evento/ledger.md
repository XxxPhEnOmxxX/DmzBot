# Ledger — 2026-12-27-99, gatilhos e canais de evento

Plano: `docs/contexts/integracoes-e-servicos/plans/2026-12-27-gatilhos-e-canais-de-evento.md`. Spec: `docs/contexts/integracoes-e-servicos/specs/2026-12-27-gatilhos-e-canais-de-evento.md`. ADRs: 0020, 0021, 0022, 0027, 0034 e 0035.

```text
Mudança: 2026-12-27-99
Responsável: exec-99; os arquivos de cada passo do plano, e os disputados só depois de avisar a dona pelo Chefe
Base: 2026-12-29, dev/2026-12-27-99-regra-e-canal-de-evento, a partir de e9ea98a357, sem alteração local
Autorização: plano aprovado pelo Chefe em 2026-12-28, por delegação do usuário; goal de 2026-12-29. U1 a U4 sem resposta: vale o padrão da spec
Progresso: P1 e P14 feitos
Evidência: na tabela e em cada passo abaixo. Typecheck inteiro, suíte e telas: não rodados, ficam para a ponta no Actions
Bloqueios: P6, P7, P9, P10, P12 e P13 esperam a 96; P10 também a 81 e a U3; P17, a T19 da 87; P18, a T11 da 88; a prova real do P20, o usuário
Próxima ação: P14 e P15, que não usam banco; depois P2, com a versão 17 do identity.db
```

| Passo | Estado |
| --- | --- |
| P1 | feito: testes vermelhos antes; 17 proteções retiradas uma a uma, todas pegas (duas só depois de o teste melhorar) |
| P14 | feito: teste vermelho antes; o estado sem tradução pede alguém |
| P2 em diante | a fazer |

Versões de banco dadas pelo Chefe em 2026-12-29: `identity.db` 17 (P2) e `messengers.db` 10 (P3), que só entra depois da 9, da 96.

Impacto visual aceito pelo Chefe em 2026-12-29: P17 e P18, D3, com protótipo da diferença antes do código e aprovação visual do usuário; P19, D2.

## Decisões e riscos

- Ruling (P1): pessoa nova também só dispara para o bot que acompanha o grupo. A spec o diz da palavra (T3), mas o motivo é o mesmo: os outros bots estão ali em Chamado (G6 da 96), e a T4 não deixa pessoa nova disparar em Chamado. Custo se errado: um segundo bot do grupo não recebe a entrada; afrouxa-se numa linha.
- Ruling (P1): `TriggerKind` já nasce em `shared/messenger-triggers.ts`, que o plano cria no P2, porque a regra do P1 o usa.
- Limite conhecido (P1): palavra inteira segue o limite de letra do Unicode. Onde não há espaço entre palavras, como em japonês, ela só casa isolada ou junto de pontuação. Escrito nos riscos da spec, a pedido do Chefe.
- Conferido (P1): a conta que a conexão do WhatsApp declara é o LID, o mesmo id de `Sender.id`, então `accounts.ours` compara o que deve. A do Telegram não declara conta e conta como “nunca disse”; lá, mensagem de robô nem chega.
