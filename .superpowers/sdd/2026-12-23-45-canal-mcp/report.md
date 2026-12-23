# Relatório 2026-12-23-45, sondagem do canal por servidor MCP

[Ledger](ledger.md) · [registro](../../../docs/changes/registro/2026-12-23-45.md)

## Verificação

- Testes escritos antes do código: 14 falhas na consulta por MCP e 5 no fluxo não salvo, todas pelo motivo esperado.
- Servidor real com motor falso: ligar é recusado enquanto o bot pediria aprovação; com Acesso total, o cartão diz o servidor e a ferramenta; a rodada abre o servidor, lê e o encerra; o bot acorda só quando a lista muda. Este caso foi escrito depois do código.
- Gate curto: sobre a integração com a consulta de teste (`f2e7a701d0`): fatia e tela do canal, 58 arquivos, 944 testes passaram, com o servidor real; `scripts/*.test.ts` com os testes de textos, 26 arquivos, 776 passaram. Typecheck, lint e textos sem erro.

## Medidas

Feitas na prova, antes do código da fatia, com servidores falsos. Não foram repetidas depois da ligação.

- Servidor por comando, na caixa do bot: de 340 a 393 ms por rodada, de 381 a 452 ms de CPU.
- Servidor por endereço: de 22 a 23 ms por rodada, de 32 a 38 ms de CPU.
- Dez por endereço, quatro por vez: 126 ms com resposta imediata; 1,0 s com 300 ms por chamada.
- O que o bot recebe não muda: nenhuma ferramenta nem instrução nova chega a um turno. O guia do canal ganhou uma frase curta na chamada `mcp`.

## Fora desta fatia

- A consulta de teste ainda recusa app, script e MCP de um rascunho (`not-approved`). A trava que ela esperava está aqui; retirar a recusa provisória é da 2026-12-23-47.
- Nenhum servidor MCP real foi testado.
- A consulta de teste em si: 2026-12-23-47.
- Os limites conhecidos estão no registro.
