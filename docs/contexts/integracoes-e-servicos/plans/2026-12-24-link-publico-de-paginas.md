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

## Emenda de 25/12 — o que falta

Detalha a spec aprovada; não decide nada novo. O que depende de decisão está marcado como **pendente**. Entregue: F1 a F5 e a remoção do publicador externo ([ledger](../../../../.superpowers/sdd/2026-12-21-03-link-publico/ledger.md)). Falta: F6a (decisão da Q837), F6, F8 (correção, nova) e F7, que fecha.

### F6 — Automação e mandato

**Ponto de partida (25/12).** `askPage(turn, page)` em `server/host/mandate.ts` recusa e não tem chamador além do teste; `shared/mandate.ts` não tem o campo, só o comentário do ponto de extensão. Com a F5, `publish_page` com `visibility: "public"` em turno sem pessoa é recusado inteiro, antes de publicar (`server/routes/published-pages.ts`).

**Depende de:** F5 na `main`; 2026-12-14-28 F3 (ponta 2) e F4; 2026-12-13-13 F7. Quem pegar a fatia confere o estado das três antes de começar.

**O que muda**

- `shared/mandate.ts`: `publicPages`, lista de `{ bot, origem (pasta ou arquivo), validade ou sem prazo }`. Mandato sem o campo não autoriza página nenhuma.
- `server/host/mandate.ts` (`askPage`), `mandate-store.ts`, `mandate-surface.ts`, `mandate-tool.ts`, `server/routes/automation-mandate.ts`, `server/host/automation-log.ts`.
- `server/routes/published-pages.ts`: a recusa fixa do turno sem pessoa passa a perguntar a `askPage`, com a pasta ou o arquivo resolvidos pelo servidor (nunca o texto que o agente mandou).
- `server/pages/public-links.ts`: entrada própria para o link autorizado por mandato. `request` e `approve` das pessoas não mudam.
- `server/pages/publisher.ts`: a atualização de um link de mandato passa pela mesma pergunta, também na republicação automática da pasta.
- `src/components/automations/`, `server/drivers/agents-catalog.ts` (campo `mandate`), `src/locales`.

**Testes vermelhos primeiro**

1. Rotina com a pasta no mandato publica o link sem cartão; a segunda execução atualiza o mesmo endereço.
2. Outra pasta, outro bot, um arquivo fora da pasta, ou só a classe "Enviar e pagar": recusa, evento `mandate-refused`, nenhum link, e o resto da execução segue.
3. Com "esperar aprovação": pedido em Automações com os arquivos congelados da versão, que sobrevive a reinício; a resposta é da pessoa, pela sessão do navegador.
4. Repasse para outro bot e a própria automação não ampliam o mandato; pela conversa, o agente propõe e a pessoa confirma.
5. Quem deu a permissão perde `publish.create`: o link para de atualizar e fica na última versão. Pasta ou validade fora do mandato: idem. Vale para o link "atualizar sozinho" confirmado por pessoa: a rotina só o renova com a página no mandato.
6. Vencido ou tirado: a automação não recria o link sozinha.
7. Outra pessoa assume a automação: mandato e página novos; o link antigo fica congelado na lista.
8. A chave desligada e o teto de validade da instalação valem também para o link de mandato.
9. A resposta da ferramenta à rotina continua sem o endereço; `data-egress` é registrado sem ele.

**Critério de aceite:** o exemplo do Marcos, da spec, em servidor isolado com motor falso: publica na primeira execução, atualiza na segunda, e a tentativa de outra pasta aparece recusada na tela de Automações.

**O que não muda:** o caminho com pessoa (pedido, prévia, confirmação); `page_links` em turno sem pessoa (só listar, tirar, desligar); Auditoria sem token nem endereço; a leitura anônima.

**Q837 (respondida em 25/12, opção b): quando a cópia pública é renovada.** A rotina só atualiza o link se o mandato dela incluir publicar aquela página; sem isso o link fica na última cópia autorizada. Vale também para o link "atualizar sozinho".

O ponto de decisão é a publicação, e o padrão é **não renovar**:

| Quem publicou | Renova o link "atualizar sozinho"? |
| --- | --- |
| `publish_page` em turno com pessoa | Sim. Em conversa marcada, só depois do cartão da ADR 0022, que já segura a chamada |
| A própria pessoa, pela tela | Sim |
| Turno sem pessoa (rotina, evento, pedido por ligação) com a página no mandato (`askPage`) | Sim (F6) |
| Turno sem pessoa sem a página no mandato | Não; a página interna atualiza |
| Republicação por relógio da pasta "ao vivo" | Não: não há turno identificável |

"Atualizar versão pública", confirmado por pessoa, continua valendo em todos os casos.

### F6a — Só turno com pessoa renova o link

**Q852 (25/12):** o link público deixa de acompanhar a pasta "ao vivo", mesmo quando a mudança vem de conversa da própria pessoa; o usuário respondeu “A recomendação” (transmitida pelo Chefe).

Primeira parte da F6, sem depender da 2026-12-14-28 nem da 13-13: entra logo depois da F5.

**O que muda:** `server/pages/publisher.ts` (a publicação diz se renova o link; quem não diz, não renova), `server/routes/published-pages.ts` (a ferramenta renova só fora de `unattended`; a rota da tela renova), e a frase de "atualizar sozinho" no diálogo (`src/components/public-links/`, `src/locales`): o link passa a acompanhar quando a página é publicada numa conversa com a pessoa ou pela tela, não a cada mudança da pasta.

**Testes vermelhos primeiro:** rotina republica e o link fica na cópia anterior; pedido por ligação, idem; a pasta "ao vivo" muda, a página interna atualiza e o link não; turno com pessoa e a tela renovam; em conversa marcada, renova só depois do cartão.

**Critério de aceite:** em servidor isolado, a rotina regrava a página e o endereço público continua mostrando a versão anterior; a pessoa pede a publicação e ele passa a mostrar a nova.

**O que não muda:** a página só da pessoa (inclusive a pasta "ao vivo"); pedido, prévia e confirmação; validade, troca e retirada.

A F6 acrescenta a esta porta o caso do mandato (testes 1 e 5 acima).

### F8 — Log da borda sem o endereço (correção)

**Resultado (25/12):** o filtro cobre a URI (`request>uri`), não o texto da mensagem; o critério de todas as entradas não se cumpre sem decisão nova. Detalhe no [registro](../../../changes/registro/2026-12-21-03.md).

**Problema.** `deploy/caddy/Caddyfile.template` aplica `import waf On` a `/p/`. Quando uma regra casa, o WAF pode escrever a URI, com o token, no log do Caddy. Não conferido: o `caddy` desta VM (2.6.2) não tem o módulo do WAF.

**Depende de:** nada no código. Construir a imagem de `deploy/caddy/Dockerfile` baixa pacotes e **não está autorizado**: a fatia prova o que dá sem o módulo do WAF.

**O que muda:** `deploy/caddy/Caddyfile.template` (formato do log e filtro que troca `/p/<token>/` por `/p/<redigido>/`) e `scripts/testing/deploy-caddyfile.test.ts`.

**Teste vermelho primeiro:** o filtro do modelo, aplicado a uma entrada de log de mentira com o token na mensagem e na URI, deixa o token passar (hoje não há filtro).

**Critério de aceite:** nenhuma das entradas de mentira sai com o token, o resto da entrada fica, e o Caddyfile gerado mantém as regras e o modo do WAF. **Não provado, pede ambiente com a imagem de deploy:** o que o WAF escreve de fato, em que campo, se o filtro o alcança, e se o pedido continua bloqueado (403). A pendência do registro fica aberta até essa prova.

**O que não muda:** as regras e o modo do WAF em `/p/` e nas outras rotas; o limite por IP; o servidor. Se o filtro não alcançar a mensagem do WAF, afrouxar o WAF em `/p/` é decisão nova: perguntar, não fazer.

### F7 — Fechamento

**Depende de:** F6a, F6 e F8.

**O que muda:** `context.md` de Integrações e de Identidade, registro `entregue`, `report.md` e o ledger. A ADR 0026 já está aceita.

**Critério de aceite:** os seis critérios da spec, cada um com o teste que o prova citado no relatório, e os dois exemplos da spec em servidor isolado. Teste vermelho só para o critério que não tiver prova. **O que não muda:** código de produto.

### Testes que chamam as rotas ou a ferramenta sem importar o módulo

Rodar junto em qualquer fatia que toque publicação ou link:

- Ponta a ponta: `server/public-links.e2e.test.ts`, `server/published-pages.e2e.test.ts`, `server/folder-pages.e2e.test.ts`, `server/identity/published-page-link.e2e.test.ts`, `server/identity/internal-routes.e2e.test.ts`, `server/identity/agent-denials.e2e.test.ts`, `server/tool-groups.e2e.test.ts`, `server/conversation-capabilities.e2e.test.ts`.
- Por fora do módulo: `server/index-10.test.ts`, `server/agents-turn.test.ts`, `server/chat-apps.test.ts`, `server/secret-folder.test.ts`, `server/system-prompt.test.ts`, `server/bot-capabilities.test.ts`, `server/turn-prompt-budget.test.ts`, `server/drivers/agents-*.test.ts`, `server/identity/internal-route-permissions.test.ts`, `server/host/{internal-turn-gate,conversation-capabilities,agent-denials,automation-log}.test.ts`, `server/routes/app-hosting.test.ts`, `server/perf/{process-health,perf-privacy,disk-categories}.test.ts`, `scripts/dev-proxy.test.ts`, `scripts/testing/deploy-caddyfile.test.ts`.
- Para atualizar a lista: `git grep -lE "publish_page|pages/publish|api/public-links|page_links|/p/" -- '*.test.ts'`.
