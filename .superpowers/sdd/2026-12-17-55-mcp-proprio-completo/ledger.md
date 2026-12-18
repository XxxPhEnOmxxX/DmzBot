# Ledger: o servidor MCP de cada pessoa com o que o da empresa tem (2026-12-17-55)

Aprovação: `docs/changes/decisions.md`, seção `#mcp-proprio-completo` (itens 1 a 4).

| Passo | Commit |
| --- | --- |
| "Sempre permitir" do servidor de cada pessoa vale só para quem o deu (inclui o defeito do Hermes, já na main) | 03087bfef1 |
| Guardar só de quem ainda pode usar o servidor naquele bot | e5fb242527 |
| Prévia do prompt lista o servidor de cada pessoa como dela | 65d4162e49, ed3cf2e60b |
| Visão da pessoa fora de um turno (`person-mcp-view.ts`) e bot que só ela usa (`botUsedOnlyBy`) | 9fae48d71b |
| Motivos "não é sua" e "desconectado" para a tela | 580279e1df |
| Telas de app do servidor de cada pessoa, só para ela, conferidas a cada pedido | 359511e1bb |
| Skills do servidor de cada pessoa: lidas e importadas só na conversa dela, escondidas dos outros | 7624fa42f1 |
| A skill com dono não é compartilhada, nem vai para a biblioteca, todos os bots ou a nuvem | 893f468af2 |
| Sem `connections.own`, nenhuma conta própria é usada, a cada uso | 64bd47649b |
| Export de pacote não leva a skill com dono; teste de integração das telas com módulos reais; charter | c6 (este PR) |
| A rotina própria, depois de perder `connections.own`, não usa conta dela; linha 17-55 entregue no README | este commit |
