# Ledger 2026-12-21-03, link público de páginas

[Registro](../../../docs/changes/registro/2026-12-21-03.md) · [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-24-link-publico-de-paginas.md) · [grilling](grilling.md)

## Fatias

| Fatia | PR | Data | Estado |
| --- | --- | --- | --- |
| Spec, plano e ADR 0026 | #343 a #347 | 2026-12-24 | aprovados pelo usuário |
| F1 modelo do link | #373 | 2026-12-24 | na main |
| F2 leitura anônima | #375 | 2026-12-24 | na main |
| F3 pessoa, chave e Auditoria | #386 | 2026-12-24 | na main |
| F3, a dona tira o link sem a permissão | #390 | 2026-12-24 | na main |
| Remoção do publicador externo (Q800) | #394 | 2026-12-24 | na main |
| F4 tela | #413 | 2026-12-24 | na main |
| F5 ferramenta do agente | #423 | 2026-12-25 | na main |
| F6a só turno com pessoa renova o link (Q837, Q852) | #432 | 2026-12-25 | na main |
| F6b mandato no servidor | #477, #492 | 2026-12-25 | na main |
| F6c tela e conversa | — | 2026-12-25 | entregue ao Chefe |
| F8 log da borda (parcial) | #439 | 2026-12-25 | na main; só a URI provada, o resto pede a imagem de deploy |
| F7 fechamento | — | 2026-12-25 | entregue ao Chefe, com a pendência da F8 |

## Verificação não feita

Gate completo, modelo real e Caddy real com WAF.

## F6b — mandato no servidor (2026-12-25)

- `shared/mandate.ts` `publicPages`; `server/host/mandate.ts` `askPage`/espera; `server/pages/mandate-publish.ts`; `public-links.ts` `byMandate`/`discard`/fechados.
- Testes vermelhos antes: `server/pages/mandate-links.test.ts`, `server/host/mandate-tool.test.ts`; aceitação em `server/public-links-mandate.e2e.test.ts`.
- F6c: `public_pages` no `mandate` do `trigger` (mesmo objeto, o catálogo não muda), cartão com cada caminho e prazo; "Páginas públicas" no passo do mandato; arquivos da espera em Automações.
