# Spec — Rebranding MegaDMZ

Mudança 2026-12-10-08 (feature). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-10-08-rebranding-megadmz/grilling.md). Decisões: [decisions.md](../../../changes/decisions.md), entradas “Rebranding MegaDMZ na mudança 08, com a 04 absorvida”, “Mudança 01 descartada” e “Sem usuários em produção e remoção total do OpenMausBot”. Fonte da marca: manual `MegaDMZ-Manual-da-Marca`, Edição 1.0, novembro de 2026 (fora do repositório).

## Objetivo e experiência

O DmzBot passa a ter a identidade da MegaDMZ e deixa de carregar o nome do projeto de origem.

Resultado observável:

- **Bloco A (visual).** O app abre em uma de duas skins: “Marinho” (escura, fundo `#102533`) ou “Marfim” (clara, fundo `#F8F8F3`), seguindo o sistema por padrão. O azul `#008BD0` aparece em foco, seleção, indicadores e switches; o botão principal é marinho com texto marfim (no escuro, o inverso). O texto usa Avenir Next onde ela existe e Arial nos demais sistemas. Ícone do app, favicon, PWA, bandeja, instalador e fundo do DMG mostram o símbolo MD; boas-vindas, Sobre e login mostram a assinatura horizontal.
- **Bloco B (nome).** Instalador, janela, Sobre, textos, pacotes, variáveis, diretório de dados, nomes de arquivo, documentação, `apps/docs/`, `companion/` e testes dizem DmzBot (produto) ou MegaDMZ (empresa). Uma busca por `OpenMausBot`, `MausBot`, `OMB`/`omb` e pelo criador só encontra as exceções listadas abaixo.

## Escopo

Incluído:

| Bloco | Área | O que muda |
| --- | --- | --- |
| A | Skins | `shared/app-settings-ids.ts` (`SKIN_IDS`) e `src/lib/skins.ts` ficam com `midnight` e `daylight`. Saem Atelier, Foundry, Lagoon, Graphite, Linen, Dusk, Meadow, Pop, Halloween, Diwali e Aurora: blocos de `src/styles.css`, `src/lib/aurora-field.ts`, `src/lib/festival-dress.ts`, os ramos de `electron/skin-overlay.cjs`, `src/components/SkinPicker.tsx` e as chaves de catálogo dessas skins, com seus testes. |
| A | Paleta | Tokens de Midnight e Daylight em `src/styles.css` refeitos a partir dos quatro tons oficiais e de tons derivados no mesmo matiz. Nomes exibidos “Marinho” e “Marfim” e taglines novas no catálogo. |
| A | Fonte | `--font-sans` vira `"Avenir Next", Arial, sans-serif`; sai `@fontsource-variable/geist` (dependência e `@font-face`); peso de texto 400; `--tracking-ui` 0. Fica `@fontsource-variable/geist-mono`. |
| A | Ícones e logo | `build/icon.svg`, `icon-1024.png`, `icon.icns`, `icon.ico`, `icon.iconset/`, `background.png` (e `@2x`); `public/app-icon.svg`, `app-icon-192.png`, `app-icon-512.png`, `apple-touch-icon.png`; `electron/resources/app-icon.png`; ícones de bandeja de `electron/system-tray.mjs` e `electron/lending-indicator.mjs`; logo em `AboutDialog`, boas-vindas (`src/components/onboarding/`) e login. Tudo gerado dos SVG oficiais do kit. |
| A | Regras | `DESIGN.md` seções 3 (cor), 4 (tipo) e 7 (ícones): paleta, tons derivados, papel do azul, fonte, pesos, exceção de 16 px para favicon e bandeja, uso do símbolo e da assinatura. |
| B | Nome visível | `productName` em `electron-builder.yml`, `DEFAULT_BRAND` em `server/brand.ts`, títulos de janela, Sobre, catálogos (19 idiomas), links de ajuda e suporte (`src/lib/app-links.ts`). |
| B | Identificadores | `OMB_*` → `DMZ_*` em servidor, desktop, deploy, CI e docs; chaves `omb-*` de `localStorage` → `dmz-*`; `~/.openmausbot` → `~/.dmzbot`; pacotes `@openmausbot/*` → `@dmzbot/*`; autor do `package.json`; `FUNDING.yml`; CODEOWNERS. |
| B | Arquivos | Arquivos e pastas cujo nome cita o upstream (62 hoje, fora das exceções) renomeados com `git mv`. |
| B | Texto | Documentação (`docs/` fora de `history/` e `changes/`, charters, guias, `README.md`, `CONTRIBUTING.md`, título do `DESIGN.md`), `apps/docs/`, `companion/`, comentários e nomes de pessoas em testes (viram nomes neutros), instruções de relatório que citam o criador ou o repositório de origem (ficam só com o detalhe do erro), restos de `*.openmausbot.com` que a 10 não retirar. “Mega Dmz” vira “MegaDMZ”. |

Excluído (grilling, “Fora do escopo”, e Q17): `third_party/openmausbot/LICENSE`, `third_party/openmausbot/NOTICE`, a linha do `LICENSE` raiz que aponta para eles, o titular do `LICENSE`, os registros do processo (`docs/history/`, `docs/changes/`, `.superpowers/sdd/`), o histórico do Git e o remote `upstream`; mascote Elo, voz da marca, visual de `apps/docs/` e de `companion/` (2026-12-10-09 a 12); embutir Avenir Next ou outra fonte.

Restrições: sem migração (decisão “Sem usuários em produção”); nenhuma dependência nova (sai uma, a Geist). O bloco B começa depois que a 2026-12-09-10 entrar em `main`.

## Design

- **Paleta.** Marinho é fundo da skin escura e tinta da clara; marfim é fundo da clara e tinta da escura; gelo é apoio (cards informativos, campos); azul é destaque. Superfícies, linhas, hover e as três tintas usam tons derivados (mesmo matiz, outra luminosidade), listados no `DESIGN.md`. Os tokens existentes não mudam de nome nem de papel; nenhum token novo.
- **Azul.** `accent` (fundo) só sem texto pequeno em cima. `accent-ink` (texto sobre o azul) só para texto grande ou ícone. `accent-text` usa um azul derivado mais escuro na Marfim e mais claro na Marinho, com no mínimo 4,5:1 sobre todas as superfícies onde aparece. `focus` é o azul oficial.
- **Botão principal.** Continua a pílula neutra do `DESIGN.md`: fundo `ink` (marinho na Marfim, marfim na Marinho) e texto do fundo do app.
- **Fonte.** Sem arquivo de fonte: o sistema resolve Avenir Next (macOS, iOS) ou Arial. Pesos 400, 500 e 600; em Arial, 500 renderiza como 400 e 600 como 700 sintetizado. Geist Mono segue em código, teclas e caminhos.
- **Skin salva que saiu.** `localStorage` e `app_settings` com id removido não passam na validação e caem no padrão (`system`, ou Marinho para instalação anterior), sem erro.
- **Ícones.** Ícone do app e favicon: símbolo reverso sobre quadrado marinho. Bandeja: símbolo numa tinta (template preto no macOS; branco ou marinho no Windows conforme o tema). Logo nas telas: assinatura horizontal principal na Marfim e reversa na Marinho, com área de proteção de 1X e largura mínima de 132 px.
- **`brand.json`.** Continua sobrepondo nome, tagline, acento, logo, favicon e suporte. Sem arquivo, vale o padrão acima.
- **Nome.** Produto “DmzBot”; empresa “MegaDMZ”. Diretório de dados, variáveis e chaves trocam sem leitura do nome antigo.
- Não há contrato HTTP, tabela, evento ou fronteira novos; muda só o nome de variáveis, pacotes e chaves de armazenamento.

## Interfaces e UX

- Configurações → Aparência mostra Sistema, Marinho e Marfim.
- Variáveis de ambiente públicas passam a ser `DMZ_*` (deploy, `compose.yaml`, `install.sh`, docs). `OMB_*` deixa de ser lida.
- Pacotes do workspace: `@dmzbot/docs`, `@dmzbot/phone-protocol` e os que ainda existirem depois da 10.
- Conferir Marinho e Marfim em tela larga e estreita, com dados de teste: chat, sidebar, bot panel, Configurações, Sobre, boas-vindas, login, menus e diálogos.

## Segurança e operação

- Segredos continuam como entradas de escrita no mecanismo existente; só muda o prefixo das variáveis. Quem implanta troca `OMB_` por `DMZ_` no ambiente (sem usuários em produção).
- O diretório de dados novo começa vazio numa instalação que tinha `~/.openmausbot`; o antigo fica intacto e não é apagado.
- O lease de diretório de dados (`electron/data-dir-lease.mjs`) passa a proteger `~/.dmzbot`.

## Verificação e mudança

- TDD onde o comportamento muda: `SKIN_IDS` e `SKINS` só com as duas skins; escolha salva de skin removida cai no padrão (`localStorage` e `app_settings`); `--font-sans` sem Geist (`src/lib/fonts.test.ts`); `DEFAULT_BRAND.name` “DmzBot”; diretório de dados `~/.dmzbot`; leitura de `DMZ_*` no lugar de `OMB_*` nos pontos de configuração do servidor. Retiradas e renomeações puras não ganham teste de ausência (mesma regra das 07 e 10); testes existentes são atualizados.
- `pnpm check:contrast` passa nas duas skins; `src/lib/skins.test.ts` exige cada token nas duas.
- `scripts/testing/upstream-ref-ratchet.test.ts` e catracas afins têm os números baixados.
- Busca final com `git grep -inE "openmausbot|mausbot|\bomb\b|omb[-_.]|milind|omkar"` fora das exceções: vazia (conferência manual, sem teste novo).
- Gate inteiro na cópia Linux do WSL ao fim, sem rodar junto com o gate de outra mudança. Fixture isolada: o servidor sobe com `DMZ_*` e grava em `~/.dmzbot`.
- Riscos: conflito com a 10 (mitigado pelo bloco B depois dela); hierarquia de pesos diferente em Arial; ícones bloqueados até o kit chegar (Q8).
