# Grilling — Rebranding MegaDMZ (2026-12-10)

Pedido do usuário: “Preciso planejar o rebrainding nesse projeto para se basear nesse system design, se necessário vamos seguir um fluxo grilling”, com o manual `MegaDMZ-Manual-da-Marca` (Edição 1.0, novembro de 2026) e três imagens da marca, seguido de “nessa mudança durante as alterações já pode planejar remover menções a openmausbot e colocar o nosso nome oficial”.

Mudança: 2026-12-10-08. Relacionadas: 2026-12-10-04 (absorvida aqui), 2026-12-10-01 (descartada pelo usuário na mesma data), 2026-12-10-07 (antes desta), 2026-12-09-10 (em paralelo com o bloco A; antes do bloco B). O usuário aceitou todas as recomendações; a Q8 fica pendente até ele enviar o kit.

## Fatos levantados

- **Manual.** A MegaDMZ é a marca comercial da parceria entre Megatech e DMZ Soluções; assinatura “Do servidor ao monitoramento.” Paleta “Azul de origem”: marinho `#102533` (texto, fundos escuros, nome), azul `#008BD0` (curva do D, destaque), gelo `#C5E5F3` (painéis explicativos, apoio), marfim `#F8F8F3` (fundo de leitura, assinatura reversa). Tipografia Avenir Next (Regular, Demi Bold, Bold), com Arial quando ela não existe. Larguras mínimas: assinatura horizontal 132 px, símbolo 24 px. Área de proteção de 1X (largura da haste esquerda do M). Proibido deformar, inverter as cores, usar fundo de baixo contraste ou redigitar o nome. Mascote 3D “Elo”, com três gestos. O kit que acompanha o manual traz SVG e PNG da assinatura e do símbolo (principal, reversa, uma tinta), poses do Elo, GLB e modelos.
- **Contraste do manual.** Azul sobre marfim 3,52:1; azul sobre marinho 4,20:1; azul sobre gelo 2,83:1; marinho sobre marfim 14,77:1; marinho sobre gelo 11,90:1. Para botões, o manual pede fundo marinho e texto marfim.
- **App hoje.** `DESIGN.md` se chama “OpenMausBot design rules”; exige tokens de `src/styles.css`, 4,5:1 em `pnpm check:contrast` e conferência em Midnight e Daylight. `src/lib/skins.ts` tem 13 skins (Midnight, Atelier, Foundry, Lagoon, Graphite, Linen, Dusk, Daylight, Meadow “The MausBot look”, Pop, Halloween, Diwali, Aurora). Fonte Geist Variable (peso 415, `--tracking-ui` +0,012em) e Geist Mono.
- **Ícones hoje.** `build/icon.svg`, `icon-1024.png`, `icon.icns`, `icon.ico`, `icon.iconset/`, `background.png` (DMG); `public/app-icon.svg`, `app-icon-192.png`, `app-icon-512.png`, `apple-touch-icon.png`; `electron/resources/app-icon.png`.
- **Identidade.** `electron-builder.yml` tem `appId: com.dmzbot.app` e `productName: OpenMausBot`. `server/brand.ts` aplica um `brand.json` (nome, tagline, acento, logo, suporte, favicon).
- **Kit.** Não está no disco (procurado na Área de Trabalho, Downloads e Documentos). As três imagens enviadas cobrem o símbolo sobre marinho (1024 px), o símbolo transparente e a assinatura horizontal principal em JPG.

## Decisões

| Q | Decisão |
| --- | --- |
| Q1 | Feature, id 2026-12-10-08, registrada depois da entrega da 07. |
| Q2 | O produto se chama DmzBot, com a MegaDMZ como marca de quem faz (“DmzBot, da MegaDMZ”); o símbolo MD é o ícone. |
| Q3 | Entram cores e skins, fonte, ícones (app, favicon, PWA, bandeja, instalador, DMG) e logo em boas-vindas, Sobre e login. |
| Q4 | Os SVG oficiais do kit entram no repositório e os ícones são gerados deles; sem SVG, a tarefa trava e é reportada, sem redesenho. |
| Q5 | Midnight e Daylight são reafinadas com a paleta; saem as outras 11 skins. Skin salva que saiu cai na padrão. |
| Q6 | Fonte `"Avenir Next", Arial, sans-serif`, sem embutir fonte. |
| Q7 | Ordem: 07, depois a 08 em worktree própria em paralelo com a 10, com gates em horários separados. (Ajustada pela Q16.) |
| Q8 | **Pendente:** o usuário envia o kit depois. Ícones e logo são a última tarefa do bloco A e ficam bloqueados até lá. |
| Q9 | Tons derivados dos quatro oficiais, mesmo matiz e outra luminosidade, listados no `DESIGN.md` e conferidos por `pnpm check:contrast`; os quatro oficiais nos papéis do manual. |
| Q10 | Azul de fundo (`accent`) só sem texto pequeno: foco, seleção, indicador, switch e curva do D. Botão principal marinho e marfim. `accent-text` em dois tons de azul derivados com no mínimo 4,5:1. |
| Q11 | Ids `midnight` e `daylight` mantidos; nomes exibidos “Marinho” e “Marfim”, taglines novas no catálogo; o modo do sistema continua. |
| Q12 | Ícone do app, PWA e favicon: símbolo reverso sobre quadrado marinho. Bandeja: símbolo numa tinta. Boas-vindas, Sobre e login: assinatura horizontal, principal na clara e reversa na escura. Sem o endosso “Megatech + DMZ Soluções” no app. |
| Q13 | Exceção ao mínimo de 24 px só para favicon e bandeja (16 px), registrada no `DESIGN.md`. |
| Q14 | `brand.json` continua; o padrão embutido passa a ser o da MegaDMZ. |
| Q15 | Produto DmzBot; empresa MegaDMZ, com essa grafia (corrige “Mega Dmz” na documentação). O titular no `LICENSE` não muda. |
| Q16 | A 04 é absorvida pela 08 e fica `descartada` com a nota “absorvida pela 08”. Bloco A (visual) em paralelo com a 10; bloco B (nome, todo o escopo da 04) depois que a 10 entrar em `main`. Sem migração, pela decisão “Sem usuários em produção”. Os nomes mudam nos 19 catálogos. Valem as decisões Q11, Q12 e Q14 do grilling da 07 sobre a 04. |
| Q17 | Ficam com menção ao OpenMausBot: `third_party/openmausbot/LICENSE`, `NOTICE`, a linha do `LICENSE` raiz e os registros do processo (`docs/history/`, `docs/changes/`, `.superpowers/sdd/`). O que sobrar de `*.openmausbot.com` depois da 10 sai no bloco B. |
| Q18 | Sai a Geist (dependência, `@font-face`, peso 415 vira 400, `--tracking-ui` 0); fica a Geist Mono. |
| Q19 | O bloco B troca o nome também em `apps/docs/` e `companion/`, incluindo nomes de pacote. |
| Q20 | Registrar como `aberta`: Elo no app, voz da marca, visual do site de docs e visual do app do celular. |
| Q21 | Contexto principal Interface e desktop; spec e plano em `docs/contexts/interface-e-desktop/`; worktree `dev/2026-12-10-08-rebranding-megadmz` cortada de `main` após a entrega da 07. |

## Fora do escopo

- Mascote Elo, voz da marca, visual do site de docs e visual do app do celular (mudanças próprias, Q20).
- Titular e texto jurídico do `LICENSE`.
- Histórico do Git e o remote `upstream`.
- Embutir Avenir Next ou outra fonte.

## Confirmação

2026-12-10: “Sim, confirmo”.
