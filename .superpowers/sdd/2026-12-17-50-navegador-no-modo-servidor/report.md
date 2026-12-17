# Relatório — navegador no modo servidor (2026-12-17-50)

No modo servidor, o navegador dos bots volta a ter rede: o portão sabe de quem é cada conexão.

## Verificação na VM

- Vermelho antes da correção: `CONNECT` respondia 2 (recusado), esperado 0.
- `server/host/browser-egress-identity.test.ts`: turno; duas pessoas em conversas privadas; perfil compartilhado; visor
  sem e com controle, perda de permissão e devolução; precedência do turno; loopback e metadados recusados; 1:1.
- Junto com `agent-network`, `engines`, `service`, `viewers`, `backends`, `egress` e `index-size`: 316 passam, 4 pulados,
  1 falha.
- A falha é `server/browser/service.test.ts`, "a failed erase reaches the caller…": falha igual sem esta mudança (a VM
  roda como root e o `chmod` não impede apagar).
- `pnpm lint` e `pnpm typecheck` limpos. `server/index.ts` não cresceu.

## Pendente

CI do PR e uso com um Chrome de verdade num servidor.
