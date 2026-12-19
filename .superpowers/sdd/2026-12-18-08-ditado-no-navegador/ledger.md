# Ledger — 2026-12-18-08 ditado e conversa por turnos no navegador

Trilha: ajuste. Aprovação: [decisions.md#ditado-no-navegador](../../../docs/changes/decisions.md#ditado-no-navegador). Etapa 1 (desenho) aceita em 2026-12-18. O código só começa quando a Chefe 2 avisar que o 6c da 2026-12-14-26 entrou.

## Achados (só leitura)
- Gravação no navegador: `src/lib/fish-speech.ts` (`getUserMedia`, WAV 16 kHz) envia a `POST /api/tts/transcribe` (permissão `base`).
- A chave de transcrição é a do servidor (`createTtsRoutes({ config: () => cfg })`), igual à voz e ao TTS, com o teto de gasto do servidor (`voiceAccess.dictationRefusal`). O áudio fica só em buffer da requisição; o texto volta só a quem pediu.
- Hoje `dictation.available` só liga com `window.ogb.platform` (`src/lib/desktop.ts:10-14`, `:38-43`); consumidores de `turnsCanRun`: `ComposerPlusMenu`, `SettingsPage`, `CallView`.
- O `dictation.e2e` atual usa `window.ogb` falso e `electron/speech-transcript.mjs`: o passo 6.8 o apaga; o e2e novo é do navegador.

## Decisões (Chefe, 2026-12-18)
- Q1: a chave é a do servidor, com o teto dele; não vai ao usuário.
- Q2: fora de HTTPS o botão fica escondido, pelo mesmo teste do microfone.
- Etapa 2: quem não tem `providers.manage` recebe só um booleano `hearing` no estado da config, nunca o segredo nem o provedor. Teste: o membro vê o botão e não vê a chave.
- Ordem: depois do 6c e antes do passo 7; troca só a fonte de `dictation.available` no `desktop.ts` que sobrar; se o 7.1 mover o arquivo, ele leva a mudança junto.

## Plano de commits
1. test(interface): e2e do navegador e unitários vermelhos
2. feat(interface): ouvir no navegador (speech, call-capability, consumidores, `hearing`)
3. feat(interface): mensagens de microfone e permissão, locales
4. docs: charter e `docs/verification/dictation.md`
Restrições: `server/index.ts` ≤ 14505 linhas e saldo ≤ 0 contra a main; e2e novo em `RENDERER_TESTS_ELSEWHERE`.

## Etapa 2 (2026-12-19)
- `hearing` sai de `hearingReady(cfg)` (`server/tts/hearing.ts`), a mesma escolha de credencial que a rota de transcrição usa; entra em `configStatus()` sem linha nova em `server/index.ts`. `configForAccess` não mudou: o membro recebe o booleano pelo `withoutKeyHints`.
- Navegador: `src/lib/listening.ts` (`browserCanRecord`, `serverHears`); `desktop.ts` só troca a fonte de `dictation.available` (motivo `microphone-unavailable`); `live-call-media.ts` reconhece o navegador pelo rótulo `Browser`, para a chamada ao vivo continuar `web`.
- `scripts/testing/dictation.e2e.test.ts` fica fora de `RENDERER_TESTS_ELSEWHERE`: o `ci-scope.test.ts` só lê o grafo de `server/`, `shared/`, `packages/` e `evals/` e rejeita a entrada ("for nothing").
