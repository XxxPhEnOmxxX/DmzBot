# 2026-12-27-87 — relatório

Relatório PARCIAL: cobre o primeiro pull request (T13, T14 e T15). A mudança segue em andamento; o detalhe está no `ledger.md`.

## Alvos de desempenho do plano (T15): ABAIXO

| alvo | medido |
|---|---|
| abrir um nó em até 200 ms com 300 nós, sem a rede | ficha: 387 a 490 ms na abertura fria, 204 a 325 nas seguintes (carga 7 a 14); linha de base em máquina livre: mediana 498 |
| 50 quadros/s ou mais com dez nós abertos (no mesmo setor) | 38 a 41 em máquina livre (antes dos consertos); 43 a 49 depois do desempenho (a), sem ganho demonstrado (carga 7 a 20) |

A janela antiga, na mesma VM, abre em 60 a 138 ms: a ficha é 3 a 5 vezes mais lenta que o que substitui. O conserto seguinte é o PR 1b (montagem em duas etapas). Máquina sem placa de vídeo; tela real e toque não medidos.

## Decisão a levar ao usuário

- Tomada pelo Chefe por delegação: quem não vê os recursos do bot ganha na ficha o chip “Memória”, só com as próprias notas sobre ele (texto, tópicos, histórico e “Organizar agora”); quem só vê o bot lê as notas e o servidor recusa gravar, como na página antiga.

## Falta

- “Criar canal” no nó do setor (PR 2, T19b/T20).
- Desempenho: PR 1b.
- Prova do usuário: teclado virtual de um celular real sobre o campo em edição; girar o aparelho.
