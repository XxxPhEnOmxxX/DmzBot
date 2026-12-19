# Plano: guarda de navegação da página do bot (2026-12-19-01)

[Spec](../specs/2026-12-19-guarda-da-pagina-do-bot.md) · [Decisão](../../../changes/decisions.md#guarda-da-pagina-do-bot)

**Objetivo:** a página do bot não consegue mandar pedido para fora por navegação. **Arquitetura:** casca do próprio servidor com `frame-src 'none'` e o `srcdoc` dentro, com repasse transparente de `postMessage`. **Stack:** a do repositório; nenhuma dependência nova.

## Restrições globais

- Sandbox exato `allow-scripts allow-forms` nos dois quadros; nunca `allow-same-origin`.
- CSP da casca exata: `frame-src 'none'; frame-ancestors 'self'; sandbox allow-scripts allow-forms`.
- Não mudar `PAGE_HEADERS`, `WebPanelPage`, `SiteFrame`, `SiteThumb`, `HtmlFilePreview`.
- `server/index.ts` sem mudança. `.github/workflows/ci.yml`, `scripts/ci-scope.mjs` e `app-frame-sealed-ui.e2e.test.ts` só na Tarefa 5.
- Testes pela trava (`vaga`, atalhos `vt run <arquivos>` e `tc`). Chrome: `DMZ_UI_E2E=1 DMZ_BROWSER_SANDBOX=0`.
- Commits `tipo(interface): resumo (2026-12-19-01)`, autoria de Isaque Gonsalves, sem coautoria. Sem push, PR ou merge.

## Revisar com atenção

1. Página do bot forjando `dmzShell` ou mandando mensagem de janela que não é a da casca → ignorada (Tarefas 1 e 3).
2. Página que navega ao carregar → uma recarga e para (Tarefa 3).
3. Tema trocado com o quadro aberto → fundo continua transparente (Tarefas 1 e 3).
4. `retire()` com a casca no meio (move os dois quadros sem recarregar) (Tarefa 4).
5. Página de 1 MB no `srcdoc` por `postMessage` (Tarefa 4).

## Tarefa 1: a casca (contrato; vem antes das outras)

**Criar** `shared/app-frame/shell.ts` (sem imports) e `shared/app-frame/shell.test.ts`.

**Produz:** `shellReport(data): "ready" | "loaded" | "blocked" | undefined`, `shellLoad(srcdoc, theme?)`, `shellTheme(theme)`, `APP_FRAME_SHELL_PATH = "/app-frame-shell"`, `APP_FRAME_SHELL_CSP`, `APP_FRAME_SHELL_SCRIPT`, `APP_FRAME_SHELL_HTML`, com as cinco mensagens da spec.

- [ ] Vermelho: testes `a CSP da casca é exata e não limita scripts nem rede` (igualdade de string), `load cria um quadro com sandbox exato e o srcdoc literal, uma vez`, `ignora load de outra origem ou de outra janela`, `repassa nos dois sentidos e descarta dmzShell vindo da página`, `theme muda o color-scheme dos dois`, `avisa blocked só para frame-src`, `sem pai não faz nada`. O script roda em jsdom com `parent`, `location` e `document` falsos injetados (`new Function`).
- [ ] Implementar. O script:

```js
(function () {
  if (parent === window) return;
  var app = location.origin, inner = null;
  var scheme = function (theme) {
    if (theme !== "light" && theme !== "dark") return;
    document.documentElement.style.colorScheme = theme;
    if (inner) inner.style.colorScheme = theme;
  };
  document.addEventListener("securitypolicyviolation", function (event) {
    if (event.effectiveDirective === "frame-src") parent.postMessage({ dmzShell: "blocked" }, app);
  });
  addEventListener("message", function (event) {
    var data = event.data, shell = data && typeof data === "object" ? data.dmzShell : undefined;
    if (event.source === parent) {
      if (event.origin !== app) return;
      if (shell === "theme") return scheme(data.theme);
      if (shell === "load") {
        if (inner || typeof data.srcdoc !== "string") return;
        inner = document.createElement("iframe");
        inner.setAttribute("sandbox", "allow-scripts allow-forms");
        inner.setAttribute("referrerpolicy", "no-referrer");
        inner.setAttribute("title", document.title);
        scheme(data.theme);
        inner.srcdoc = data.srcdoc;
        inner.addEventListener("load", function () { parent.postMessage({ dmzShell: "loaded" }, app); });
        document.body.appendChild(inner);
        return;
      }
      if (inner) inner.contentWindow.postMessage(data, "*");
      return;
    }
    if (inner && event.source === inner.contentWindow && shell === undefined) parent.postMessage(data, app);
  });
  parent.postMessage({ dmzShell: "ready" }, app);
})();
```

HTML: `<!DOCTYPE html><meta charset="utf-8"><meta name="color-scheme" content="light dark"><style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}iframe{display:block;width:100%;height:100%;border:0}</style><body><script>…</script>`.
- [ ] Verde; commit `feat(interface): casca da página do bot (2026-12-19-01)`.

## Tarefa 2: servidor e proxy de desenvolvimento

**Modificar** `server/static-files.ts`, `scripts/dev-proxy.ts` e os testes deles; **criar** `server/app-frame-shell.e2e.test.ts`.

**Consome:** `APP_FRAME_SHELL_PATH/CSP/HTML`.

- [ ] Vermelho: `serveStatic("/app-frame-shell", null)` responde 200 com a tabela de cabeçalhos da spec; `PAGE_HEADERS` de `/` sem mudança; e2e no modo servidor, sem cookie: 200, a CSP exata (não a padrão do `http-guard`); `devProxy` leva `/app-frame-shell` ao servidor, com e sem `DevCaller`.
- [ ] Implementar `sendShell(res)` em `static-files.ts`, chamado no começo de `serveStatic`; entrada no `devProxy` (sem cookie).
- [ ] Verde; commit `feat(interface): o servidor entrega a casca (2026-12-19-01)`.

## Tarefa 3: o host

**Modificar** `src/components/app/app-frame-host.ts`, `shared/app-frame/helper.ts`, `src/components/published-apps/LocalAppThumb.tsx` e os testes deles.

**Consome:** `APP_FRAME_SHELL_PATH`, `shellReport`, `shellLoad`, `shellTheme`.

- [ ] Vermelho: `monta a casca por src, sem srcdoc, com o sandbox de sempre`; `ready manda load com o srcdoc literal e o tema`; `tema novo manda theme`; `blocked refaz a ponte e a casca uma vez`; `segundo blocked não refaz`; `dmzShell de outra janela é ignorado`. Os casos atuais passam a mandar `ready` antes.
- [ ] Implementar: a ponte passa a sair de `makeBridge()`; `restart()` faz `bridge.dispose()`, `bridge = makeBridge()`, `said = undefined`, `onSelection(null)` e reatribui `iframe.src`.
- [ ] Ajudante, clique em `a`/`area` sem `defaultPrevented`, ouvido em `window` na fase de bolha (os tratadores da página vêm antes): `href` começando em `#` → `preventDefault()` e `scrollIntoView()` no id ou `name` (vazio: topo); `href` começando em `http:`, `https:` ou `//` → `preventDefault()` e `api.open(url absoluta)`, com a recusa do host ignorada; o resto, sem mudança. Testes vermelhos em `helper.test.ts`.
- [ ] Miniatura: a mesma casca; `loaded` mostra, `blocked` desiste e mostra a marca do app. Teste vermelho em `LocalAppThumb.test.ts`.
- [ ] Verde; commit `fix(interface): a página do bot monta dentro da casca (2026-12-19-01)`.

## Tarefa 4: prova no Chrome

**Criar** `scripts/testing/app-frame-shell-ui.e2e.test.ts`: servidor de teste que entrega a página hospedeira e, para o resto, o `serveStatic` real; `app-frame-host.ts` empacotado com esbuild; `createChatApps` em memória; sink HTTP; driver dos outros `*-ui.e2e` (`agentBrowser`).

- [ ] Casos: link `https://` clicado pela pessoa (com e sem `target`) abre outra aba com a URL (chamada de `dmzbot.open`), sem pedido do quadro ao sink; link relativo e `https://` de página que pula o ajudante (`stopPropagation`) são barrados; `#secao` rola sem recarregar; a miniatura continua desenhando (captura de tela) e não vaza; `location.href`, `location.replace`, link clicado pela pessoa, `meta refresh` e `data:` não chegam ao sink, e a página volta uma vez; página que navega ao carregar não entra em laço; `parent.location`/`top.location` lançam; altura ≥ 300 da página presa à viewport; clique engaja e move entre dois quadros; quadro que toma o foco sozinho não engaja; `dmzbot.send` sem engajamento recusado e com engajamento chega; `retire()` responde o teardown; srcdoc de 1 MB; página de pasta, com os cabeçalhos do modo servidor na página hospedeira, carrega o CSS e a imagem da pasta; um iframe comum da mesma página ainda carrega o sink (a guarda não vaza para outros quadros).
- [ ] Vermelho: rodar com o `app-frame-host.ts` de `origin/main` (sem casca) e colar no ledger a saída com os pedidos no sink.
- [ ] Verde com o código novo; rodar também `published-apps-ui`, `page-point-highlight-ui`, `room-pages-ui` e `inline-page-height-ui` (sem editar) e `WebPanelPage.test.ts`.
- [ ] Commit `test(interface): prova no Chrome da guarda da página do bot (2026-12-19-01)`.

## Tarefa 5: depois que o passo 6.6 estiver na `main`

- [ ] `git merge origin/main`.
- [ ] Em `app-frame-sealed-ui.e2e.test.ts`: o servidor de teste entrega a casca (`serveStatic`), as leituras de `srcdoc` e de `probe` passam pela casca, e `lacuna conhecida` vira parte do caso do sink vazio. Ver o vermelho antes de adaptar.
- [ ] Ligar o arquivo novo no `ui-smoke` (`ci.yml`) e em `JOB_TESTS` (`ci-scope.mjs`), no mesmo commit.
- [ ] Charter, regra 5 da spec de chat apps, linha do registro (links), ledger.
- [ ] `pnpm lint`, `tc`, testes focados; conferir na tela, Midnight e Daylight, largo e estreito, uma página do bot na conversa e em tela cheia.

Esta mudança não pode ir à `main` antes do 6.6: o job `electron-smokes` ainda roda `smoke-app-frames.mjs`, que monta o `app-frame-host.ts` sem servir a casca e quebraria.

## Divisão do trabalho

A Tarefa 1 é do executor (é o contrato). Depois, em paralelo, sem arquivos cruzados: subagente A na Tarefa 2, subagente B na Tarefa 3 (host, ajudante e miniatura), subagente C na Tarefa 4 (o vermelho dele usa o host de `origin/main`; o verde espera A e B). Docs, ledger, `ci.yml`, `ci-scope.mjs` e a Tarefa 5 ficam com o executor. Subagentes não commitam. A Chefe liberou os subagentes (base: a decisão de 18/12, commit `6275681ffd` na branch p6-ci).

## Efeitos

Sem migração, dados, contrato de API, dependência ou serviço real. Sem push, PR ou merge nesta sessão.
