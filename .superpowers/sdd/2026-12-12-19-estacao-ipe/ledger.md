# Execução da Estação Ipê · 2026-12-12-19

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-12-estacao-ipe.md) · [Plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-12-estacao-ipe.md) · [Grilling](grilling.md) · [ADR 0007](../../../docs/architecture/decisions/0007-ipe-motion.md)

Branch: `dev/2026-12-12-19-estacao-ipe` · PR: [#20](https://github.com/XxxPhEnOmxxX/DmzBot/pull/20) · CI: [execução 49045671821](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49045671821) em `8b04f212f1` com preflight verde, CI bloqueado por design no rascunho

## Etapas

| Tarefa | Commit | Primeiro teste vermelho | Verificação |
| --- | --- | --- | --- |
| 1. Identidade | `7945ba7032` | 4 falhas por ausência do catálogo e da tabela em `shared/ipe-avatar.test.ts`, 6 testes anteriores verdes | `pnpm exec vitest run shared/ipe-avatar.test.ts shared/bot-body.test.ts` passou nos 10 testes. Oxlint dos três arquivos TS e `pnpm exec tsc -p packages/phone-protocol/tsconfig.json` passaram. |
| 2. Catálogo | `4c51f0ed7c` | 16 falhas sem leitor de manifestos | `pnpm exec vitest run scripts/ipe-catalog.test.ts shared/ipe-avatar.test.ts src/locales/vocabulary.test.ts scripts/testing/file-size-ratchet.test.ts` passou em 28 testes, incluindo o teste adicional de link de diretório. TypeScript dos scripts passou. |
| 3. Composição | `55f704be4c` | Falharam 8 testes do motor e 3 da montagem no DOM | `pnpm exec vitest run src/lib/ipe-motion src/components/mascot-clock.test.ts src/components/IpeAvatar.dom.test.ts` passou nos 23 testes. Oxlint focado e `pnpm exec tsc -b` passaram. |
| 4. Inspeção | `855d8eee16` | 2 testes falharam sem seleção e camadas | `pnpm exec vitest run src/mascot-preview.dom.test.ts src/components/IpeAvatar.dom.test.ts` passou em 6 testes. TypeScript e Oxlint focado passaram. |
| 5. Luma Original | `b089de115b` | `composition.test.ts` falhou por ausência da coleção real | 62 testes em 13 arquivos, lint, typecheck, i18n, índice, build do Vite e build do servidor passaram. As 13 imagens WebP decodificaram. |
| 6. Avaliação da Luma | `5a686bb720` | Verificação visual da etapa 5 | “Aprovo” em 12/12/2026. O teste adicional `pnpm test:packaged-server` passou no Windows em `b089de115b`. |
| 7. Joca e Lupi | `f274427c36` | 4 falhas em `composition.test.ts` e `pose.test.ts` e uma de visibilidade no DOM | 67 testes aprovados. “Aprovo” em 12/12/2026. |
| 8. Luma | `fd9db2d334` | Seis falhas de composição, uma de opacidade e uma de salto com toque | 75 testes em 13 arquivos, índice, lint, typecheck e i18n nos dois idiomas aprovados. |
| 8. Joca | `5192668504` | Sete falhas de composição pela ausência das variantes | 82 testes em 13 arquivos, índice, lint, typecheck e i18n passaram. |
| 8. Lupi | `f63382ff3d` | Sete falhas de composição e uma no DOM com o catálogo incompleto | 90 testes em 13 arquivos, índice, lint, typecheck e i18n passaram. |

Em 12/12/2026 a main remota estava em `bd5d2aeab7`. Os IDs 19 e 20 e o número 0006 estavam livres na primeira publicação. A 0005 está na branch da mudança 07. Node 24.19.0 e pnpm 10.33.0. O comando `pnpm install --frozen-lockfile` reutilizou os pacotes locais e manteve o lockfile.

A tabela em `packages/phone-protocol/src/ipe-avatar.ts` cobre 51 IDs e o alias `classic` das fixtures. A leitura e a validação são reexportadas por `shared/ipe-avatar.ts`. Os três IDs originais exercitam o contrato em isolamento até a geração do índice. A galeria em produção permanece intacta. Próxima tarefa após publicar o rascunho e conferir o CI é a 2, validação dos manifestos.

Após integrar a main e manter as entradas de ambos os registros, os 10 testes passaram novamente. O hook local indicou ENOENT no lint e na guarda de fonte. Em `2ce0bb5f94`, `pnpm exec vitest run scripts/testing/file-size-ratchet.test.ts` passou em 1 teste, `pnpm lint` e `pnpm typecheck` saíram com código zero. Sem ferramenta Auto-fix nesta sessão, vale o acompanhamento direto de CI, conflitos e revisões do guia.

A etapa 2 usa `src/lib/ipe-motion/catalog.ts` e `scripts/ipe-catalog.ts`. A fixture de WebP sem perda tem 512 px e o índice registra o SHA-256 do conteúdo por coleção. A estrutura do arquivo é validada no gerador. A decodificação completa será testada com os arquivos reais. O Docker copia os diretórios necessários. A ativação no build e o carregamento das artes pelo Vite entram com a primeira coleção real na etapa 5. Próximo passo é a composição da etapa 3.

A etapa 3 integra `src/components/IpeAvatar.tsx` ao relógio existente. As matrizes de `src/lib/ipe-motion/` herdam a transformação do pai e o cache compartilha a decodificação até a última liberação. Os testes de ângulo e de descarte passaram a medir a rotação independentemente da escala e a usar uma imagem simulada liberável. Próxima etapa é adaptar a página de inspeção.

O componente de inspeção em `src/mascot-preview.tsx` recebe artes injetadas. A página existente continua acessível até a montagem com a Luma real na etapa 5. O primeiro `pnpm exec vite build` atingiu o limite padrão do Node (saída 134). Com `NODE_OPTIONS=--max-old-space-size=4096` conforme `docs/ci.md`, passou em 1 min 17 s. Nenhum caminho de inspeção ou de matrizes em `dist`. Avisos preexistentes de CSS, anotações, importação circular e tamanho de chunks. Próxima etapa é a Luma original.

## Luma Original · Marco visual das etapas 5 e 6

A prancha e a arte aprovada estão em [artwork](../../../artwork/avatars/estacao-ipe/). Os recortes preservam os traços da arte colorida, com preenchimento por ImageGen do rosto e do tronco atrás das articulações. A inspeção inicial mostrou recortes no peito e contornos duplicados sob as asas. Foram corrigidas as máscaras e a junção com a cabeça. As 12 matrizes transparentes medem 1024 px. O conjunto em [src/assets](../../../src/assets/bot-avatars/estacao-ipe/) tem 348.683 bytes com as camadas, a prévia independente em WebP sem perda de 512 px e os manifestos. Matrizes e referências de produção somam 5.095.778 bytes antes das evidências. A pasta de arte é excluída do contexto do Docker.

O gerador foi executado com `node --experimental-strip-types scripts/ipe-catalog.ts --write` e `--check`. A conferência está ligada nos dois builds. `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` (19 idiomas), `pnpm exec vite build` e `pnpm build:server` passaram, com o limite de 4096 MiB nos builds. A distribuição web não contém a página de inspeção nem as matrizes. Comando dos 62 testes aprovados em 13 arquivos:

```powershell
pnpm exec vitest run shared/ipe-avatar.test.ts shared/bot-body.test.ts scripts/ipe-catalog.test.ts src/lib/ipe-motion src/components/mascot-clock.test.ts src/components/IpeAvatar.dom.test.ts src/mascot-preview.dom.test.ts scripts/testing/file-size-ratchet.test.ts src/locales/vocabulary.test.ts src/components/Select.guard.test.ts
```

### Evidência visual

- Abrir `/mascot-preview.html` no Vite local. A página não altera bots. `?legacy` mantém a comparação com a página anterior durante a transição.
- [Vídeo das dez expressões e interações](../../../artwork/avatars/estacao-ipe/review/Luma.mp4) renderizado pelo motor com tempo controlado, 648 quadros a 30 FPS, 21,6 s. Os estados são simulados. [Repouso](../../../artwork/avatars/estacao-ipe/review/rest.png), [asas](../../../artwork/avatars/estacao-ipe/review/wings.png) e [32 px](../../../artwork/avatars/estacao-ipe/review/small.png).
- Chrome 158.0.8127.109 em Windows, perfil isolado, modo headless sem aceleração de GPU. Sem rolagem horizontal em Marinho e Marfim, 1440 × 900 e 390 × 844. As capturas na [pasta de revisão](../../../artwork/avatars/estacao-ipe/review/) usam a pose fixa. O detector do Impeccable indicou a fonte Inter e a grade do CSS herdado.
- Em 512 × 512, comparei o canvas com o PNG aprovado. Erro absoluto médio de alfa 0,362 em toda a tela. Diferença absoluta média RGB 2,377 por canal em 120.578 pixels com alfa de referência acima de 128. Destes, 1.694 têm diferença média superior a 30. Escala de 0 a 255. A composição preserva a referência com pequenas diferenças de recorte e sombra.

### Medição inicial

Uma instância de 320 px, cinco amostras por cenário no Chrome, com média do intervalo indicada pela página. Repouso de 14,9 a 15,2 FPS, atividade de 29,9 a 30,2 FPS e ponteiro de 56,1 a 60 FPS. O p95 observado de cálculo e emissão dos comandos de desenho foi de até 0,30 ms. Após a reação reduzida e com movimento desligado foram medidos zero quadros contínuos. Clique e toque foram simulados no Chrome.

O heap JavaScript após coleta foi de 6.089.028 bytes antes da montagem, 6.183.356 após montar e 6.525.308 ao fim da sequência de interações. O cache voltou a zero entradas. A memória estimada das 12 texturas RGBA é 12 MiB, separada do heap. Essa amostra não mede memória de GPU nem substitui o ensaio com múltiplas instâncias da etapa 11.

Em 12/12/2026, à pergunta “Você aprova a Luma animada para prosseguirmos com o Joca e o Lupi?”, o usuário respondeu “Aprovo”. O aceite libera a etapa 7. As 15 variações aguardam o aceite das duas novas bases.

## Etapa 7 · Joca e Lupi originais

O [vídeo das duas bases](../../../artwork/avatars/estacao-ipe/review/Joca-Lupi.mp4) mostra as dez expressões, reação ao ponteiro e ao toque simulado, redução de movimento e comemoração. Em 756 quadros de 1280 × 720 a 30 FPS, o alfa máximo da borda de cada tela de desenho foi zero. A página local de inspeção mostra a referência de cada personagem ao lado das camadas.

- O [Joca](../../../artwork/avatars/estacao-ipe/review/Jocarest.png) usa 13 camadas e dois saltos em 1,8 s. O primeiro é mais alto. As asas acompanham os saltos e o topete e o lenço têm movimentos próprios. O conjunto de execução soma 310.930 bytes.
- O [Lupi](../../../artwork/avatars/estacao-ipe/review/Lupirest.png) usa 12 camadas. A cauda não aparece na prancha e fica recolhida no repouso. Criei uma cauda alaranjada com ponta creme que aparece na [comemoração](../../../artwork/avatars/estacao-ipe/review/Lupiwings.png). A inclinação das orelhas acompanha a cabeça. O conjunto de execução soma 318.845 bytes.
- A primeira montagem mostrou lacunas nas asas e perda de reflexos brancos nos olhos. Ajustei máscaras, pivôs e áreas ocultas com base na prancha e nas referências restauradas. A inspeção sobrescrevia a visibilidade da cauda. O teste em `IpeAvatar.dom.test.ts` registrou duas pinturas em vez de uma antes da correção.
- Comparei a pose de repouso em 512 px com cada referência restaurada e redimensionada no Chrome. A diferença média absoluta de alfa foi 1,43 no Joca e 1,27 no Lupi. A diferença média absoluta por canal RGB nos pixels com alfa de referência acima de 128 foi 6,10 e 3,83, respectivamente, na escala de 0 a 255. Inspecionei também 32 px, extremos das poses, Marinho e Marfim a 390 e 1440 px. As bases são reconstruções da prancha, com pequenas diferenças de contorno e sombreamento.
- As 25 matrizes novas são PNG RGBA de 1024 px. Os 40 WebP das três famílias foram decodificados sem erro. O índice gerado está atualizado. `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e os mesmos 13 arquivos de testes da etapa 5 passaram, agora com 67 testes.

Em 12/12/2026, à pergunta “Você aprova o Joca e o Lupi animados para eu iniciar as 15 variações?”, o usuário respondeu “Aprovo”, depois de receber o vídeo, as imagens de repouso e comemoração e a prévia local. O aceite libera a etapa 8.

## Passagem da etapa 8

A sessão do Claude Code que integrou a main não tem geração de imagem. Na prancha, cada variação mede cerca de 130 px, e só o recorte não reconstrói as partes ocultas dos acessórios em 1024 px. Por decisão do usuário (“Siga a recomendação, devolva a etapa 8 ao Codex”), a etapa 8 volta ao Codex, com o mesmo processo das bases. Próximo passo: os testes da etapa 8 para a lista oficial e os acessórios da Q18, seguidos das camadas da Luma, com aceite por família.

### Integração da main em 12/12/2026

O PR #21 ocupou o número 0006 na main `03f605e41a`. Com [autorização do usuário](../../../docs/changes/decisions.md), o Ipê Motion passou a usar 0007. Somente o número no título mudou no texto da ADR. O plano segue o fluxo de merge pelo agente e mantém o aceite visual final antes de marcar o PR #20 pronto.

Os dois conflitos foram resolvidos preservando o conteúdo da main. Sem conflitos pendentes, `git diff --cached --check origin/main` saiu limpo e a renomeação da ADR ficou com 99% de similaridade. Sobre o índice do merge, o catálogo (`--check`), `pnpm lint`, `pnpm typecheck` e `pnpm i18n:check` (19 idiomas) passaram. Os 13 arquivos de testes da etapa 7, mais `scripts/clean-branches.test.ts` e `scripts/ci-workflow.test.ts` vindos da main, totalizaram 166 testes aprovados em 15 arquivos.

Depois do push de `16c63b05ba`, o PR #9 da 07 entrou na main `2e8452be99` e ocupou os IDs 20 (CSP completa) e 21 (`deploy/e2e`). O único conflito, no registro de mudanças, foi resolvido mantendo as linhas da main. Com [autorização do usuário](../../../docs/changes/decisions.md#estacao-ipe-22), a identidade institucional da Estação Ipê passou de 20 para 22 no registro, nas decisões, na ADR 0007, na spec, no plano e no grilling. Sobre esse índice, as mesmas checagens passaram: catálogo, lint, typecheck, i18n em 19 idiomas e 166 testes em 15 arquivos.

No rascunho em `8b04f212f1`, a [execução 49045671821](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49045671821) aprovou o `static`. O agregado CI falhou por design, com “Only the static checks ran”. O preflight pediu `verify Windows locally (scripts/bundle-server.mjs)`, arquivo vindo da main. No Windows, `pnpm test:packaged-server` saiu com código 0 em `8b04f212f1`. O servidor empacotado iniciou sem `node_modules`, resolveu os 13 proxies, serviu os 4 apps iniciais e exportou o backup cifrado. O Auto-fix está ligado nesta sessão.

### Retomada em 13/12/2026

A main `37b7575cd2` incorporou a redução dos idiomas para inglês e português do Brasil. Preservei as decisões de idiomas e as ADRs 0007 e 0008. Com [autorização do usuário](../../../docs/changes/decisions.md#estacao-ipe-23), a identidade institucional passa a 2026-12-12-23. A mudança dos bots mantém o ID 19 e o aceite das três bases.

## Etapa 8 · Família Luma em 13/12/2026

A [prancha de revisão](../../../artwork/avatars/estacao-ipe/review/Luma-variantes.png) e o [vídeo de 18 s](../../../artwork/avatars/estacao-ipe/review/Luma-variantes.mp4) mostram a Original e as cinco variações no motor do projeto. O seletor da página de desenvolvimento `/mascot-preview.html` oferece as seis opções. A galeria do produto aguarda a etapa 9.

- Usei a prancha enviada e a Luma aprovada para reconstruir os acessórios com ImageGen, separar as peças e ajustar recortes, tamanhos e pivôs. A base permanece compartilhada. A posição dos enfeites e o acabamento variam um pouco em relação à prancha. Os 14 acessórios e as cinco prévias têm matrizes PNG RGBA de 1024 px e WebP sem perdas de 512 px. Os 19 WebP somam 979.244 bytes.
- O microfone de Escuta acompanha o headset e as flores de Flor acompanham a cabeça. O pingente de Mestra gira no ponto de fixação. Lua tem brilhos sobre as estrelas e Lente tem reflexos nos óculos. Os efeitos param em movimento reduzido.
- Seis testes falharam pela ausência das variações. A opacidade de uma camada precisou de um teste adicional em `renderer.test.ts`. A soma do toque e do salto cortava os adereços no alto da imagem. Reproduzi o excesso de 0,024 da altura em `pose.test.ts` e passei a usar o maior dos dois deslocamentos.
- Conferi [32 px](../../../artwork/avatars/estacao-ipe/review/Luma-32.png), [Marinho](../../../artwork/avatars/estacao-ipe/review/reviewEscuta.png) e [Marfim](../../../artwork/avatars/estacao-ipe/review/reviewLua.png). As 20 combinações das cinco variantes, dois temas e larguras de 390 e 1440 px abriram no Chrome sem rolagem horizontal. Em 540 quadros a 30 FPS e no ensaio separado de 240 poses extremas com e sem toque, o alfa máximo da borda foi 1 de 255.
- Comparei o repouso com a prévia de cada variação em 512 px. Descartei uma primeira medição com desenhos simultâneos no mesmo canvas. Com as imagens carregadas antes de desenhar, a diferença média absoluta de alfa ficou abaixo de 0,03 e a de RGB por canal abaixo de 0,80 na escala de 0 a 255, considerando para cor os pixels com alfa acima de 128. A fidelidade à prancha original é avaliada visualmente.

Em 13/12/2026, à pergunta “Você aprova as cinco variações da Luma para eu prosseguir com as variações do Joca?”, o usuário respondeu “Aprovo”. O lote da Luma foi publicado em `fd9db2d334`. O [preflight](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49065896503) passou, o CI completo aguarda o PR pronto e `pnpm test:packaged-server` passou no Windows.

## Etapa 8 · Família Joca em 13/12/2026

A [prancha de revisão](../../../artwork/avatars/estacao-ipe/review/Joca-variantes.png) e o [vídeo de 18 segundos](../../../artwork/avatars/estacao-ipe/review/Joca-variantes.mp4) apresentam a base aprovada e as cinco variantes na ordem da Q54. Para interagir, abrir `/mascot-preview.html` no Vite. O produto ainda usa a galeria anterior.

- A prancha do usuário e o Joca aprovado serviram de referência para o ImageGen. Separei as peças e ajustei máscaras, proporções e pivôs. O acabamento dos acessórios e a altura dos chapéus diferem um pouco da prancha. Os chapéus substituem o topete na composição. As demais peças da base são compartilhadas. As 13 camadas e cinco prévias novas têm matrizes PNG RGBA de 1024 px e WebP sem perdas de 512 px. Os 18 WebP somam 830.462 bytes.
- O capacete de Obra acompanha a cabeça nos dois saltos. A alça de Correio sai do nó do lenço e a bolsa balança sobre o corpo. A touca de Chef reage à inclinação e aos saltos. As folhas de Broto oscilam sobre o chapéu. Os dois grupos de confetes de Festa aparecem apenas durante a comemoração com movimento completo.
- Os sete testes novos de composição falharam antes da inclusão das variantes. Conferi a ordem, os vínculos das peças, o olhar, o trabalho, os dois saltos, a redução de movimento e a duração dos confetes. O primeiro ensaio de extremos encontrou a ponta das folhas de Broto cortada no topo, com alfa 180 de 255. Ajustei a posição e limitei a oscilação a 7 graus. Repeti 720 poses das seis artes nos dois picos de salto e entre eles, nos quatro cantos do olhar, com cinco sementes e com e sem toque. O alfa máximo na borda foi zero nas 720 poses e nos 540 quadros do vídeo de 1440 × 960 a 30 FPS.
- Verifiquei [32 px](../../../artwork/avatars/estacao-ipe/review/Joca-32.png), [Marinho](../../../artwork/avatars/estacao-ipe/review/reviewObra.png) e [Marfim](../../../artwork/avatars/estacao-ipe/review/reviewBroto.png) no Chrome. Nenhuma das 20 combinações de tema, largura de 390 ou 1440 px e variante nova teve rolagem horizontal. Na comparação de cada composição em repouso com sua prévia de 512 px, a diferença média absoluta ficou abaixo de 0,011 de alfa e 0,72 por canal RGB na escala de 0 a 255. O cálculo de cor considera os pixels com alfa da prévia acima de 128.

Em 13/12/2026, à pergunta “Você aprova as cinco variações do Joca para eu prosseguir com a família Lupi?”, o usuário respondeu “aprovo”. O lote do Joca saiu em `5192668504` com 13 IDs únicos. O [preflight](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49067397627) e `pnpm test:packaged-server` no Windows passaram. O CI completo aguarda o PR pronto.

## Etapa 8 · Família Lupi em 13/12/2026

A [prancha de revisão](../../../artwork/avatars/estacao-ipe/review/Lupi-variantes.png) e o [vídeo de 18 segundos](../../../artwork/avatars/estacao-ipe/review/Lupi-variantes.mp4) apresentam a base aprovada e as cinco variantes. Na prévia local `/mascot-preview.html`, usar o seletor e o botão `Celebrate` para observar o movimento das orelhas, da cauda e dos acessórios.

- A partir da prancha e do Lupi aprovado, reconstruí os acessórios com ImageGen e separei as camadas. Os materiais, os tamanhos e as posições dos adereços têm pequenas diferenças em relação à prancha. Ajustei o halo da lanterna e a sobreposição do cachecol para cobrir uma fresta no nó durante o movimento. As 14 camadas e cinco prévias novas têm matrizes PNG RGBA de 1024 px e WebP sem perdas de 512 px. Os 19 WebP somam 970.022 bytes.
- Em Farol, a lanterna acende com o trabalho, o toque e a comemoração. O chapéu de Trilha acompanha a cabeça, os óculos de Piloto refletem a luz e o quepe de Maré oscila. Em Neve, o pompom e a ponta do cachecol têm pivôs próprios. O modo reduzido mantém os detalhes estáticos. O arquivo e o ID de Maré usam `mare`.
- Sete testes de composição e um de DOM falharam antes de incluir as cinco variações. O catálogo tem 18 IDs e 18 prévias com hashes diferentes. No teste do componente, uma textura falha por vez e o componente libera todas as referências. No Chrome isolado, substituí a resposta de uma camada de cada avatar por bytes inválidos. Nos 18 casos o navegador exibiu a prévia correta de 512 px. Ao retirar a falha e reativar o movimento, a composição voltou.
- Conferi [32 px](../../../artwork/avatars/estacao-ipe/review/Lupi-32.png), [Marinho](../../../artwork/avatars/estacao-ipe/review/reviewFarol.png) e [Marfim](../../../artwork/avatars/estacao-ipe/review/reviewMare.png) no Chrome. As cinco variantes abriram a 390 e 1440 px nos dois temas sem rolagem horizontal. Em repouso, a diferença média absoluta entre a composição de cada variante e sua prévia foi inferior a 0,022 de alfa e 0,75 por canal RGB na escala de 0 a 255, considerando para cor os pixels com alfa de referência acima de 128.
- Nas 1.680 poses das seis artes com sete instantes da comemoração, cinco sementes, quatro cantos do olhar e toque ligado ou desligado, o alfa máximo na borda foi zero. Os 540 quadros do vídeo de 1440 × 960 a 30 FPS também tiveram alfa zero na borda.
- O conjunto das três famílias soma 3.747.720 bytes em 96 WebP. Em 13/12/2026, à pergunta “Você aprova as cinco variações do Lupi para avançarmos à integração no DmzBot?”, o usuário respondeu “Aprovo”. A integração com as telas dos bots é a etapa 9 e a galeria do produto ainda é a anterior.

A integração da main `a307cedab1` preservou o descarte da 2026-12-12-10 e as decisões da Estação Ipê em `docs/changes/decisions.md`. Somente a documentação mudou em relação ao lote do Lupi.

## Etapa 9 · Dados, cópias e atividade em 13/12/2026

A sessão do Codex parou por limite de uso com as partes 9.1 a 9.3 escritas e sem commit. Com a resposta “Sim, pode assumir” do usuário, o Claude Code retomou no mesmo worktree, revisou o diff contra a spec e a ADR 0007 e publicou o lote.

- O servidor escolhe e grava `avatarId` na criação, no lote e na edição, valida antes de aplicar campos e guarda `lastImageCrop` ao trocar foto por mascote. Os padrões ficam em `newBotDefaultAvatarId` na raiz da configuração. Backup, manifesto, pacote, compartilhamento e bots vinculados transportam o ID.
- A sessão do Codex registrou a sequência N → N-1 → N com o leitor anterior em cópia isolada. Perfil, manifesto e pacote abriram na versão anterior, e o avatar, o GIF, o recorte, o zoom e o foco voltaram iguais depois de uma edição alheia. Não repeti esse ensaio.
- O terminal público leva `completionSucceeded` só quando o servidor comprova o sucesso do turno vigente. O cliente comemora uma vez, por 1,8 s.
- A revisão achou dois defeitos, reproduzidos antes da correção em `ipe-activity.test.ts`. Uma conversa interrompida escondia o trabalho de outra conversa do mesmo bot, e uma parada recusada pelo servidor deixava o avatar como interrompido. A Q35 não posiciona a interrupção. Ela fica abaixo de espera e acima da comemoração.
- `pnpm lint`, `pnpm typecheck` e `pnpm i18n:check` passaram. Os 28 arquivos focados somaram 949 testes aprovados e 3 pulados antes das correções, e os arquivos afetados passaram depois delas. Dois casos de `server/data-format.test.ts` excederam o tempo com a máquina carregada. O arquivo isolado passou com 17 testes na branch e na main.
- `shared/app-frame/app-host.html` foi regenerado porque o protocolo mudou.

## Etapa 9.4 · Galeria e superfícies em 13/12/2026

Os três editores usam `IpeGallery`. Famílias em abas só mudam a prévia, e a escolha da variante grava `avatarId` e o recorte de mascote no mesmo pedido. Todo avatar de bot passa pelo Ipê Motion. Os usos institucionais continuam com o mascote anterior até a mudança 23.

- A revisão achou um defeito na criação: um PATCH com foto e `avatarId` juntos perdia a foto. O teste em `server/routes/bot-patch.test.ts` falhou antes da correção. Um recorte explícito agora prevalece.
- Ruling: cor do corpo personalizada, cor do rosto, acabamento, expressão e “dar este corpo aos outros bots” saíram dos editores, porque a spec só prevê família, variante e cor. Se estiver errado, os controles voltam com novo desenho para a coleção.
- Ruling: trocar a cor de um bot com foto mantém a foto. Antes o editor voltava ao mascote. Se estiver errado, é uma linha em `AvatarEditorCard.tsx`.
- Ruling: cada um dos 18 bots prontos usa uma variação própria, gravada na criação, para a galeria mostrar o bot que será criado. Se estiver errado, basta retirar `avatarId` de `src/lib/ready-bots.ts`.
- Ruling: em um bot novo, “Automático” deixa a escolha com o servidor. Nos padrões, voltar a Automático grava `null`, porque a ausência do campo preserva o valor anterior.
- Ruling: avatares abaixo de 56 px usam o ritmo de lista quando a tela não define a superfície. Cabeçalho, presença e chamada usam o ritmo completo. Histórico e modelos ficam estáticos.
- Na instância isolada conferi Marinho e Marfim no painel a 390 px, o painel em Marinho a 1440 px e o editor avançado em Marfim a 1440 px. Também conferi fixados, mapa da equipe, conversa com o motor falso, galeria de modelos e criação do Inbox com Joca Correio. Não houve rolagem horizontal a 390 px nem corte nos fixados. O cartão de boas-vindas do DmzBot tem teste de dados, sem conferência visual.
- `pnpm typecheck`, `pnpm lint` e `pnpm i18n:check` passaram. Nos testes de `src`, `server/routes` e `server/share*`, restaram falhas alheias à mudança: três de `schedule-label`, `transcript-derivations` e `PhoneDevicesSection.page`, que falham igual na main, e duas que o Windows impede de criar link simbólico (EPERM).

Próximo passo: etapa 10, com a relação nominal das exclusões para aprovação do usuário.

## Etapa 10 · Inventário das exclusões em 13/12/2026

Relação apresentada ao usuário. Nenhum arquivo foi apagado.

- `packages/phone-protocol/src/carved-bodies.ts`
- `packages/phone-protocol/src/object-bodies.ts`
- `packages/phone-protocol/src/open-bot-avatar/LICENSE`
- `packages/phone-protocol/src/open-bot-avatar/README.md`
- `packages/phone-protocol/src/open-bot-avatar/animator.ts`
- `packages/phone-protocol/src/open-bot-avatar/color.ts`
- `packages/phone-protocol/src/open-bot-avatar/contour.ts`
- `packages/phone-protocol/src/open-bot-avatar/distance.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/clock.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/eye.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/fluffy/dye.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/fluffy/marks.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/fluffy/mesh.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/fluffy/renderer.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/fluffy/shaders.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/fluffy/socket.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/index.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/mount.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/paint.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/pointer.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/reduced.ts`
- `packages/phone-protocol/src/open-bot-avatar/dom/still-cache.ts`
- `packages/phone-protocol/src/open-bot-avatar/effects.ts`
- `packages/phone-protocol/src/open-bot-avatar/examples.ts`
- `packages/phone-protocol/src/open-bot-avatar/eyes.ts`
- `packages/phone-protocol/src/open-bot-avatar/follow.ts`
- `packages/phone-protocol/src/open-bot-avatar/mood.ts`
- `packages/phone-protocol/src/open-bot-avatar/motion.ts`
- `packages/phone-protocol/src/open-bot-avatar/path.ts`
- `packages/phone-protocol/src/open-bot-avatar/render.ts`
- `packages/phone-protocol/src/open-bot-avatar/types.ts`
- `packages/phone-protocol/src/open-bot-avatar/validate.ts`
- `packages/phone-protocol/src/open-bot-avatar/volume.ts`
- `scripts/gen-carved-bodies.ts`
- `scripts/gen-mascot-bodies.ts`
- `scripts/mascot-bodies/builders.test.mjs`
- `scripts/mascot-bodies/builders.ts`
- `scripts/mascot-bodies/carved-bodies.test.mjs`
- `scripts/mascot-bodies/carved.ts`
- `scripts/mascot-bodies/catalog.test.mjs`
- `scripts/mascot-bodies/diwali.ts`
- `scripts/mascot-bodies/draw.ts`
- `scripts/mascot-bodies/generated.test.mjs`
- `scripts/mascot-bodies/geometry.test.mjs`
- `scripts/mascot-bodies/geometry.ts`
- `scripts/mascot-bodies/halloween.ts`
- `scripts/mascot-bodies/raster.test.mjs`
- `scripts/mascot-bodies/raster.ts`
- `scripts/mascot-bodies/sdf.test.mjs`
- `scripts/mascot-bodies/sdf.ts`
- `scripts/mascot-bodies/solve.ts`
- `shared/avatar-tooltip.test.ts`
- `shared/carved-bodies.ts`
- `shared/fluffy-coat-edge.test.ts`
- `shared/object-bodies.test.ts`
- `shared/object-bodies.ts`
- `shared/open-bot-avatar-repaint.test.ts`
- `src/components/CarvedAvatar.test.ts`
- `src/components/CarvedAvatar.tsx`
- `src/components/MascotBodyColorSwatch.tsx`
- `src/components/MascotFaceColorPicker.tsx`
- `src/components/MascotMaterialPicker.tsx`
- `src/components/ObjectAvatar.dom.test.ts`
- `src/components/ObjectAvatar.tsx`

Ficam `CursorAvatar.tsx`, `mascot-clock.ts`, `mascot-motion.ts`, `mascot-glyphs.ts`, `mascot-beat.ts`, `cursor-face-data.ts`, `steel-body.ts` e as imagens de aço, usados pelas telas institucionais até a mudança 23. `mascot-bodies.ts` fica reduzido ao contorno `cursor` e à lista de IDs antigos, que `bot-body.ts` usa para ler bots gravados antes da coleção. O crédito histórico do Open Bot Avatar permanece no NOTICE.

## Integração da main e correção do preflight em 13/12/2026

O `preflight` do commit `a6f6c5428b` falhou porque `server/config.ts` e `shared/package-format.ts` passaram do limite de linhas e o seletor de movimento usava `<select>` nativo. A leitura e a gravação do avatar padrão foram para `server/new-bot-default-avatar.ts`, os campos de aparência do pacote passaram a ter uma definição só e o seletor usa o componente `Select`. A main `cf9dcd1eb5` (mudança 14) foi integrada. O conflito estava só em `docs/changes/decisions.md`, onde as entradas das duas mudanças ficaram.

## Etapa 10 – Retirada do motor anterior em 13/12/2026

O usuário aprovou a exclusão dos 64 arquivos da relação acima, e nenhum outro foi apagado. Os testes de `bot-body` e de `sync-phone-protocol` falharam antes da retirada e passaram depois.

Decisões tomadas na execução:

- `mascot-bodies.ts` ficou só com o contorno `cursor`, e a lista de IDs antigos passou a sair da tabela `legacyAvatarIds`, em `bot-body.ts`. Se um ID antigo faltar na tabela, o bot recebe a Luma Original.
- `MascotAvatar` ficou só com o cursor plano das telas institucionais. Saíram as propriedades sem efeito dos 17 usos de `BotAvatar`, o estado `mascotMotion` e 92 textos de tradução.
- `src/lib/composer-focus.ts` e o teste dele ficaram sem uso. Não estavam na relação aprovada e foram apagados depois, com o “Autorizo” do usuário em 13/12/2026.

Uma rodada local de 1.546 arquivos teve 16.078 testes aprovados e 18 falhas. Seis falham também na main ou eram anteriores ao commit: idioma do Windows em `PhoneDevicesSection.page`, `schedule-label`, `transcript-derivations` e dois casos de `server/index-8`, além da sincronização, que lê o commit e passou depois dele. `HtmlFilePreview.dom` falhou uma vez e passou na repetição. As 13 restantes, em `codex-shared-home` e `picture-file`, foram atribuídas à falta de permissão para criar links simbólicos no Windows, sem conferência caso a caso.

## Etapa 11 – Medição e plataformas em 13/12/2026

Ambiente: Windows 11, Chrome com janela de 1283 × 643 a 1,5x, página `/mascot-preview.html`, 30 s por cenário. Quadros por avatar, tempo de cálculo e desenho por quadro do relógio em p50/p95 e CPU da linha principal da página.

| Avatares | Repouso | Atividade | Ponteiro em um | Toque p50/p95 |
| --- | --- | --- | --- | --- |
| 1 | 14,5 FPS · 0,1/0,3 ms · 1,2% | 28,8 FPS · 0,1/0,2 ms · 1,8% | 60 FPS · 0,1/0,3 ms · 5,0% | 8,1/19,0 ms |
| 10 | 14,7 FPS · 0,5/0,7 ms · 2,8% | 28,4 FPS · 0,3/0,6 ms · 4,9% | 0,2/0,7 ms · 6,4% | 8,1/17,8 ms |
| 18 | 14,8 FPS · 0,7/1,0 ms · 3,7% | 28,3 FPS · 0,5/0,9 ms · 6,8% | 0,2/1,0 ms · 7,5% | 7,6/23,5 ms |
| 50 | 14,6 FPS · 1,7/2,3 ms · 7,9% | 28,3 FPS · 1,2/1,9 ms · 14,2% | 0,2/2,2 ms · 12,9% | 9,4/14,8 ms |
| 100 | 14,7 FPS · 3,0/3,8 ms · 14,3% | 27,3 FPS · 2,6/3,4 ms · 25,4% | 0,2/3,1 ms · 17,5% | 8,4/11,9 ms |

- Estática: zero quadros e 0,2% de CPU em todas as cargas. Todas as metas da spec foram atendidas.
- Três montagens de 100 avatares: 7,5 MB de heap JavaScript montado e 6,7 MB desmontado nas três, contra 6,8 MB antes. O relógio e o desenho pararam sem consumidores. O número não inclui as imagens decodificadas, cuja liberação é coberta por teste.
- Janela minimizada: zero quadros no Chrome e no Electron, com retomada a 28 FPS no Chrome e no mesmo ritmo de antes no Electron. Redução de movimento do sistema: zero quadros nos dois.
- Camadas corrompidas: nas 18 variantes, a página mostrou a prévia da própria variante. Nenhum endereço externo foi pedido.
- Pacote: 95 arquivos WebP, cerca de 4,0 MB dos 30 MB de `dist`.
- Navegador na fixture isolada, com motor falso, a 1440 px nas duas skins e a 390 px em Marfim com toque emulado: foto, GIF, troca ao vivo, teclado na galeria, duas escolhas simultâneas convergindo para a última, trabalho e volta ao repouso em uma resposta, queda e retorno da conexão.
- Electron 43.8.13 com perfil e dados descartáveis, nas duas skins a 390 e 1440 px, com os avatares desenhados e sem rolagem horizontal. O app não empacotado usa a interface da fixture; o instalador não foi gerado.
- A web móvel foi conferida por emulação, não em um telefone real. A imagem gerada por IA não foi pedida na tela; os testes com provedor falso cobrem esse caminho.
