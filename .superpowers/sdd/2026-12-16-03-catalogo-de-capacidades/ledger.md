# Ledger 2026-12-16-03, catálogo de capacidades do bot

[Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-22-catalogo-de-capacidades.md) · [Plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-22-catalogo-de-capacidades.md) · [grilling](grilling.md) · sem ADR ([motivo](../../../docs/changes/registro/2026-12-16-03.md#sem-adr))

Branch: `dev/2026-12-16-03-f1-catalogo` · PR: a abrir · CI: sem execução

## Estado

Dez fatias, um PR cada. Documentos na `main` pelo [PR #256](https://github.com/XxxPhEnOmxxX/DmzBot/pull/256). F1 pronta para revisão.

## Tarefas

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| F1 catálogo, ferramentas e API | `696a60fa6e` | `shared/capabilities.test.ts` (módulo ausente); `agents-tool-groups.test.ts`: 4 vermelhos com o catálogo só de dados (nenhuma ferramenta colocada, nada cortado, recusa ausente); `shared/tool-groups.test.ts` (2), `server/tool-groups.test.ts`, `bot-patch.test.ts` (400 em vez de 200), `share.test.ts` (id descartado), `app-settings/host.test.ts` (`bots.tools` apagava o id novo), `ToolGroupsCard.test.ts` (`toolsOffAfter` ausente) |

## Decisões de execução da F1

- **Catálogo no pacote:** `packages/phone-protocol/src/capabilities.ts`; `shared/capabilities.ts` só reexporta, como já faz `shared/tool-groups.ts`.
- **`meetings`:** saiu do cartão Ferramentas do bot, com os textos. O cartão deixa de reenviar o valor salvo, que a API agora recusa. É a única mudança em `src/`.
- **`bots.tools`:** segue com os quatro grupos e preserva o que mais estiver desligado no bot. O plano não previa que a regravação apagaria os ids novos.
- **Recusa:** fica em `server/drivers/agents-mcp.ts`, antes de `agents-call.ts`. Ferramenta que o bot nunca teve continua `Unknown tool`.
- **Linha do prompt:** a de hoje passa a nomear os ids novos. O texto curto e os tetos são da F2.
- **`server/engine-images.ts` e `server/package-import.ts`:** não mudaram. Desligar `images` já tirava as ferramentas nativas de imagem e vídeo do motor; o pacote filtra por `isToolGroup`, que agora conhece os ids novos.

## A abrir nas próximas fatias

- **F5:** a recusa e a linha do prompt mandam religar em Settings (Access, Tools). Para as nove capacidades sem chave na tela, isso só vale quando a F5 entregar o cartão; até lá, só a API as desliga e religa. Os tokens do cartão são fixos, e os de `images` não contam `generate_video` (com chave de vídeo, cerca de 1.060 em vez de 480).
- **F6:** a API recusa `files`, `web` e `subagents` em `toolsOff` (400, com o motivo) porque o driver ainda não os corta. A F6 abre: tirar os três do `Exclude` de `ToolGroup`, do filtro de `TOOL_GROUPS` e de `toolsOffRefusal`, e conferir os nomes em `natives`.
