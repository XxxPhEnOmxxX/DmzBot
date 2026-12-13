# Grilling — Idiomas da interface: en e pt-br (2026-12-12)

Pedido do usuário: manter na aplicação só os idiomas inglês (`en`, catálogo-base) e português (`pt-br`). Mudança: 2026-12-12-22; antecedente: 2026-12-10-01 (descartada). O usuário aceitou todas as recomendações e aprovou o plano com “Aprovo”.

## Fatos levantados

- Não há instalações em uso: o projeto está em desenvolvimento, sem idioma salvo a preservar. Catálogos são código, então a remoção em dois tempos não se aplica.
- Não existe merge de upstream: o histórico não tem ancestral comum com `upstream/main`.
- A 2026-12-10-01 pedia algo parecido e foi descartada; a decisão “Mudança 01 descartada” valia “até uma mudança nova decidir os idiomas da interface”.
- `server/server-line-packs.ts` importa os 18 JSON; sem editá-lo o build quebra.
- A PR 20 (`dev/2026-12-12-19-estacao-ipe`) ocupa a ADR 0007 e toca `docs/changes/README.md`, `decisions.md`, o índice de ADRs e o charter; não toca `src/locales/`.

## Decisões

| Q | Decisão |
| --- | --- |
| Q1 | Abrir a remoção, substituindo a “Mudança 01 descartada” (“Sim, abrir”). |
| Q2 | O fallback universal continua em inglês; `pt-*` vai para `pt-br`. |
| Q3 | Sem código de compatibilidade para idioma salvo, porque não há instalações. |
| Q4 | Manter as palavras de todos os idiomas em `server/saved-steps/screen-words.ts`: dependem do idioma do app alvo. |
| Q5 | Escopo mínimo: o código morto por idioma do servidor e do Electron fica para outra mudança. |
| Q6 | Não mexer nos idiomas de reconhecimento de voz. |
| Q7 | ADR 0008 curta mais entrada em `decisions.md`. |
| Q8 | Manter `scripts/generate-locale.mjs`; apagar `docs/localization-it.md`; reescrever `CONTRIBUTING.md` e `docs/localization.md` para dois idiomas. |
| Q9 | A tradução `pt-br` continua obrigatória em toda chave nova. |
| Q10 | Começar já; trazer a `main` e marcar o PR pronto só depois do merge do PR 20. |

## Fora do escopo

Palavras de `screen-words.ts`, idiomas de voz, tabelas por idioma do servidor e do Electron, atalho de envio do `ja`, `RTL_LANGUAGES` e aliases de `server/language.ts` e `electron/native-text.cjs`.

## Confirmação

2026-12-12: “Aprovo” (plano) e “Pode iniciar agora” (Q10), relatados pela sessão orquestradora.
