# Relatório 2026-12-23-16, ligar o acordar do canal

[Ledger](ledger.md) · [registro](../../../docs/changes/registro/2026-12-23-16.md)

## Verificação da ponta intermediária

- Testes escritos antes do código, na primeira rodada: 3 falhas do teto por assunto e 22 da ligação, mais o arquivo de `channel-needs`, que não abria sem o módulo. Depois: passaram.
- Gate curto sobre a integração (`eaebf37e98`): fatia, 42 arquivos, 884 testes passaram; servidor real com motor falso, 4 arquivos, 11 passaram; `scripts/*.test.ts` e catracas, 27 arquivos, 727 passaram. Typecheck e lint sem erro.
- Antes dele, a primeira rodada mostrou três falhas, todas corrigidas: o teste do aviso em português, o registro sem o relatório e um aviso de lint.
- Depois de juntar a tela da 2026-12-23-19 e tirar `waking-off`: 13 arquivos, 177 testes passaram. Typecheck, lint e textos sem erro.
- O teste com servidor real cobre evento repetido, assunto silenciado, encerrado e pausado, reinício no meio do turno e histórico apagado.

- **Política de memória:** a conferência adiada na 2026-12-23-14 voltou a `server/thread-notes-person.test.ts`. Ela só confirma o que já valia e passou na primeira rodada.

## Fora desta fatia

- Vaga com vários bots ou departamento (F5b) e sondagem (F10b) continuam sem ligar.
- Cada turno de canal que termina notifica o autor pelo caminho comum. A frequência disso não foi mudada.
