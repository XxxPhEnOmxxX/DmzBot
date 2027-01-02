# Passagem para o agente que executa as fases 3 a 8 (2027-01-02)

Para quem executa o [roadmap](2027-01-02-roadmap-de-execucao.md) sem ter visto a conversa. Traz o que só estava nas notas da orquestração. O contrato é o [`AGENTS.md`](../../../AGENTS.md); em divergência, vale ele.

**Quem executa é outro agente**, dito pelo usuário em 2027-01-02: “Que vai executar é outro agente tudo está pronto documentalmente sobre as mudanças ?”. Este arquivo não dá a ordem de começar: ela vem do usuário, a quem executa.

## Leia, nesta ordem

1. O [roadmap de execução](2027-01-02-roadmap-de-execucao.md): fases, ordem e o que trava o quê.
2. As [decisões consolidadas](2027-01-02-decisoes-do-studio-2.md): o que vale, o que foi trocado e o que foi cancelado. Não propor de novo o cancelado.
3. O [protótipo](../../contexts/interface-e-desktop/prototipos/2027-01-02-studio-2.html), aberto no navegador: é a referência visual aprovada, com dados fictícios. Onde ele e a spec divergirem, vale a spec. Não reaproveitar o código dele.
4. De cada mudança, o registro, a spec e o plano. Os planos citam arquivos que ainda não existem: são os que a entrega cria.

## Por onde começar

Fase 3, na ordem: [15](../registro/2027-01-02-15.md), [19](../registro/2027-01-02-19.md), [20](../registro/2027-01-02-20.md) (a 02 espera por ela), [02](../registro/2027-01-02-02.md), [03](../registro/2027-01-02-03.md).

- **Motor de IA e conta de motor são da instalação**, por decisão do usuário: nenhuma tela ou rota nova dá a uma pessoa login ou configuração própria de motor.
- A 15 é correção e não tem plano: a causa está lida no código, não provada. Comece pelo teste que falha.
- Nenhum código das fases 3 a 8 foi escrito. A branch `dev/2027-01-02-02-uma-interface-so`, na VM, está vazia e atrás da `main`; pode ser usada ou refeita.
- Feature e remoção abrem o ledger antes do código ([retomada](../../../.harness/retomada.md)).

## O que o usuário já permitiu

Vale para as fases 3 a 8.

- As specs e os planos de todas as mudanças das fases.
- Um gate completo no GitHub Actions ao fim de cada fase e, com ele verde, a troca do site de testes, **mantendo os dados**.
- Passar à fase seguinte sem esperar o teste dele; o que ele apontar entra na frente.
- Executoras Sonnet 5.6 Medium em todas as fases, com revisão do agente principal.
- Claude real em três provas, na verba de US$ 50 por dia: aprendizagem (04 E4), três bots ligando notas por 7 dias (07) e leitura da aprovação em linguagem natural (21 E).
- Demandas (`features.singleLine`) ligadas **só no site de testes**, no fim da fase 5. Para todos, só com novo sim.

**Volta a ele:** dependência nova, exclusão de dados, segredo, gasto fora da verba, gravação em sistema externo e decisão de produto.

## Gate completo

O workflow `CI` fica desligado e é ligado só para o disparo. O commit vai para uma branch `ponta/<nome>`.

```sh
R=XxxPhEnOmxxX/DmzBot; N=fase3      # sempre --repo: o gh aponta para o upstream
git push origin "$(git rev-parse HEAD):refs/heads/ponta/$N"
gh workflow enable ci.yml --repo $R
gh workflow run ci.yml --repo $R --ref ponta/$N
gh run list --repo $R --workflow ci.yml --branch ponta/$N   # espere o run ter trabalhos
gh workflow disable ci.yml --repo $R
```

Desligar antes de o run ter trabalhos o deixa parado em `queued`. Um run que fica 6 minutos sem trabalho nenhum não anda: dispare de novo. Ao terminar, apague a branch `ponta/<nome>`.

Na VM, `pnpm typecheck` pede `NODE_OPTIONS=--max-old-space-size=6144`. Com várias executoras ao mesmo tempo, deixe o `typecheck` inteiro para o gate.

## Site de testes

**Ele não roda a `main` pura.** Roda a `main` mais a branch `prova/2027-01-02-fase-1`, que põe o Telegram e o WhatsApp no registro de canais, com os grupos desligados. Trocar o site pela `main` derruba os dois canais. Até a prova real fechar a [94](../registro/2026-12-27-94.md) e a [95](../registro/2026-12-27-95.md):

1. Junte a `main` nova na branch de prova, por merge.
2. Rode os testes de `server/messenger*` e `server/messengers/` nela.
3. Troque o site pelo commit da branch de prova, com os comandos da [passagem anterior](2027-01-01-passagem-para-sessao-nova.md#atualizar), usando esse commit no lugar de `origin/main`. Compile antes de parar o serviço.

A branch de prova nunca vai à `main`.

- **No ar:** `c76b86ea47`, desde 2027-01-02, 06:09 UTC. Volta: `app-anterior-20270102-0609` e `data-backup-20270102-0609`.
- **Parada:** `systemctl stop` encerra o servidor à força (`KillMode=mixed` com o `pnpm` como processo principal). Acertar na próxima troca, para o encerramento suave acontecer.
- As pastas `app-*` e `data-backup-*` antigas ocupam disco. Apagar pede o sim do usuário.
- O `env` tem segredo: não ler na tela.

## Pendente de antes

- **[16](../registro/2027-01-02-16.md)**, resposta única aos dois canais: na `main`, fora do site. Entra na próxima troca, e o QA repete o caso com contas reais.
- **Segunda rodada do QA:** o roteiro foi entregue ao usuário, e os resultados chegam por ele. Relato do QA não é aprovação do usuário.
- **Provas reais** de 2026-12-27-91, 94, 95, 96, 98 e 99.
