# Mockups — spec 2026-12-12-07 (Identidade)

Mockups estáticos das telas-chave da [spec](../../2026-12-12-identidade.md) (Q37, Q43). São só para a aprovação da spec. A implementação usa os tokens, as classes e os componentes reais do app, e a galeria `identity-preview.html` substitui estes arquivos nos screenshots do PR.

Cada página aceita `?skin=midnight` (Marinho) ou `?skin=daylight` (Marfim). Entrar e Código aceitam também `&state=error`. As cores vêm dos tokens de `src/styles.css`, copiados em `mockup.css`. A assinatura vem de `src/assets/brand/`.

Capturas em [`capturas/`](capturas/). A largura larga tem 1280 px, e a estreita tem 390 px, montada por `frame.html`, porque o navegador headless não abre janelas mais estreitas que 500 px.

| Tela | Marinho, larga | Marinho, estreita | Marfim, larga | Marfim, estreita | Erro |
| --- | --- | --- | --- | --- | --- |
| [Entrar](entrar.html) | [png](capturas/entrar-marinho-larga.png) | [png](capturas/entrar-marinho-estreita.png) | [png](capturas/entrar-marfim-larga.png) | [png](capturas/entrar-marfim-estreita.png) | [Marinho, estreita](capturas/entrar-erro-marinho-estreita.png) |
| [Código de verificação](codigo.html) | [png](capturas/codigo-marinho-larga.png) | [png](capturas/codigo-marinho-estreita.png) | [png](capturas/codigo-marfim-larga.png) | [png](capturas/codigo-marfim-estreita.png) | [Marfim, estreita](capturas/codigo-erro-marfim-estreita.png) |
| [Minha conta](minha-conta.html) | [png](capturas/minha-conta-marinho-larga.png) | [png](capturas/minha-conta-marinho-estreita.png) | [png](capturas/minha-conta-marfim-larga.png) | [png](capturas/minha-conta-marfim-estreita.png) | — |
