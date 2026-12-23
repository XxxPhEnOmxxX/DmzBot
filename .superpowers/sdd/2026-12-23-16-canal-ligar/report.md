# Relatório 2026-12-23-16, ligar o acordar do canal

[Ledger](ledger.md) · [registro](../../../docs/changes/registro/2026-12-23-16.md)

## Verificação da ponta intermediária

- Testes escritos antes do código, na primeira rodada: 3 falhas do teto por assunto e 22 da ligação, mais o arquivo de `channel-needs`, que não abria sem o módulo. Depois: passaram.
- Gate curto sobre a integração (`eaebf37e98`): fatia, 42 arquivos, 884 testes passaram; servidor real com motor falso, 4 arquivos, 11 passaram; `scripts/*.test.ts` e catracas, 27 arquivos, 727 passaram. Typecheck e lint sem erro.
- Antes dele, a primeira rodada mostrou três falhas, todas corrigidas: o teste do aviso em português, o registro sem o relatório e um aviso de lint.
- Depois de juntar a tela da 2026-12-23-19 e tirar `waking-off`: 13 arquivos, 177 testes passaram. Typecheck, lint e textos sem erro.
- O teste com servidor real cobre evento repetido, assunto silenciado, encerrado e pausado, reinício no meio do turno e histórico apagado.

- **Política de memória:** a conferência adiada na 2026-12-23-14 voltou a `server/thread-notes-person.test.ts`. Ela só confirma o que já valia e passou na primeira rodada.

## Prova de ponta a ponta

Servidor isolado, pasta temporária e motor falso, com o canal usado pelas rotas da tela e os eventos postados no endereço real do receptor.

| Passo | O que se viu |
| --- | --- |
| Criar o canal **pelo bot** | **não provado:** a ferramenta do bot é da 2026-12-23-41 |
| Criar pelas rotas e ligar | `draft`, depois `on` |
| Evento no endereço | HTTP 202; um turno na conversa do assunto |
| O mesmo evento de novo | nenhum turno; registro `ignored/repeated` |
| Novo evento do assunto e de outro | o primeiro continua na mesma conversa; o segundo abre a sua, sem nada do primeiro |
| Pausar | dois eventos, nenhum turno e nenhuma conversa nova |
| Religar | um turno na conversa aberta, dizendo quantos avisos perdeu; aviso no Inbox com 1 acordada e 1 sem conversa |
| Reinício no meio do turno | os dois assuntos terminam, na conversa em que estavam; o turno cortado recomeça, e o aviso dele aparece duas vezes na conversa |
| Teto por assunto em 2 | o terceiro aviso fica retido (`held/per-subject`); outro assunto segue |
| Aviso de limite | no Inbox, na hora |
| Turno parado em aprovação | cartão na hora; aviso aos 301 segundos, com o nome da ferramenta e sem argumentos |
| Log do servidor | nenhum valor de evento |

- **Do evento ao motor receber o aviso,** 30 eventos seguidos de assuntos novos, um por vez, com a espera do fluxo em 0: p50 de 1.281 ms e p97 de 1.515 ms. Noutra rodada, 1.404 e 1.642 ms. Com 30 amostras, o p97 é o pior caso. A espera configurada no fluxo soma a isso; o motor falso não mede o tempo do modelo.
- **Aceite do evento** (202): p50 de 11 ms e p97 de 40 ms.
- **Bytes do aviso:** 519 no primeiro da conversa e 359 no seguinte, com dois campos e uma instrução de 36 caracteres.

A prova achou três defeitos, corrigidos com teste: o aviso no Inbox não dizia de qual canal era, cada turno concluído virava uma linha no Inbox (39 numa rodada; Q609) e um turno que falhava não avisava ninguém.

## Fora desta fatia

- Vaga com vários bots ou departamento (F5b) e sondagem (F10b) continuam sem ligar.
