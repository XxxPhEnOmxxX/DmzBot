# Relatório 2026-12-23-14, conversa e notas por assunto

[Ledger](ledger.md) · [registro](../../../docs/changes/registro/2026-12-23-14.md)

## Login renovado na casa que vai ser apagada

Medido com as casas de motor e a limpeza reais, antes da correção: o motor renova o login na casa do assunto, a conversa é apagada, e a conversa seguinte começa com o login antigo.

| Caso | Sem a devolução | Com ela |
| --- | --- | --- |
| Cópia mais nova que a do servidor | login antigo | login novo |
| Cópia mais velha que a do servidor | a do servidor fica | a do servidor fica |
| Duas conversas apagadas em sequência, nas duas ordens | login antigo | o mais novo dos dois |

- **Com a caixa, o problema não existe:** o arquivo do servidor é montado no lugar da cópia, e o motor grava nele.
- **Conversas comuns não têm o defeito:** a casa é da pessoa, da sala ou do servidor, e apagar uma conversa não apaga a casa.

## Verificação

- Testes da fatia antes do código: falharam. Depois: passaram.
- Relacionados em até dois saltos e `scripts/testing`: falharam só quatro testes, que dependem desta máquina: dois de `update-runner`, um de `skill-rename-recovery` e um de `chat-direct-mcp`, que passa com o Node fora de `/usr/bin`.
- Sobre a junção com a `main` do #279: 837 testes da fatia, dos vizinhos e das catracas passaram, 1 pulado; typecheck e lint sem erro.
- Caixa real, isolamento entre assuntos e memória só para leitura: 11 passaram.
- Frase do prompt: até 400 bytes, no lugar das regras de memória. O prompt das outras conversas segue nos orçamentos e comparações existentes.

## Fora desta fatia

- Ligar ao servidor, que é a 2026-12-23-16; as dependências a passar estão no ledger.
- Acordar o bot, que é a 2026-12-23-15.
