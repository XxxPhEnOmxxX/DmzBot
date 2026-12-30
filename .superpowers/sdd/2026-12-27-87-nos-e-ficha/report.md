# 2026-12-27-87 — relatório

Relatório PARCIAL: cobre o primeiro pull request (T13, T14 e T15). A mudança segue em andamento; o detalhe está no `ledger.md`.

## Alvos de desempenho do plano (T15)

Medidos na VM de desenvolvimento, sem placa de vídeo e sob carga de 12 a 18. **Os dois ficaram abaixo do alvo** nessas condições; a medição em máquina livre não foi feita.

| alvo | medido |
|---|---|
| abrir um nó em até 200 ms com 300 nós, sem a rede | abertura fria: mediana 423 e 444 ms, pior 590 ms (só o nó de cartão) |
| 50 quadros/s ou mais com dez nós abertos | dez no mesmo setor: 36 a 46 a 1440×900, 44 a 50 a 3840×2160; dez espalhados: 50 a 59 |

## Decisão a levar ao usuário

- Tomada pelo Chefe por delegação: quem não vê os recursos do bot ganha na ficha o chip “Memória”, só com as próprias notas sobre ele (texto, tópicos, histórico e “Organizar agora”); quem só vê o bot lê as notas e o servidor recusa gravar, como na página antiga.

## Falta

- “Criar canal” no nó do setor (T19b/T20).
- Prova do usuário: teclado virtual de um celular real sobre o campo em edição; girar o aparelho.
