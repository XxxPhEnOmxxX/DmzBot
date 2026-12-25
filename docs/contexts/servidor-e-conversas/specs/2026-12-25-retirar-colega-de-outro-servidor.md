# Spec — Retirar o colega de outro servidor (2026-12-25-04)

> Fontes: [grilling](../../../../.superpowers/sdd/2026-12-25-04-retirar-colega-de-outro-servidor/grilling.md) e [ADR 0029](../../../architecture/decisions/0029-uma-instalacao-nao-fala-com-outra.md). Aprovada pelo usuário em 2026-12-25 (Q869, “Sim”).

## Objetivo e experiência

Nenhum bot de uma instalação fala diretamente com um bot de outra. Depois da mudança, `list_bots` mostra só colegas da própria instalação, não há onde cadastrar colega de fora e a rota não existe.

## Escopo

**Sai:** cadastro, teste e remoção de colega de outro servidor (rota e tela); o repasse para ele; o nome dele em `list_bots` e nos resultados; a ponta `external` das ligações e o `mayAsk` de tipo `external`; a documentação da função.

**Fica:** API do bot (chave, rota, “agir como eu”, tela no painel do bot), runtime externo, `shared/bot-api.ts`, webhooks, canais de entrada, permissão `connectors.manage`.

## Design

Retirada direta, sem chave de desligar: código, rota e tela saem. Trabalho de evento de fora deixa de precisar da regra própria (2026-12-24-36), porque não há para onde sair.

**Cadastros existentes.** Não há instalação em produção. `remote-teammates.json` e `remote-teammate-work.json` ficam no disco e deixam de ser lidos; apagar dado é mudança separada. Trabalho já enviado e sem resposta deixa de ser acompanhado.

## Segurança e operação

Some uma chave de outra instalação em uso e uma saída de rede do servidor. Limite declarado: um bot com rede, terminal ou MCP próprio ainda pode chamar um endereço qualquer; isso não muda aqui.

## Verificação e mudança

e2e: com um `remote-teammates.json` semeado, nenhum bot vê nem alcança o colega, o outro servidor não recebe requisição e a rota é recusada como não declarada. Catraca que impede a volta. `context.md` de Servidor e conversas e `docs/runtime-contract.md` atualizados.
