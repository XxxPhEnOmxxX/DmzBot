# Relatório 2026-12-23-47, consulta de teste da sondagem

O que mudou, as decisões, a pendência e os limites estão no [registro](../../../docs/changes/registro/2026-12-23-47.md).

- **Só leitura:** a trava age antes da chamada e enquanto o script roda, mesmo quando o script esconde a recusa. Sem ela, quatro testes de `server/host/event-channel-poll.test.ts` falham.
- **Trava provisória:** até a junção com a 2026-12-23-45, app, script e MCP de um rascunho eram recusados. Saiu com ela.
- **Gate curto em `d704317cd4`:** 81 arquivos, 1.606 testes passaram; tipos e lint sem erro. A conferência da tradução acusou uma marca antiga em `source-hashes.json`, corrigida no commit seguinte, com a conferência e os testes de tradução repetidos.
- **No navegador, no mesmo commit,** com servidor isolado: 23 itens lidos e 20 passados pelo fluxo; consulta cedo demais; lista em outro lugar; comando recusado; script barrado enquanto roda. O canal ficou igual, nenhum valor que o fluxo não lê apareceu e a página não teve erro. App e MCP foram provados só pelos testes, com sistemas falsos.
- **Desvios:** nenhum.
