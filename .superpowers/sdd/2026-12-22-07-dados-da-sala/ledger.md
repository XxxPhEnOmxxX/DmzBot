# Ledger: 2026-12-22-07, dados na sala e download do export

[Registro](../../../docs/changes/registro/2026-12-22-07.md) · [plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-24-dados-da-sala.md) · [spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-24-dados-da-sala.md) · [grilling](grilling.md)

Escrito em 2026-12-25, depois da entrega, a partir do registro, do plano e dos pull requests já na `main`.

| Fatia | Commits | PR | Data na `main` |
| --- | --- | --- | --- |
| Grilling, spec e plano | `97e03a3010`, `d686e770dd` (aprovação) | #346 | 2026-12-24 |
| D1, download no servidor | `9d412c71b6`, `5b8f0f6bf5` | #376 | 2026-12-24 |
| D2, download na tela | `f9ce03db9e` | #376 | 2026-12-24 |
| D3, bots da sala com dados | `c4b6ed71de` | #411 | 2026-12-24 |
| D4, painel na sala | `671c803056` | #414 | 2026-12-24 |
| D5, resultado olhado na sala | `317ec336ef` | #421 | 2026-12-25 |

As datas são as do commit de junção na `main`. O #421 fecha o registro como `entregue`.

## Desvios e decisões da execução

- D3: conta como “tem dados” também o bot com tabela carregada e sem cartão; o plano falava só em folha (registro, D3; #411).
- D5: a dica se perde quando quem responde não é o dono do resultado e quando a mensagem é editada ou repetida (registro, D5; #421).

## Não provado

O que está no [relatório](report.md#o-que-não-foi-verificado).
