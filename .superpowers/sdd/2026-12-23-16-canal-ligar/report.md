# Relatório 2026-12-23-16, ligar o acordar do canal

[Ledger](ledger.md) · [registro](../../../docs/changes/registro/2026-12-23-16.md)

## Verificação da ponta intermediária

- Testes escritos antes do código, na primeira rodada: 3 falhas do teto por assunto e 22 da ligação, mais o arquivo de `channel-needs`, que não abria sem o módulo. Depois: passaram.
- Fatia, 38 arquivos: 832 testes passaram e 1 falhou, o aviso em português, porque o teste não carregava os textos do idioma. O teste passou a usar um idioma próprio, e o arquivo passou ao rodar de novo.
- Servidor real com motor falso, 4 arquivos: 11 testes passaram. Cobrem evento repetido, assunto silenciado, encerrado e pausado, reinício no meio do turno e histórico apagado.
- Typecheck sem erro.

## Falta

- Tirar `waking-off` do tipo compartilhado, junto com a tela.
- Volta da política de gravação de memória em `server/thread-notes-person.test.ts`.
