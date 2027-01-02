# Passagem para uma sessão nova (2027-01-01)

Para o agente que continua o trabalho em outra máquina. Traz o que só estava nas notas da orquestração. O contrato é o [`AGENTS.md`](../../../AGENTS.md); em divergência, vale ele.

## Onde o trabalho está

- A frente de 27/12 (85 a 99) e as correções de 29/12 a 31/12 estão na `main` desde 2027-01-01, pelo [PR #1233](https://github.com/XxxPhEnOmxxX/DmzBot/pull/1233), com o gate completo verde. Resumo e limites: [relatório final](2027-01-01-relatorio-final-da-frente.md).
- O que está aberto sai de `node scripts/changes.mjs`. As mudanças 91, 94, 95, 96, 98 e 99 têm o código pronto e esperam só a prova real. As três novas são a [01](../registro/2027-01-01-01.md), a [02](../registro/2027-01-01-02.md) e a [03](../registro/2027-01-01-03.md).
- 2026-12-27-71, 2026-12-29-10 e 2026-12-29-11 foram descartadas pelo usuário. Não propor de novo.
- **Não apagar a branch `integracao/2026-12-30`.** O PR foi condensado, e os ledgers citam commits que só existem nela.
- A branch `dev/2026-12-14-27-f13-entrada-pessoal` tem uma parte preparada da 2026-12-14-27 (tirar o login próprio de cada pessoa no Claude). Substituída pela [2027-01-02-19](../registro/2027-01-02-19.md), que não espera prova nenhuma.
- O repositório é **privado** desde 2027-01-01, a pedido do usuário. O comando de instalação do `deploy/install.sh` que baixa arquivos de `raw.githubusercontent.com` deixa de funcionar sem autenticação. Não há instalação em produção.

## Regras do usuário que orientam decisões

Citações relatadas pelo Chefe anterior.

- **Dono e administrador:** “Não existe essa do dono do Bot compartilhar o acesso ao mesmo bot para outra pessoa. O que pode é ter um bot de uma organização ou setor que pode ser acessado por mais de um usuário e quem define isso é o admin” (2026-12-17).
- **Entrada de fora só por canais:** “Não vai existir agente de ia de fora, não vamos ter nenhum tipo de api externa que irá interagir diretamente com os bots hoje a unica forma de uma ferramenta interagir com os bots será por meio dos canais” (2026-12-27).
- **Sem teto de gasto nesta fase:** “eu não quero implementar limite de gastos ou nenhum tipo de teto de gasto de tokens nessa fase” (2026-12-24).
- **Sem cliente de desktop nem de celular** por enquanto; só servidor e web (2026-12-18).
- **Desenho genérico:** “não devemos engessar a solução para o atendimento, qualquer implementação deve manter a capacidade de acoplamento com diferentes processos” (2026-12-27).
- **Bot sem pessoa na conversa:** muitos bots rodam em segundo plano. O desenho não pode depender de alguém responder um cartão: a autorização vem antes, por mandato. O bot travado recorre ao bot da equipe que tem acesso a uma pessoa.
- **Comparar opções pela qualidade da entrega,** e não por serem mais fáceis ou mais simples de desfazer (2026-12-27).
- **Sem migração de dados antigos:** não há produção.
- **Vão sempre ao usuário:** exclusão de dados, dependência nova, segredo, gasto real e gravação externa.
- **Gate completo só quando ele pedir.** O Actions segue desligado no dia a dia.

## Ambiente funcional

Recomeçou do zero em 2027-01-01, a pedido do usuário: versão `081bc3a189`, dados vazios, só a conta de dono. O endereço é com o usuário.

- Roda na VM de desenvolvimento, pelo serviço `dmzbot-teste`, com usuário próprio, em `/srv/dmzbot-teste` (`app`, `data`, `env`). Do Windows do usuário, o acesso é `ssh dmzbot-vm`. O `env` tem segredo: nunca ler na tela.
- `features.singleLine` está desligada. Sem ela, o gatilho de palavra e o de pessoa nova não disparam. Ligar depende do usuário.
- Telegram e WhatsApp não aparecem como canais: entram no registro (`server/messengers/registry.ts`) só depois da prova real de cada um.
- Os bots nascem só com memória e conversa; o resto se conecta na ficha.
- O autoteste do isolamento dá 33 de 34 (`nested-userns-blocked`), como já dava antes.
- A VM é descartável: nada deve existir só nela.

### Atualizar

Na VM, como root. Monta ao lado e só então troca, com cópia dos dados antes.

```sh
SHA=$(git -C /root/DmzBot rev-parse --short=10 origin/main)   # depois de git fetch
B=/srv/dmzbot-teste; N=$B/app-$SHA; mkdir "$N"
git -C /root/DmzBot archive "$SHA" | tar -x -C "$N"
cp -a $B/app/node_modules "$N/node_modules"; chown -R dmz:dmz "$N"; cd /
sudo -u dmz -H bash -c "cd '$N' && CI=true pnpm install --frozen-lockfile && NODE_OPTIONS=--max-old-space-size=6144 pnpm build"
systemctl stop dmzbot-teste
D=$(date -u +%Y%m%d-%H%M); cp -a $B/data $B/data-backup-$D; mv $B/app $B/app-anterior-$D; mv "$N" $B/app
systemctl start dmzbot-teste
```

Conferir: a página responde 200, `/api/identity/me` sem sessão responde 401 e o log diz `bot box: on`.

## Campanha de testes

O usuário pediu que o agente conduza os testes no Chrome dele, com a conta dele já aberta.

**Como conduzir**

- Não criar contas de teste no banco nem outra forma de entrar: o usuário recusou. Não mudar a senha nem a conta dele. Senha, token e código são digitados por ele.
- Usar só dados inventados. Não escrever a pessoas ou serviços de fora sem o sim dele na hora.
- Seguir a ordem abaixo. Em cada passo, anotar o que foi feito, o esperado, o que aconteceu e a captura.
- O que falhar vira registro novo em `docs/changes/registro/`, como `aberta`, com os passos para reproduzir. Correção segue a trilha do `AGENTS.md`.
- **`verificada` é só do usuário.** O agente mostra a evidência e pergunta.

| Etapa | O que provar | Mudanças | Roteiro |
| --- | --- | --- | --- |
| 1 | Motor conectado, conversa com bot, anexo, fechar e reabrir | base | — |
| 2 | Criar setor, grupo e bot; bot nasce com o mínimo; conectar e desconectar ferramenta; arrastar com prévia; desfazer; ligar dois bots | 85, 87, 88, 89 | relatórios em `.superpowers/sdd/2026-12-27-85-studio`, `-87-nos-e-ficha`, `-88-mudancas-e-ligacoes`, `-89-bot-com-o-minimo` |
| 3 | Configurar a estrutura pela conversa. Nenhum modelo real usou isto ainda | 91 | os 12 pedidos do [plano](../../contexts/provedores-e-ferramentas/plans/2026-12-27-configurar-a-estrutura-por-linguagem-natural.md) |
| 4 | Convidar alguém e conferir o que essa pessoa vê e não vê | 90 | [prova das pessoas](../../contexts/identidade-e-acesso/plans/2026-12-30-prova-real-das-pessoas-e-seus-canais.md) |
| 5 | Canal de evento e gatilhos | 99 | [roteiro U4](../../../.superpowers/sdd/2026-12-27-99-gatilhos-e-canais-de-evento/report.md#roteiro-da-prova-u4-para-o-usuário-rodar) |
| 6 | Telegram | 94, 96, 97 | [prova real](../../../.superpowers/sdd/2026-12-27-94-telegram/prova-real.md) |
| 7 | WhatsApp por QR Code e pela API oficial | 95, 96, 97, 98 | [relatório da 95](../../../.superpowers/sdd/2026-12-27-95-whatsapp/report.md), [prova da 98](../../../.superpowers/sdd/2026-12-27-98-whatsapp-oficial/prova-real.md), [relatório da 97](../../../.superpowers/sdd/2026-12-27-97-bot-que-escreve-primeiro/report.md#roteiro-da-prova-real-do-usuário) |

As etapas 6 e 7 pedem uma versão de prova com o canal no registro, preparada para isso e fora da `main`.

## No Windows

- Clonar pede o Git autenticado na conta do GitHub do usuário. Node 26.14 ou mais novo e pnpm 10.33.0.
- O isolamento dos bots (bubblewrap) só existe no Linux: testes da caixa e a fixture com caixa rodam na VM.
- O gate do Actions não roda Windows.
