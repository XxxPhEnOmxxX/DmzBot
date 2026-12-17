# Relatório — porta 443 no teste do instalador (2026-12-17-53)

Em 2026-12-17, o teste do instalador caiu nos PRs #107 (Ubuntu 24.04) e #114 (Ubuntu 22.04) porque a máquina do GitHub já tinha `outbound-proxy` na porta 443. A causa é da máquina; nenhum dos PRs toca o instalador.

`deploy/e2e/run.sh`, só numa máquina hospedada pelo GitHub, mostra o serviço que ocupa a porta 80 ou 443, para-o durante o teste e o inicia de novo no fim. `deploy/install.sh` e a conferência de portas dele não mudam.

O teste termina, dizendo por quê, se a porta estiver com algo que não é um serviço, se continuar ocupada ou se a máquina ficar sem rede sem o serviço.

## Verificação

- `shellcheck` limpo.
- As duas funções rodadas na VM com `ss`, `systemctl`, `ps` e `curl` de mentira: porta livre, serviço, Docker, processo sem serviço, porta que não solta, máquina sem rede e fora do GitHub. Nenhum serviço real foi tocado.
- **Não provado:** numa máquina do GitHub com o `outbound-proxy`, porque ele só aparece às vezes; o que esse serviço faz não foi encontrado em documentação pública. Por isso a rede é conferida depois de pará-lo.

A outra falha do #114 (Ubuntu 24.04 sem alcançar o Let's Encrypt no meio do teste) foi de rede e não é tratada aqui.
