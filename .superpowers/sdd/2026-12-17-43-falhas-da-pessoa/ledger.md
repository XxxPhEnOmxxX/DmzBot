# Ledger: falhas dos bots da pessoa e automação só do autor (2026-12-17-43, -46 e -47)

Aprovações: `docs/changes/decisions.md`, seções `#falhas-dos-bots-da-pessoa`, `#rotina-so-do-autor-na-lista` e `#webhooks-chief-e-sites-internos`.

| Passo | Commit |
| --- | --- |
| 17-39: falha ou adiamento de rotina alheia não chega ao dono do bot | 4cbe19328d |
| 17-39: teste da troca de dono do bot | e4b0a1509c, 1ade78bec6 |
| 17-43: o DmzBot da pessoa sem Chief tenta de novo e avisa | f9d9852ed9, e77c0b43d3 |
| 17-43: rotina que falha não repete (teste); DmzBot na mesma IA deslogada não é acordado | 19bfbba271, 51c2846fbb |
| 17-46: rotina em bot compartilhado só ao autor e a `bots.manage` | bb169fdc8d |
| 17-46: o autor muda a própria rotina; quem gerencia vê a que reporta em chat privado | 7d14d0ec4d |
| 17-46: webhook e gatilho de app alheios | 0898e0d6ea, 7ae3e489b7 |
| 17-47: a tentativa com Chief próprio age por quem pediu | 1043e80f44 |

## Decisões tomadas na execução

- DmzBot sem poder de Chief recebe o aviso sem citar ferramentas. Quem pediu desconhecido: só avisa.
- Falha por IA deslogada, com o DmzBot na mesma instância: não é acordado; a pessoa recebe um aviso só.
- Quem gerencia bots segue vendo e pausando a rotina de tela que veio a reportar em chat privado, sem execuções, erro nem conversa.
- Reescrita do servidor sem pessoa (release da biblioteca da organização, `server/org-library-releases.ts:234`) deixa a rotina sem autor, com nome e instruções visíveis a quem vê o bot. Ficou como está: a biblioteca está em decisão com o usuário.
- Tentativa com Chief próprio sem saber quem pediu: continua sem pessoa, como antes.
- `retry_thread` chamado pelo Chief (2026-12-17-48): só desenho, fora deste PR.
