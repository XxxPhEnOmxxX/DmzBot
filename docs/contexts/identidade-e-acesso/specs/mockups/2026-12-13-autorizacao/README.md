# Mockups — spec 2026-12-12-08 (Autorização)

Mockups estáticos de Pessoas e do editor de Perfil da [spec](../../2026-12-13-autorizacao.md) (Q37). São só para a aprovação da spec. A implementação usa os tokens, as classes e os componentes reais do app, e a galeria `identity-preview.html` substitui estes arquivos nos screenshots do PR.

Usam o kit da [spec da 07](../2026-12-12-identidade/README.md) (`mockup.css` e `skin.js`), com o que falta em `autorizacao.css` e `nav.js`. Cada página aceita `?skin=midnight` (Marinho) ou `?skin=daylight` (Marfim). Pessoas aceita também `&state=pessoa`, que abre o painel de uma pessoa.

A largura larga tem 1280 px. A estreita tem 390 px, montada por `moldura.html`. As capturas são altas para mostrar a página inteira: no app, a página rola e o rodapé do editor fica fixo.

| Tela | Marinho, larga | Marinho, estreita | Marfim, larga | Marfim, estreita |
| --- | --- | --- | --- | --- |
| [Pessoas](pessoas.html) | [png](capturas/pessoas-marinho-larga.png) | [png](capturas/pessoas-marinho-estreita.png) | [png](capturas/pessoas-marfim-larga.png) | [png](capturas/pessoas-marfim-estreita.png) |
| Pessoas, com o painel aberto | — | [png](capturas/pessoa-marinho-estreita.png) | [png](capturas/pessoa-marfim-larga.png) | — |
| [Editor de perfil](perfil.html) | [png](capturas/perfil-marinho-larga.png) | [png](capturas/perfil-marinho-estreita.png) | [png](capturas/perfil-marfim-larga.png) | [png](capturas/perfil-marfim-estreita.png) |

As capturas mostram a instalação vista por uma pessoa que não tem todas as permissões: por isso duas linhas do editor aparecem bloqueadas, com o motivo.
