# 2026-12-26 — Marcação em lote como `verificada`

## Decisão

- **Citação:** “Pode colocar todas como verificada” e, à pergunta de quais mudanças, “As 148 entregues” (2026-12-26).
- **Escopo:** as 148 mudanças que estavam `entregue` em `registro/` na `main` a6e59d592d (PR #737), listadas abaixo. As mudanças que só têm linha na tabela do [`README.md`](../README.md) e seguem `entregue` ficam fora; a da 2026-12-14-28, que também tem arquivo, acompanha o arquivo.
- **Validade:** ato único. Não vale para mudanças futuras nem para as que passem a `entregue` depois.
- **Efeito:** o estado dessas mudanças passa a `verificada`. Com isso, a [limpeza automática](../pull-requests.md#limpeza) passa a poder apagar os worktrees e as branches locais delas que passem nas demais validações.

## O que foi marcado sem a prova do usuário no funcional

É marcação em lote por decisão do usuário, não teste dele mudança a mudança. Dispensa de teste não é teste aprovado. Seguem sem prova:

- **[2026-12-24-32](../registro/2026-12-24-32.md) e [2026-12-14-27](../registro/2026-12-14-27.md):** a prova do motor Codex com o plano ChatGPT dentro da caixa (o usuário estava sem limite no ChatGPT em 2026-12-26).
- **[2026-12-14-27](../registro/2026-12-14-27.md):** o token de `claude setup-token` de verdade (a prova usou o login da VM). A tabela do registro lista ainda a renovação real do plano ChatGPT, o endereço de retorno colado com a OpenAI (Q923) e a retirada da entrada pessoal (F13, item 1), que depende da prova do token.
- **[2026-12-13-11](../registro/2026-12-13-11.md):** a conferência das telas.
- **[2026-12-13-10](../registro/2026-12-13-10.md) (Q919) e [2026-12-13-11](../registro/2026-12-13-11.md) (Q920):** validação no funcional dispensada pelo usuário; cobertas por teste automatizado.
- **[2026-12-14-28](../registro/2026-12-14-28.md):** o registro lista como pendente tirar e devolver, no funcional, a permissão de quem ligou o trabalho.

As seções “Aguarda a prova do usuário” dos registros ficam como estavam.

## Mudanças marcadas (148)

2026-12-13-10, 2026-12-13-11, 2026-12-13-12, 2026-12-13-13, 2026-12-13-14, 2026-12-14-13, 2026-12-14-27, 2026-12-14-28,
2026-12-14-30, 2026-12-14-34, 2026-12-15-12, 2026-12-16-03, 2026-12-17-03, 2026-12-17-04, 2026-12-17-18, 2026-12-17-20,
2026-12-17-31, 2026-12-17-36, 2026-12-17-41, 2026-12-21-03, 2026-12-21-07, 2026-12-21-22, 2026-12-21-24, 2026-12-21-26,
2026-12-21-27, 2026-12-22-01, 2026-12-22-02, 2026-12-22-03, 2026-12-22-04, 2026-12-22-05, 2026-12-22-06, 2026-12-22-07,
2026-12-22-08, 2026-12-22-10, 2026-12-22-11, 2026-12-22-12, 2026-12-22-13, 2026-12-22-14, 2026-12-22-15, 2026-12-22-16,
2026-12-22-17, 2026-12-22-18, 2026-12-22-19, 2026-12-22-20, 2026-12-22-21, 2026-12-23-01, 2026-12-23-02, 2026-12-23-03,
2026-12-23-04, 2026-12-23-05, 2026-12-23-06, 2026-12-23-07, 2026-12-23-08, 2026-12-23-09, 2026-12-23-10, 2026-12-23-11,
2026-12-23-12, 2026-12-23-13, 2026-12-23-14, 2026-12-23-15, 2026-12-23-16, 2026-12-23-17, 2026-12-23-18, 2026-12-23-19,
2026-12-23-20, 2026-12-23-21, 2026-12-23-22, 2026-12-23-23, 2026-12-23-24, 2026-12-23-25, 2026-12-23-26, 2026-12-23-27,
2026-12-23-28, 2026-12-23-29, 2026-12-23-30, 2026-12-23-31, 2026-12-23-32, 2026-12-23-33, 2026-12-23-34, 2026-12-23-35,
2026-12-23-36, 2026-12-23-37, 2026-12-23-38, 2026-12-23-39, 2026-12-23-40, 2026-12-23-41, 2026-12-23-42, 2026-12-23-43,
2026-12-23-45, 2026-12-23-46, 2026-12-23-47, 2026-12-23-48, 2026-12-23-49, 2026-12-23-51, 2026-12-23-70, 2026-12-23-71,
2026-12-23-72, 2026-12-23-73, 2026-12-24-02, 2026-12-24-03, 2026-12-24-04, 2026-12-24-05, 2026-12-24-06, 2026-12-24-07,
2026-12-24-08, 2026-12-24-09, 2026-12-24-10, 2026-12-24-11, 2026-12-24-12, 2026-12-24-13, 2026-12-24-14, 2026-12-24-15,
2026-12-24-16, 2026-12-24-17, 2026-12-24-18, 2026-12-24-19, 2026-12-24-20, 2026-12-24-21, 2026-12-24-22, 2026-12-24-23,
2026-12-24-24, 2026-12-24-25, 2026-12-24-26, 2026-12-24-27, 2026-12-24-28, 2026-12-24-29, 2026-12-24-30, 2026-12-24-31,
2026-12-24-32, 2026-12-24-33, 2026-12-24-34, 2026-12-24-35, 2026-12-24-36, 2026-12-24-37, 2026-12-24-38, 2026-12-24-39,
2026-12-24-41, 2026-12-24-42, 2026-12-24-43, 2026-12-24-44, 2026-12-24-45, 2026-12-25-01, 2026-12-25-02, 2026-12-25-03,
2026-12-25-04, 2026-12-25-05, 2026-12-25-06, 2026-12-25-07.
