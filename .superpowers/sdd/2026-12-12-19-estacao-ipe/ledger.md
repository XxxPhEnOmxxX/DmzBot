# Execução da Estação Ipê · 2026-12-12-19

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-12-estacao-ipe.md) · [Plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-12-estacao-ipe.md) · [Grilling](grilling.md) · [ADR 0006](../../../docs/architecture/decisions/0006-ipe-motion.md)

Branch: `dev/2026-12-12-19-estacao-ipe` · PR: [#20](https://github.com/XxxPhEnOmxxX/DmzBot/pull/20) · CI: [execução 49041623948](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49041623948) em `b089de115b` com preflight verde, CI bloqueado por design no rascunho

## Etapas

| Tarefa | Commit | Primeiro teste vermelho | Verificação |
| --- | --- | --- | --- |
| 1. Identidade | `7945ba7032` | 4 falhas por ausência do catálogo e da tabela em `shared/ipe-avatar.test.ts`, 6 testes anteriores verdes | `pnpm exec vitest run shared/ipe-avatar.test.ts shared/bot-body.test.ts` passou nos 10 testes. Oxlint dos três arquivos TS e `pnpm exec tsc -p packages/phone-protocol/tsconfig.json` passaram. |
| 2. Catálogo | `4c51f0ed7c` | 16 falhas sem leitor de manifestos | `pnpm exec vitest run scripts/ipe-catalog.test.ts shared/ipe-avatar.test.ts src/locales/vocabulary.test.ts scripts/testing/file-size-ratchet.test.ts` passou em 28 testes, incluindo o teste adicional de link de diretório. TypeScript dos scripts passou. |
| 3. Composição | `55f704be4c` | Falharam 8 testes do motor e 3 da montagem no DOM | `pnpm exec vitest run src/lib/ipe-motion src/components/mascot-clock.test.ts src/components/IpeAvatar.dom.test.ts` passou nos 23 testes. Oxlint focado e `pnpm exec tsc -b` passaram. |
| 4. Inspeção | `855d8eee16` | 2 testes falharam sem seleção e camadas | `pnpm exec vitest run src/mascot-preview.dom.test.ts src/components/IpeAvatar.dom.test.ts` passou em 6 testes. TypeScript e Oxlint focado passaram. |
| 5. Luma Original | `b089de115b` | `composition.test.ts` falhou por ausência da coleção real | 62 testes em 13 arquivos, lint, typecheck, i18n, índice, build do Vite e build do servidor passaram. As 13 imagens WebP decodificaram. |
| 6. Avaliação da Luma | aceite do usuário | Verificação visual da etapa 5 | “Aprovo” em 12/12/2026. O teste adicional `pnpm test:packaged-server` passou no Windows em `b089de115b`. |

Em 12/12/2026 a main remota estava em `bd5d2aeab7`. Os IDs 19 e 20 e a ADR 0006 estavam livres. A 0005 está na branch da mudança 07. Node 24.19.0 e pnpm 10.33.0. O comando `pnpm install --frozen-lockfile` reutilizou os pacotes locais e manteve o lockfile.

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
