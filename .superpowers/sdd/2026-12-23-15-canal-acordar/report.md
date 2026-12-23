# Relatório 2026-12-23-15, acordar o bot pelo canal

[Ledger](ledger.md) · [registro](../../../docs/changes/registro/2026-12-23-15.md)

## Tamanho dos avisos

Instruções de 1.254 bytes e mensagens comuns de atendimento, em bytes:

| Aviso | Tamanho |
| --- | --- |
| primeiro da conversa | 1.796 |
| seguinte | 418 |
| seguinte, se as instruções se repetissem | 1.702 |
| seguinte, com 20 eventos | 2.956 |

## Verificação

- Testes da fatia antes do código: falharam. Depois: passaram.
- Doze alterações propositais no código, uma por vez: cada uma derruba ao menos um teste. Uma escapou na primeira rodada, e o teste foi reforçado.
- Relógio, fila e banco reais em `event-channel-wake.test.ts`; só o motor e as conversas são falsos.
- Relacionados em até dois saltos e `scripts/testing`, 198 arquivos: 2.520 testes passaram, 96 pulados. Falharam dois de `update-runner`, que dependem desta máquina, e o arquivo de tela `app-frame-shell-ui`, porque o Chrome não abre nela; este falha igual na base.
- Typecheck e lint sem erro.

## Fora desta fatia

- Ligar ao servidor, que é a 2026-12-23-16: a lista está no ledger.
- Frases dos avisos ao autor: aqui eles saem só como dados.
