# Relatório: achados da migração dos testes do modo local (2026-12-18-07)

Nove achados da exec-4b0, cada um conferido na `origin/main`. Detalhe e provas no [ledger](ledger.md).

- **Corrigidos (defeitos):** o cartão de chave de provedor pedido ao bot agora chega a quem tem `providers.manage` (item 1); o diálogo de mover bots do General tem o nome do botão (item 6); o Chief de uma sala que tenta reenviar thread privada de outra pessoa recebe 403 com o motivo, e não "não existe" (item 7); o link estável de página publicada (`/api/published-pages/<id>/`) volta a abrir para o dono logado (item 10).
- **Decidido pelo usuário:** quem criou um bot apagado continua lendo o registro dele; os outros não (item 2).
- **Sem perda, só registro:** itens 4, 5 e 8 (o 8 tem a lacuna no código, mas nenhum caminho real a alcança; a correção foi tentada e revertida).
- **Já decidido na retirada do Cloud e dos serviços:** itens 3 (hospedagem incluída e demais relés) e 9 (rota `guarded` do worker de Slack); a limpeza do código morto é tarefa à parte.

Cada correção tem teste que falhou antes; os de permissão usam duas pessoas.
- **Parte 2:** pedir ao bot que mude o nome, a foto ou o "sobre você" passa a funcionar, só para quem pede na conversa privada dela, pelas mesmas funções da tela (item 11).
- **Item 9** (rota `guarded`): foi para a 2026-12-14-26, Tarefa 4b.4, com a exec-4b0; não há parte 3.
