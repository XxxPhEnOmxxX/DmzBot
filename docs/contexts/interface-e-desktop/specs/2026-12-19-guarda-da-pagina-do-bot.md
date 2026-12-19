# Guarda de navegação da página do bot no navegador (2026-12-19-01)

[Registro](../../../changes/README.md) · [Decisão](../../../changes/decisions.md#guarda-da-pagina-do-bot) · [Plano](../plans/2026-12-19-guarda-da-pagina-do-bot.md) · Contexto: Interface e desktop.

## Objetivo

No navegador, a página que o bot mostra na conversa (`show_html`, e os apps MCP, que usam o mesmo quadro) navega sozinha para fora (`location.href`, `<a href>`, `meta refresh`) e leva dados no endereço. Depois desta mudança o pedido não sai.

Critério de aceite: num Chrome real, com um sink HTTP, nenhuma dessas navegações chega ao sink; altura, engajamento por clique, `dmzbot.send`, seleção, título, modo apontar, origem opaca e a saída do quadro continuam como hoje; painel web, sites publicados e prévia HTML não mudam.

## Escopo

Incluído: o quadro montado por `mountAppFrame` (conversa, sala, tela cheia, prévia, app salvo aberto, apps MCP) e a miniatura do app salvo (`LocalAppThumb`, decisão da Chefe dentro da aprovação do usuário).

Links da página do bot: um clique em `<a href="https://…">` (ou `http:`, `//`), com ou sem `target`, não vira clique morto. O ajudante (`helper.ts`) o entrega ao `dmzbot.open`, que o host só atende depois do engajamento, e o site abre onde o `dmzbot.open` abre (outra aba). Link relativo não passa pelo ajudante e é barrado. Apps MCP não têm o ajudante: usam o `openLink` do SDK.

Fora: `frame-src` na página do app (recusado pelo usuário); `WebPanelPage`, `SiteFrame`, `SiteThumb`, `HtmlFilePreview`, `WordViewer`; o desktop e o celular (saem do produto); navegação entre os HTML de uma página de pasta (achado, sem mudança); canais que não são navegação (WebRTC, resolução de DNS: não verificados).

Sem ADR: nenhuma ADR trata de CSP, cabeçalhos, iframe ou app-frame (0005, 0010 e 0012 citam o sandbox dos bots, que é outro). A casca é arquivo estático fora de `/api`, público como o bundle, e não entra na tabela de permissões da ADR 0010.

## Design

```
página do app  (frame-ancestors 'none', sem frame-src: sem mudança)
└─ <iframe sandbox="allow-scripts allow-forms" src="/app-frame-shell">   casca, origem opaca
     └─ <iframe sandbox="allow-scripts allow-forms" srcdoc=…>            página do bot, como hoje
```

A política `frame-src 'none'` da casca vale para toda navegação do quadro de dentro, inclusive a iniciada por ele. `about:srcdoc` não passa por `frame-src`.

### Como a casca é servida

`GET /app-frame-shell`, texto constante de `shared/app-frame/shell.ts`, respondido por `serveStatic` (`server/static-files.ts`) antes de olhar `staticDir` (assim vale também no `pnpm dev`, com o proxy do Vite). `server/index.ts` não muda.

| Cabeçalho | Valor |
| --- | --- |
| `content-type` | `text/html; charset=utf-8` |
| `content-security-policy` | `frame-src 'none'; frame-ancestors 'self'; sandbox allow-scripts allow-forms` |
| `x-frame-options` | `SAMEORIGIN` |
| `referrer-policy` | `no-referrer` |
| `cache-control` | `no-cache` |
| `x-content-type-options` | `nosniff` |

A CSP da casca é herdada pelo `srcdoc`. Por isso ela **não** pode ter `default-src`, `script-src`, `style-src`, `connect-src` nem `img-src`: cortaria os CDNs da página do bot e os domínios dos apps MCP. Um teste trava o texto exato.

No modo servidor, `applyIdentityHeaders` mantém a CSP que o próprio handler define (só troca a de `PAGE_HEADERS`), então a da casca fica.

### Mensagens (chave `dmzShell`)

| Sentido | Mensagem | Efeito |
| --- | --- | --- |
| casca → app | `{dmzShell:"ready"}` | o app responde com `load` |
| app → casca | `{dmzShell:"load", srcdoc, theme?}` | a casca cria o quadro de dentro (uma vez por documento da casca) |
| app → casca | `{dmzShell:"theme", theme}` | `color-scheme` da casca e do quadro de dentro (para o fundo continuar transparente) |
| casca → app | `{dmzShell:"loaded"}` | o quadro de dentro carregou (a miniatura espera por isso) |
| casca → app | `{dmzShell:"blocked"}` | violação de `frame-src` |

Todo o resto é repassado nos dois sentidos, sem olhar. Assim `event.source === iframe.contentWindow` e `iframe.contentWindow.postMessage` continuam valendo no app, e a ponte, a seleção, o título e o modo apontar (`PageTools.tsx`) não mudam.

Regras de segurança da casca:

1. Só obedece mensagem com `event.source === parent` e `event.origin === location.origin`; se `parent === window`, não faz nada.
2. Da página do bot só repassa o que vem do quadro de dentro e **não** tem a chave `dmzShell` (senão a página forjaria `ready` ou `blocked`).
3. O `srcdoc` entra só por `postMessage`, nunca por URL. Nada do pedido entra no HTML da casca.
4. A página do bot continua com o sandbox e a CSP de hoje; `parent.location` e `top.location` lançam `SecurityError` (visto no Chrome 153).

### O que muda em `app-frame-host.ts`

- `iframe.src = APP_FRAME_SHELL_PATH` no lugar de `iframe.srcdoc`; `sandbox`, `referrerpolicy` e estilos iguais.
- `ready` → `load` com o `srcdoc` literal; `contextChanged` com tema manda também `theme`.
- `blocked` → refaz a página **uma vez** por montagem: nova ponte e casca recarregada. Depois disso fica o aviso de bloqueio do Chrome (sem laço).
- `LocalAppThumb.tsx` usa a mesma casca; `loaded` mostra a miniatura e `blocked` volta à marca do app.
- Altura, engajamento, `retire`/`moveBefore` e `teardown`: sem mudança de código; o `iframe` do app continua sendo o elemento medido, focado e movido.

### Comportamentos que mudam

- O Chrome troca o conteúdo do quadro por um aviso de bloqueio quando barra uma navegação (visto). Sem a recarga acima, um clique num link comum apagaria a página. A recarga perde o estado que a página tinha (o desktop mantinha o documento).
- Link `#secao` dentro da página: o `srcdoc` resolve contra o endereço do pai, então **é** navegação. Hoje no navegador já quebra (leva ao app, recusado por `frame-ancestors`); com a casca é barrado e a página recarrega. O ajudante do bot (`helper.ts`) passa a tratar esse clique com `scrollIntoView` (decisão D2 do ledger).
- Página de pasta: hoje, no modo servidor, a página do app manda `base-uri 'none'` (`server/identity/http-guard.ts`), o `srcdoc` herda e o `<base href>` é ignorado: nem CSS, imagens e scripts da pasta carregam, e um link para outro HTML dá em quadro de erro. A casca não manda `base-uri`, então os arquivos da pasta voltam a carregar (visto). O link entre HTMLs continua sem abrir: agora é barrado por `frame-src`.
- `location.reload()` e `location.hash =` não são barrados (mesmo documento, nada sai).

## Riscos

- **Safari e Firefox:** não testados (não há na VM; o CI usa Chrome). O que se sabe: os dois implementam `frame-src`, a CSP 3 manda aplicá-la à navegação de quadro aninhado pela política do pai, e o `srcdoc` herda a política do pai. Não achei fonte que confirme a isenção de `about:srcdoc` nem o bloqueio de navegação iniciada pelo filho nesses dois. Se um deles barrar o `srcdoc`, a página fica em branco (falha fechada); se não barrar a navegação, o vazamento continua só nele. Pedir ao usuário o teste nos navegadores que usa.
- **Cache:** `no-cache`; o texto da casca muda com o servidor, e bundle e servidor saem juntos. Aba antiga segue com o quadro antigo, sem guarda, até recarregar.
- **Sem service worker** no produto.
- **Casca indisponível** (rede caiu): o quadro fica em branco; antes, o `srcdoc` já baixado aparecia sem rede.
- **file-size-ratchet:** `server/index.ts` intocado; `app-frame-host.ts` tem 296 linhas, sem teto; nenhum teto sobe.

## Verificação

Unitários (casca em jsdom; cabeçalhos; host; proxy), e2e do servidor (rota pública, cabeçalhos, no modo servidor) e prova no Chrome com o `serveStatic` real, o `app-frame-host.ts` empacotado e um sink HTTP. O caso "lacuna conhecida" de `app-frame-sealed-ui.e2e.test.ts` (passo 6.6 da 2026-12-14-26) é invertido no último commit.

Safari e Firefox entram na lista de provas da VM real, que são do usuário.

No charter de Interface e desktop, uma linha em "Contratos e relações"; na spec de chat apps (`docs/superpowers/specs/2026-10-14-chat-apps-design.md`, regra 5), o marcador "Navegador".
