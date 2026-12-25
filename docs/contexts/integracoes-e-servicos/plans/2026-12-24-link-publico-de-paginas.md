# Plano — link público de páginas (2026-12-21-03)

Estado: **aprovado** pelo usuário em 2026-12-24 (“Aprovo as cinco”). [Spec](../specs/2026-12-24-link-publico-de-paginas.md) · [ADR 0026](../../../architecture/decisions/0026-link-publico-de-paginas.md).

Stack do projeto; sem dependência nova, sem migração, sem serviço real. `server/index.ts` não cresce (troca de linhas); regra nova em módulo próprio. Parte da `main` já com a 2026-12-24-27.

Marcas: **[idx]** `server/index.ts`; **[rp]** `server/identity/route-permissions.ts`; **[loc]** `src/locales`.

## Ordem

| Fatia | Depende | Marcas |
| --- | --- | --- |
| F1 modelo do link | 2026-12-24-27 | — |
| F2 leitura anônima | F1 | idx |
| F3 autorização, revogação e Auditoria | F1 | idx rp loc |
| F4 tela | F3 | loc |
| F5 ferramenta do agente | F3 | — |
| F6 automação e mandato | F3, F5; 2026-12-14-28 (F3 ponta 2: tela e ferramenta; F4); 2026-12-13-13 (F7) | loc |
| F7 fechamento | todas | — |

F1 sozinha. Depois F2 e F3, com uma fila para `server/index.ts`. F4 e F5 em paralelo. `src/locales`: um dono por vez. Um dono só para `server/pages/` (F1, F2) e para `agents-catalog.ts` (F5 e, na 14-28, F3 e F4).

**Outras mudanças:** 2026-12-13-11 (grupos) não é dependência: as permissões são lidas por `may`. 2026-12-13-13 F0 (`server/action-class.ts`) deve classificar a publicação pública como "Enviar e pagar". 2026-12-13-14: pedido por ligação não publica (teste na F3). 2026-12-14-28 ([spec](../../provedores-e-ferramentas/specs/2026-12-24-autoridade-dos-agentes-e-mandato.md), [plano](../../provedores-e-ferramentas/plans/2026-12-24-autoridade-dos-agentes-e-mandato.md)): o ponto de extensão já está na `main`: `askPage(turn, page)` em `server/host/mandate.ts`, que recusa, e o lugar do campo `publicPages` em `shared/mandate.ts`. `page` é a pasta ou o arquivo de origem; o bot vem do `turn`.

Cada fatia começa pelo teste vermelho, que roda por `vt run` nos arquivos tocados e nos que os importam, com `tc` e `pnpm lint`.

## Tarefas

### F1 — Modelo do link

- **Arquivos:** `server/pages/public-links.ts` (novo, com teste), `server/pages/store.ts`, `publisher.ts`, `service.ts`, `shared/published-page.ts`, `packages/phone-protocol/src/published-page.ts`.
- **Produz:** `request`, `approve`, `rotate`, `setExpiry`, `revoke`, `resolve(token)`; token de 128 bits; cópia congelada por versão; validade; chave da organização lida por função; contagem de visitas. Padrão de visibilidade passa a "owner"; o ramo público do publicador deixa de chamar o Worker (o código dele fica).
- **Teste vermelho:** sem aprovação não há link; editar a página não muda a cópia; "ao vivo" aprovado atualiza, e para quando quem aprovou perde a permissão; vencido e revogado não resolvem; despublicar a página mata o link.
- **Tela / ferramenta:** nenhuma. **Sem pessoa:** `approve` exige a identidade de quem autorizou; não há caminho sem ela.

### F2 — Leitura anônima [idx]

- **Arquivos:** `server/pages/public-links.ts` (servir), `server/pages/service.ts` (`serveFile` passa a atender `/p/`, antes do portão de sessão, sem regra nova na tabela de rotas), `server/index.ts` (só a condição da linha do `serveStatic`), `scripts/dev-proxy.ts`, teste da borda em `deploy/caddy/` se houver.
- **Cabeçalhos:** `sandbox` sem `allow-same-origin` e sem navegação do topo, `connect-src` só na pasta do próprio link, `form-action 'none'`, `X-Robots-Tag: noindex`, `nosniff`, `no-referrer`, `no-store`; sem `Set-Cookie`.
- **Teste vermelho:** sem sessão lê os arquivos; token errado, vencido ou chave desligada dão 404; `POST` dá 405; caminho fora da cópia é recusado; a página não alcança `/api/`.
- **Conferir antes:** se o registro de acesso da borda grava o caminho com o token.

### F3 — Autorização, revogação e Auditoria [idx][rp][loc]

- **Arquivos:** `server/routes/public-links.ts` (novo), `server/routes/published-pages.ts`, `server/config.ts` (chave), `server/identity/route-permissions.ts` (lista e ações do link; a chave em rota já de `server.manage`), `shared/identity/audit-events.ts`, `server/identity/audit.ts`, `src/identity/audit-text.ts`, `server/index.ts` (encaixar a rota e revogar os links ao apagar o bot), `src/locales`.
- **Regras:** confirmação só de sessão da dona com `publish.create`; turno de agente nunca aprova; admin só revoga.
- **Teste vermelho:** ferramenta, rota interna, acesso total, turno sem pessoa e pedido por ligação não criam link; membro e outra pessoa levam 404; apagar o bot derruba; Auditoria sem token nem endereço.
- **Ferramenta:** F5. **Sem pessoa:** vencimento é apurado pelo relógio do próprio serviço e registrado.

### F4 — Tela [loc]

- **Arquivos:** `src/components/PublishedPageCard.tsx`, `src/components/app/PageTools.tsx`, `app-api.ts`, `src/components/published-apps/PublishedAppsPage.tsx` e cartões, a tela de configurações do servidor (a chave), `src/lib/published-apps.ts`, `server/host/published-apps.ts`, `src/locales`.
- **Tela:** cartão de confirmação com arquivos e validade; estados do cartão; lista central para admin.
- **Teste vermelho:** confirmar exige o gesto; quem não é dona não vê o botão; lista só para admin.
- **Verificação:** larga e estreita, Midnight e Daylight, `pnpm i18n:check`, guardas de `src/`.

### F5 — Ferramenta do agente

- **Arquivos:** `server/drivers/agents-pages-tools.ts`, `agents-catalog.ts` e o perfil sob demanda, goldens em `server/drivers/agents-catalog-goldens/`, `server/identity/internal-route-permissions.ts`, `server/routes/public-links.ts` (parte interna), `server/action-class.ts` (publicar com link público e o que amplia o link contam como "Enviar e pagar"; hoje `publish_page` é "Gravar e alterar").
- **Produz:** `publish_page` publica e atualiza, com `visibility: "public"` e validade (devolve "aguardando confirmação"); `unpublish_page` despublica; `page_links` (listar, tirar, trocar, validade, chave); o que amplia vira cartão. O texto que hoje manda usar hospedagem própria muda.
- **Teste vermelho:** quem pede define o alcance; bytes das definições medidos antes e depois.
- **Sem pessoa:** sem F6, a ferramenta recusa com o motivo.

### F6 — Automação e mandato [loc]

- **Arquivos:** `shared/mandate.ts` (`publicPages`), `server/host/mandate.ts` (implementar `askPage`), `mandate-store.ts`, `mandate-surface.ts`, `mandate-tool.ts` (ampliar pela conversa segue a regra que já existe ali), `server/routes/automation-mandate.ts`, `server/host/automation-log.ts`, `server/routes/public-links.ts`, `server/pages/public-links.ts`, `src/components/automations/`, `server/drivers/agents-catalog.ts` (campo `mandate` existente), `src/locales`.
- **Produz:** permissão por bot e origem, com validade; eventos `mandate-refused`, `mandate-waiting` e `data-egress` (`record`).
- **Teste vermelho:** publica e atualiza só a página autorizada; classe sozinha recusa; espera sobrevive a reinício e congela os arquivos pedidos; repasse não amplia; perder `publish.create` para de atualizar; assumir pede mandato novo.
- **Tela:** no editor da automação e na tela de Automações. **Ferramenta:** `trigger` e `trigger_info`.

### F7 — Fechamento

- Prova ponta a ponta em servidor isolado (os dois exemplos da spec), `context.md` de Integrações e de Identidade, ADR 0026 aceita, ledger e relatório, registro `entregue`.

## Efeitos e segurança

Disco: uma cópia por link, até 5 MB. Sem rede para fora, sem serviço externo, sem dependência. A retirada do publicador externo (`server/pages/client.ts`) não estava neste plano: o usuário a autorizou depois (Q800) e ela foi feita em fatia própria; `access.ts` fica, porque o compartilhamento de modelos o usa.

## Verificação e entrega

Focados por fatia, `pnpm typecheck`, `pnpm lint`; gate completo só com o sim do usuário. Commits `tipo(contexto): resumo (2026-12-21-03)`. PR e merge são do Chefe. A saída é o teste funcional do usuário.
