# Ledger 2026-12-19-01, guarda de navegação da página do bot

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-19-guarda-da-pagina-do-bot.md) · [Plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-19-guarda-da-pagina-do-bot.md) · grilling: não há (correção, decisão em `decisions.md#guarda-da-pagina-do-bot`)

Branch: `dev/2026-12-19-01-guarda-da-pagina-do-bot` · PR: nenhum · CI: nenhum

## Estado

Desenho aceito em 2026-12-19; tarefas 1 a 4 em execução. A 5 espera o 6.6 na `main`.

## Contexto e ADR

Interface e desktop (os assets estáticos e o quadro são dele). Nenhuma ADR trata de CSP, cabeçalhos, iframe ou app-frame; sem emenda.

## Experimento no Chrome 153 (scratch, fora do repositório)

Página hospedeira → casca (CSP `frame-src 'none'; frame-ancestors 'self'; sandbox allow-scripts allow-forms`) → `srcdoc` com CSP própria; sink HTTP em loopback.

| Ataque | Sink | Depois |
| --- | --- | --- |
| `location.href`, `location.replace`, link, `data:`, `meta refresh` | vazio | violação `frame-src` na casca; o quadro de dentro carrega o aviso de bloqueio (a página morre) |
| `parent.location`, `top.location` | vazio | `SecurityError` |
| `target=_parent` | vazio | nada acontece |
| link `#sec` | vazio | também é barrado (resolve contra o endereço do pai) |
| `location.hash=` | vazio | funciona |
| `location.reload()` | vazio | recarrega, sem violação (em laço se rodar ao carregar; já é assim hoje) |
| controle, sem `frame-src`: `href` e link | **chegam** | |

Repasse de mensagens nos dois sentidos, `innerHeight` = altura do quadro de fora, e clique real dentro da página deixa `document.activeElement` = quadro de fora com `hasFocus()` verdadeiro.

## Decisões (aceite da Chefe, repassado pela Chefe 2 em 2026-12-19)

- Desenho aceito; subagentes A (servidor e proxy), B (host, ajudante, miniatura) e C (prova no Chrome), sem commit deles.
- **D1:** depois de um bloqueio, refazer a página uma vez por montagem.
- **D2:** o ajudante trata `#secao` com `scrollIntoView`.
- **Condição:** link `https://` comum não vira clique morto: o ajudante chama `dmzbot.open` (o host exige engajamento). O guia do `show_html` (`server/drivers/agents-app-tools.ts`) não manda usar links comuns: ensina `dmzbot.open(url)`; o texto não muda. A skill `data-dashboards` também não fala de links na página.
- **F-2, decisão da Chefe, dentro da aprovação do usuário:** `LocalAppThumb` entra na mesma casca nesta mudança.
- Safari e Firefox vão para o report, nas provas da VM real (do usuário).
- Navegação entre páginas de vários HTML: achado, sem mudança nova. F-5 vai no PR como melhora, com a prova.

## Achados

- **F-2 (decisão pendente):** `LocalAppThumb` roda o `srcdoc` do app salvo (página de `show_html`, `server/local-apps/service.ts:170`) com `allow-scripts`, fora do `mountAppFrame`: ao aparecer na tela de Apps, a página pode navegar sozinha e vazar do mesmo jeito. A tarefa manda não mudar a miniatura. Recomendo incluí-la na casca (um arquivo), com o aval do usuário ou como mudança nova.
- **F-3:** resolvido pela condição acima nas páginas do bot. Num app MCP, um link comum deixa de navegar dentro do quadro (o SDK tem `openLink`).
- **F-4:** WebRTC e resolução de DNS não são navegação e não foram verificados.

- **F-5 (defeito atual, anterior a esta mudança):** página de pasta está quebrada no modo servidor. A página do app sai com `frame-ancestors 'none'; object-src 'none'; base-uri 'none'`, o `srcdoc` herda e ignora o `<base>`. Provado no Chrome 153 com `applyIdentityHeaders`, `createPageFiles` e `botHtmlDocument` reais (servidor de teste, não o servidor lançado): só a página e o `favicon` são pedidos; o link vai a `/page2.html` e o quadro mostra erro. Sem esses cabeçalhos (controle), os arquivos carregam e o link abre a `page2.html` por `/api/page-files/<token>/`, que responde com `sandbox allow-scripts; default-src 'none'`: só texto, sem CSS, imagem, script nem ajudante. Com a casca, os arquivos voltam a carregar e o link é barrado sem pedido. A prova da Tarefa 4 ganha um caso de página de pasta.

## Ordem

O arquivo `app-frame-sealed-ui.e2e.test.ts` é da exec-p6ci e ainda não existe em nenhuma branch. A Tarefa 5 espera o 6.6 na `main`; o PR desta mudança também (o `smoke-app-frames.mjs` do `electron-smokes` quebraria).

## Tarefas

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 1 a 5 | | |
