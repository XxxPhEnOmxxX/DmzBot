# Ledger 2026-12-19-01, guarda de navegação da página do bot

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-19-guarda-da-pagina-do-bot.md) · [Plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-19-guarda-da-pagina-do-bot.md) · grilling: não há (correção, decisão em `decisions.md#guarda-da-pagina-do-bot`)

Branch: `dev/2026-12-19-01-guarda-da-pagina-do-bot` · PR: nenhum · CI: nenhum

## Estado

Desenho aceito em 2026-12-19. Tarefas 1 a 4 feitas, com a `origin/main` (até o #159) juntada em `5401fd5016`. A 5 espera o 6.6 na `main`. [Relatório](report.md).

**Retomada:** a tarefa 5 foi feita (veja a tabela). ~~PAUSA 19/12~~ (troca de conta do usuário): tarefas 1 a 4 e a correção do F-6 feitas e commitadas, nada publicado. Falta a tarefa 5 (depois de o 6.6 entrar na `main`) e o PR. Próximo passo exato: esperar o aviso da Chefe 2 de que o 6.6 entrou; então `git fetch origin && git merge origin/main` e, no `app-frame-sealed-ui.e2e.test.ts` que vier, ver o vermelho e adaptar (a página de teste serve a casca pelo `serveStatic`; `lacuna conhecida` vira parte do caso do sink vazio; o ponteiro anda em passos), como descreve a Tarefa 5 do plano.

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

- **F-6, veredito: defeito real**, anterior a esta mudança. Chrome 153 sobre Xvfb, entrada pelo X (XTest): na passagem A→B a página hospedeira recebe `pointerleave` em A, `pointerenter` e `pointermove` em B, e nenhum `focus` nem `blur` (janela ou iframe); `activeElement` é B, `hasFocus()` verdadeiro e `engaged()` de B falso, com o host de `origin/main` (srcdoc) e com o da casca. O `check()` só roda em `focus` do iframe e `blur` da janela. No CDP, passos atravessando o intervalo dão o mesmo resultado, mas sem `pointerenter`; um salto direto não engaja nem o primeiro quadro (artefato do CDP).
- **Correção, aceita pela Chefe (repassado pela Chefe 2) e aplicada:** `observe()` avalia a transição quando o host olha (movimento do ponteiro, saída do quadro, `engaged()`): só engaja se o foco foi visto em outro lugar, agora está no quadro e o ponteiro está sobre ele ou a 40 px. Nos três modos com movimento (CDP em passos e X), A→B e B→A engajam, e o quadro que recebe foco com o ponteiro longe não engaja nem depois de o ponteiro passar por cima.
- **F-7:** o ajudante ouve o clique em `window` com o ouvinte acrescentado na captura, para vir depois dos da própria página (o relatório do subagente B apontou a ordem; teste vermelho e correção em `d895695655`).

## F-6, correção de defeito anterior

O que a pessoa via: **a segunda página do bot não respondia ao clique até clicar fora** (links e envios recusados).

| Passo | Commit | Vermelho |
| --- | --- | --- |
| unitários | `3a73ea5942` | `counts focus that came straight from another frame`: `AssertionError: pointerenter true: expected false to be true`; 1 falha, 25 passam. O segundo (`does not count focus that was there before the pointer`) já passava; contra uma versão ingênua (`entered = over \|\| near()` sem a transição) ele falha: `seen elsewhere true: expected true to be false` |
| correção e prova no Chrome | `483cecfb4b` | e2e com o host anterior: `expect(await engaged()).toEqual([false, true])` recebeu `[false, false]`; com a correção, 23/23 |

Foco por Tab da própria pessoa continua engajando (regra anterior, sem mudança). Foco posto por script sem ponteiro não engaja, nem quando o ponteiro passa por cima depois.

- **F-8 (achado na tarefa 5, corrigido):** um formulário sem `preventDefault`, ao enviar, navega o quadro e o `frame-src` da casca o barra, e isso (a) recarrega a página e (b) na segunda vez a deixa no aviso do Chrome; antes só o `form-action` da página o barrava, sem efeito. O ajudante cancela o envio (o `onsubmit` da página continua a rodar). `form.submit()` por script não passa pelo evento e ainda recarrega a página uma vez. Provado com a sonda do `app-frame-sealed-ui`.
- **Limite do engajamento (F-6):** sem espaço nenhum entre dois quadros, o `agent-browser` não entrega o `pointerenter` ao app e a passagem direta não engaja; com o espaço dos cartões da conversa, sim. O caso do `app-frame-sealed-ui` dá 40 px de espaço, como a conversa.

## Ordem

O arquivo `app-frame-sealed-ui.e2e.test.ts` é da exec-p6ci e ainda não existe em nenhuma branch. A Tarefa 5 espera o 6.6 na `main`; o PR desta mudança também (o `smoke-app-frames.mjs` do `electron-smokes` quebraria).

## Tarefas

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 1, casca | `68b0746812` | `shell.test.ts`: módulo inexistente |
| 2, servidor e proxy (subagente A) | `262a476faa` | 5 falhas: proxy sem a casca (3), `serveStatic` sem a casca (1), e2e com a CSP padrão (1) |
| 3, host, ajudante e miniatura (subagente B; ordem do ouvinte pelo executor) | `d895695655` | 11 falhas em host, ajudante e miniatura; depois 1 em `helper.test.ts` (ouvinte da página em `window`) |
| 4, prova no Chrome (subagente C) | `cc2ae0c1b8` | host e miniatura de `origin/main`: 14 falhas, com `leak-href`, `-replace`, `-meta`, `-data`, `-link`, `-relative`, `-onload` e `-thumb` no sink |
| 5, com o 6.6 na `main` (#163) | ver abaixo | `app-frame-sealed-ui` com o host da `main`: 3 falhas: sandbox/`src` do quadro; `expected [ 'GET /location' ] to deeply equal []`; `expected [ false, false ] to deeply equal [ false, true ]` |
| 5b, formulário | commit `fix(interface): o envio de um formulário…` | `helper.test.ts`: o envio chega à página e não é cancelado (`expected false to be true`) |
