# Relatório 2026-12-23-45, sondagem do canal por servidor MCP

[Ledger](ledger.md) · [registro](../../../docs/changes/registro/2026-12-23-45.md)

## Verificação

- Testes escritos antes do código: 14 falhas na consulta por MCP e 5 no fluxo não salvo, todas pelo motivo esperado.
- Servidor real com motor falso: ligar é recusado enquanto o bot pediria aprovação; com Acesso total, o cartão diz o servidor e a ferramenta; a rodada abre o servidor, lê e o encerra; o bot acorda só quando a lista muda. Este caso foi escrito depois do código.
- Gate curto: sobre a integração com a consulta de teste (`f2e7a701d0`): fatia e tela do canal, 58 arquivos, 944 testes passaram, com o servidor real; `scripts/*.test.ts` com os testes de textos, 26 arquivos, 776 passaram. Typecheck, lint e textos sem erro.

Depois da entrega, a pedido do orquestrador:

- O pedido de uma página do bot ao servidor MCP leva os mesmos bytes antes (`f2e7a701d0`) e depois da conexão própria: 455 bytes por comando e 1.729 por endereço, iguais por inteiro. `server/chat-apps-mcp.test.ts` guarda esses bytes, menos os cabeçalhos que o próprio Node acrescenta.
- A falha do `email-prestart.e2e` no CI era do teste. O processo a mais é o que escreve o título da conversa nova, em segundo plano, depois da primeira resposta; o teste o contava como motor. Na main (`c7b897166c`), conferir 1,5 s mais tarde repete a falha (7 processos em vez de 6), com ou sem a espera pelo motor pronto; contando só motores de conversa, passa.
- Os seis testes de motor adiantado contam só motores de conversa e esperam o motor responder ao servidor, no lugar de uma pausa fixa. Ficam as pausas que provam que nada começa.
- A primeira forma dessa espera abria outra falha: o motor falso avisava antes de o servidor ler a resposta, e a mensagem trocava o motor. Sob carga, 6 trocas em 20 envios; com a espera corrigida, nenhuma em 20. O contrato de lançamento era igual nas seis.

## Medidas

Feitas na prova, antes do código da fatia, com servidores falsos. Não foram repetidas depois da ligação.

- Servidor por comando, na caixa do bot: de 340 a 393 ms por rodada, de 381 a 452 ms de CPU.
- Servidor por endereço: de 22 a 23 ms por rodada, de 32 a 38 ms de CPU.
- Dez por endereço, quatro por vez: 126 ms com resposta imediata; 1,0 s com 300 ms por chamada.
- O que o bot recebe não muda: nenhuma ferramenta nem instrução nova chega a um turno. O guia do canal ganhou uma frase curta na chamada `mcp`.

## Fora desta fatia

- Nenhum servidor MCP real foi testado.
- A consulta de teste em si: [2026-12-23-47](../../../docs/changes/registro/2026-12-23-47.md), que já retirou a recusa provisória de app, script e MCP num rascunho.
- Os limites conhecidos estão no registro.
