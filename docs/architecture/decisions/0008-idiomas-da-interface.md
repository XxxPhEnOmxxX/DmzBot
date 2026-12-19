# ADR 0008 — A interface só em inglês e português do Brasil

> **Emendada pelo passo 6 da 2026-12-14-26** (2026-12-18, [decisão](../../changes/decisions.md#sem-desktop-e-celular)): as tabelas por idioma do Electron saem junto com o desktop. O texto original fica onde é história.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-12 |
| Escopo | Interface e desktop |
| Mudança | 2026-12-12-22; antecedente: 2026-12-10-01 (descartada) |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-12-22/grilling.md), Q1 a Q10 |

## Contexto e problema

O DmzBot herdou 19 catálogos de `src/locales/` (inglês e 18 traduções). O projeto é de uso interno e só precisa de inglês e português do Brasil; cada chave nova hoje obriga a manter 17 traduções que ninguém usa. A decisão “Mudança 01 descartada” manteve os idiomas “até uma mudança nova decidir os idiomas da interface”. Não há instalações em uso, então não há idioma salvo a preservar.

## Decisão

1. A interface tem só `en` (catálogo-base e fallback universal) e `pt-br`. Os tags `pt` e `pt-*` mostram `pt-br`; todo o resto cai em inglês.
2. Saem os 17 catálogos (de, es, fa, fr, hi, id, it, ja, ko, pl, ru, th, tr, uk, vi, zh, zh-tw), o seletor deles, os aliases de `zh-tw`, os hashes deles e o idioma deles em `ANNOUNCEMENT_LOCALES`. Sem código de compatibilidade para idioma salvo.
3. A tradução `pt-br` continua obrigatória em toda chave nova; `pnpm i18n:check` segue como guarda. `scripts/generate-locale.mjs` fica.
4. Continuam como estão: as palavras de `server/saved-steps/screen-words.ts` (dependem do idioma do app alvo, não da interface), os idiomas de reconhecimento de voz e as tabelas por idioma do servidor e do Electron (retirado no passo 6 da 2026-12-14-26), que caem em inglês. Limpar esse código morto é mudança à parte.
5. Adicionar um idioma passa a exigir decisão nova do usuário.

## Alternativas

- **Só `pt-br`, com o inglês oculto.** Rejeitada: o inglês é o catálogo-base e o fallback.
- **Remover também o código por idioma do servidor e do Electron.** Adiada: nada quebra, e o escopo mínimo reduz o risco.
- **Remover em dois tempos.** Não se aplica: catálogos são código, e não há dados de usuário.

## Consequências

- Menos 17 arquivos de tradução e sem custo de tradução por chave nova além do `pt-br`.
- Quem usava outro idioma passa a ver inglês. Sem instalações, não há usuário afetado.
- O `docs/localization-it.md` sai; `CONTRIBUTING.md` e `docs/localization.md` descrevem dois idiomas.

## Migração e verificação

Sem migração. `pnpm i18n:check` e os testes de catálogo passam só com `en` e `pt-br`; o seletor mostra English e Português (Brasil). O charter de Interface e desktop declara os dois idiomas na mesma mudança.
