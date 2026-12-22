# 2026-12-22 — Análise das mudanças abertas: Q473 a Q478

- **Pedido do usuário:** “Dispare um executor para analisar as mudanças se há algum conflito entre elas e se realmente são mudanças relevantes”.
- **Análise:** só leitura do código da `main` em `cd196622d5`, sem teste, modelo ou serviço. Das 44 mudanças abertas, 5 já estavam em PR ou execução; das outras 39, 18 valem como estão, 17 valem com texto ou plano a corrigir (boa parte ainda cita o modo local, retirado na 2026-12-14-26), 2 já estavam resolvidas e 2 têm premissa a provar (2026-12-13-13 e 2026-12-21-24).
- **Citação:** “Todas recomendações”, em resposta às seis perguntas abaixo, cada uma com a opção recomendada.

## Decisões

- **Q473, encerrar:** [2026-12-15-08](../registro/2026-12-15-08.md) e [2026-12-17-37](../registro/2026-12-17-37.md) ficam `descartada`, por já estarem resolvidas.
- **Q474, fundir:** a [2026-12-21-04](../registro/2026-12-21-04.md) entra na 2026-12-17-15; o resto da [2026-12-14-15](../registro/2026-12-14-15.md) entra na 2026-12-13-10.
- **Q475, caixa e assinaturas juntas:** a 2026-12-14-28 (caixa obrigatória, recusa de assinaturas) só liga junto com a 2026-12-14-27 (broker de credenciais para os provedores que faltam), para o servidor nunca ficar sem o Claude por assinatura, que é o motor principal.
- **Q476, privacidade antes:** a 2026-12-14-13 (tabelas de dados separadas por pessoa) passa à frente das outras features do modo servidor: hoje a planilha de uma conversa privada fica num banco único por bot, lido por quem usa o bot.
- **Q477, só o admin:** só o admin troca o dono de um bot e só o admin dá acesso individual; o líder da unidade não dá. Vale para a 2026-12-17-41 e corrige a spec da 2026-12-13-11, escrita antes da decisão de 15/12 de que o dono não compartilha o próprio bot. A 2026-12-17-40 é decidida junto com a 2026-12-13-11.
- **Q478, memória da sala:** opção A. A 2026-12-17-31 não barra a escrita direta do bot; abre-se a [2026-12-22-01](../registro/2026-12-22-01.md).

## O que fica para depois

- Rever, antes de executar, os planos da 2026-12-14-28, 2026-12-14-02, 2026-12-14-13, 2026-12-14-17 e 2026-12-13-11, que ainda citam o modo local; uma por vez.
- Ordem sem conflito: 2026-12-13-11 → 2026-12-13-12 → 2026-12-14-25; 2026-12-14-02 → 2026-12-14-17; 2026-12-16-03 por último; 2026-12-14-34 → 2026-12-14-30.
- Correções em lotes: 2026-12-14-34, 2026-12-17-20 e 2026-12-17-31 (em execução desde 21/12); depois 2026-12-17-03 com 2026-12-17-04, 2026-12-17-22 e 2026-12-17-36; depois 2026-12-15-12, 2026-12-17-18 e 2026-12-21-27.
- As perguntas das demais features ficam para o grilling de cada uma.
