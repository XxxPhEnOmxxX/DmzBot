# Relatório 2026-12-23-33, sondagem do canal por app e por script

[Ledger](ledger.md) · [registro](../../../docs/changes/registro/2026-12-23-33.md)

## Verificação

- Testes da ligação escritos antes do código: 14 falhas na primeira rodada, todas pelo motivo esperado. Depois: passaram.
- Gate curto antes da última junção: fatia, 47 arquivos, 754 testes passaram; `scripts/*.test.ts`, 24 arquivos, 721 passaram. Typecheck, lint e textos sem erro.
- Gate curto sobre a junção com a integração (`8e44b024a8`): 49 arquivos, 779 de 780 testes passaram; `scripts/*.test.ts`, 721 passaram. A falha era de um teste desta fatia, que lia o número do nome do canal, agora no texto do aviso. Corrigido o teste, o arquivo dele passou; o resto não foi repetido, porque só ele mudou.
- Servidor real com motor falso: um script consulta, guarda o estado através de dois reinícios e acorda o bot só quando a lista muda; uma chamada a um app não conectado é recusada pela porta do bot.

## Medidas do núcleo

- 50 canais com script, um por vez: de 27 a 28 s para a volta inteira, cerca de 48 s de CPU, atraso do laço do servidor de 4 ms no percentil 99.
- Não foram repetidas depois da ligação.

## Fora desta fatia

- A tela ainda não tem o campo do segredo de saída nem textos para os códigos de falha da sondagem.
- Consulta por servidor MCP (F11).
- Amostra e modo de teste da sondagem.
- Um app conectado de verdade não foi testado: nos testes, o app é falso ou ausente.
