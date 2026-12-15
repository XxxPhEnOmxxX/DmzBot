# Ledger — 2026-12-14-21, o @devs no texto de privacidade

Branch: `dev/2026-12-14-21-privacidade-devs` · PR: [#48](https://github.com/XxxPhEnOmxxX/DmzBot/pull/48) · CI: resultado da execução completa no PR

Plano: [plano curto](../../../docs/changes/decisions.md#plano-da-14-21), aprovado em [cota-da-12-09-e-14-21-aprovadas](../../../docs/changes/decisions.md#cota-da-12-09-e-14-21-aprovadas), corrigido pela [opção A](../../../docs/changes/decisions.md#14-21-opcao-a-e-14-17-rodada-1) e ampliado pela [Q331](../../../docs/changes/decisions.md#q330-e-q331). Execução inline, sem subagentes.

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 1. Worktree, branch e linha `em andamento` | `154c938b09` | — (documentação) |
| Parada: a premissa “o check-in não existe mais” era falsa; o usuário escolheu a opção A | — | — |
| Merge da `main` local (conflito só na linha da 14-21 do README, mantido `em andamento` e a linha 14-22 da `main`) | `f98ce9981b` | — |
| 3. Teste que trava o texto | `aaef88669f` | `src/locales/privacy-words.test.ts`: 10 falhas (os dois catálogos com @devs e com “What each one sends” / “O que cada um envia”, as duas páginas com @devs e sem “**This build sends nothing.**”, `registry-window.ts` e `settings-index.ts` com @devs); `server/routes/mcp-servers.test.ts` com a mensagem nova (pulado no Windows) |
| 2. Textos: catálogos en e pt-br, registro, sinônimos, `mcp-config.ts`, `docs/analytics.md` e `analytics.mdx`, hashes do pt-br | `0f5e5dca93` | — (o teste acima fica verde) |
| 4. Ledger, relatório e linha `entregue` | `aeb6f306f5` | — |
| Merge da `main` local (`eb443cc75a`, só docs) | `7f330726c4` | — |
| Sinônimos em `shared/settings-places.ts`, gerado de `settings-index.ts` | `663728f9a2` | `src/components/settings/settings-places.test.ts` › `are written out as Settings' own index reads in English`, visto no shard 4/8 do CI (execução 49420549056) e reproduzido no Windows |
| Code Review do #8 aprovou `ac5949e3e6`; a Q331 trouxe três textos de privacidade achados por ele (`README.md`, `security/index.mdx`, o charter de Interface e desktop) | — | — |
| Merge da `origin/main`: já contida na branch. Merge da `main` local (conflito só no registro: a linha da 14-21 ficou `entregue`, da branch; a da 14-22 ficou `descartada`, da `main`) | `179c76da91` | — (documentação) |
| 3b. Teste estendido aos trechos de privacidade das três páginas | `8ebd657118` | `src/locales/privacy-words.test.ts`: 3 falhas, uma por página, pelo @devs; sem o @devs, `README.md` e `security/index.mdx` ainda falham na regra do envio |
| 2b. Textos do `README.md`, do `security/index.mdx` e do charter | `117a289da8` | — (o teste acima fica verde) |
| Ledger e relatório da Q331 | este commit | — |

## Desvios e decisões

- **Hashes do pt-br.** `--record-hashes` só grava hash ausente: com o inglês mudado, `pnpm i18n:check` acusou as três chaves como desatualizadas. Usei o fluxo de `docs/localization.md` para tradução revisada à mão (`node scripts/generate-locale.mjs pt-br --accept`), que também reordenou quatro chaves sem mudar valor; deixei no commit só as três trocas de hash (`settings.privacy.usageData.subtitle`, `settings.privacy.link`, `settings.privacy.offTheGrid.subtitle`). Só existem os catálogos `en` e `pt-br`.
- **`settings.privacy.link`.** “What each one sends” / “O que cada um envia” dizia que algo é enviado; virou “What each one controls” / “O que cada um controla”. Não estava listado nos pontos do plano; entra pela regra da opção A (nenhum texto de privacidade diz que algo é enviado).
- **Sinônimos de busca.** Saíram também “devs feedback” e “bug reports” do item `analytics` (`settings-index.ts:296`), que só existiam pelo @devs.
- **Mensagem de `mcp-config.ts:86`.** Sem o @devs, ela termina em “so the fault is on our side, not in your settings.”, sem um próximo passo: não há hoje outro canal de relato no produto para indicar, e inventar um seria decidir produto.
- **Descrição do `analytics.mdx`.** O frontmatter dizia “exactly what each sends”; passou a abrir com “This build sends nothing.”.
- **Fora do escopo, só registrado:** comentários de código ainda citam o @devs como se existisse (`server/privacy.ts:24`, `shared/privacy.ts:11`, `src/lib/privacy-switches.ts:2`, `server/daily-checkin.ts:4`, `server/perf/*`, `server/recent-log.ts:1`, `src/components/RichMessageRow.tsx:55`) e o título do teste `server/privacy.test.ts:55` (“turns @devs off…”). Não são texto de privacidade e não mudei.
- **`shared/settings-places.ts`.** É gerado dos sinônimos de `settings-index.ts`; não estava nos meus focados e só o CI acusou. O gerador documentado (`node --experimental-strip-types scripts/gen-settings-places.ts`) falha no Node 24 do Windows com `ERR_MODULE_NOT_FOUND` (import sem extensão em `settings-index.ts`), anterior à mudança; ajustei o arquivo à mão com as mesmas três remoções e o teste do gerador ficou verde.
- **Windows.** `server/app-settings/picture-file.test.ts` falha no Windows sem privilégio de symlink (EPERM), igual sem a mudança: anterior a ela.
- **Q331, os três textos.** O teste lê de cada página só o trecho de privacidade (a seção `## Privacy` do README, o item “Settings → Privacy” do modelo de segurança, o parágrafo “Telemetria:” do charter), com a regra de envio do idioma, e exige que o trecho exista. Saíram as frases que diziam que algo é enviado (eventos anônimos, o evento diário do check-in, “Never keys…”, “They send counts…”) e o link passou a “says what each one controls”. `troubleshooting/index.mdx` e `connected-servers.mdx` ficaram de fora: são a 2026-12-14-29.
- **Auto-fix.** Este agente não tem o recurso; acompanho o CI com `gh pr checks` e `gh run list`.
