# Plano — Atualização automática das instalações (2026-12-12-06)

Estado: **proposto**, à espera da aprovação do usuário com a [spec](../specs/2026-12-25-atualizacao-automatica.md). Arquitetura: [ADR 0028](../../../architecture/decisions/0028-atualizacao-puxada-das-instalacoes.md). Execução depois das mudanças abertas e do gate completo (Q812); antes de começar, o plano é revisto contra a `main`.

**O ponto central:** o atualizador já existe e está desligado. A mudança o liga e o completa. Nada aqui o reescreve.

## Regras para todas as fatias

- Teste vermelho antes; Docker, GitHub, registro, `cosign` e relógio falsos; nenhum serviço real.
- Todo prazo e número é ajuste com padrão (tabela da spec), nunca literal no meio do código.
- O pedido do servidor à VM continua sendo só a presença de um arquivo; a VM não lê nem repassa nada dele.
- `server/index.ts` não cresce; regra nova em módulo próprio; sem dependência nova; sem migração de dados antigos.
- Commits `feat(distribuicao-e-operacao): … (2026-12-12-06)`; `pnpm typecheck`, `pnpm lint` e os testes do tocado.
- Marcas: **I** `server/index.ts`; **R** `server/identity/route-permissions.ts`; **L** `src/locales`.

## Fatias

| Fatia | Marcas | Depende | Perguntas |
| --- | --- | --- | --- |
| F1 Arquivo de canal | | nada | Q841, Q842 |
| F2 A VM lê o canal e prepara sem parar | | F1 | |
| F3 A VM troca Caddy e scripts | | F2 | Q843, Q848 |
| F4 A VM conta o que o servidor precisa saber | | nada | |
| F5 Espera dos turnos | I | nada | |
| F6 Ajustes e agendador (liga a origem) | I R | F2, F4, F5 | |
| F7 Avisos e tela | R L | F6 | |
| F8 Pela conversa | L | F6 | |
| F9 Aviso mínimo ao fornecedor | I L | F6 | Q844, Q845 |
| F10 Promoção ao estável | | F1, F9 | Q846, Q847 |
| F11 Fechamento | | todas | |

F1, F4 e F5 começam juntas. F7, F8 e F9 revezam `src/locales`.

### F1 — Arquivo de canal: versão e assinatura

- **Muda:** `scripts/stable-channel.mjs` passa a escrever `early.json` e `stable.json` com `channel` e `version` e a assinatura ao lado; um programa que o usuário roda à mão publica, segura e retira. Sai a exigência de `arm64` e a recusa de pré-lançamento. O `promote-stable.yml` é reduzido a chamar o mesmo programa ou retirado (remoção de arquivo pede o sim na hora).
- **Reaproveita:** `stableVersion`, `compareVersions` e a recusa de voltar sem `--allow-older`.
- **Vermelhos** (`scripts/testing/stable-channel.test.ts`): o registro tem só os campos acima; pré-lançamento publicado entra no antecipado; rascunho é recusado; retirar exige a opção explícita; sem chave, não escreve nada; a chave nunca aparece em argumento nem em saída.
- **Não muda:** o `release.yml` e o `docker.yml`.

### F2 — A VM lê o canal assinado e prepara sem parar o servidor

- **Muda:** `deploy/update.sh` (`resolve_target` aceita registro só com versão, confere a assinatura do canal e monta `repositório:vX.Y.Z`; canal lido de `install.env`; `--prepare` baixa e confere sem parar); `deploy/lib/verify.sh` (conferir o arquivo de canal); `deploy/update-runner.sh` (arquivo `prepare` na pasta de pedido, como o `fresh`; resultado no estado); `deploy/install.sh` (grava o canal e a chave pública).
- **Reaproveita:** `verify_target`, `cosign_install`, `ghcr_login`, a recusa de versão mais antiga, `IDLE` e `BLOCKED`.
- **Vermelhos** (`scripts/testing/deploy-update.test.ts`, `update-runner.test.ts`): canal sem assinatura ou com assinatura errada não muda nada; `--prepare` não para o servidor nem toca dados; canal com versão anterior à instalada termina sem erro e sem aviso de falha; `--version` à mão segue como hoje.
- **Não muda:** cópia, checagem de saúde, volta e o `"updates":"hold"`.

### F3 — A VM troca Caddy e scripts do mesmo pacote assinado

- **Muda:** `deploy/update.sh` passa a fixar também `CADDY_IMAGE` (assinatura conferida) e a instalar `update.sh`, `lib/`, `Caddyfile.template`, `backup.sh`, `restore.sh` e o executor, da origem decidida na Q843; o que foi trocado volta junto na falha. Se a origem for a própria imagem, o `Dockerfile` ganha os arquivos de `deploy/`. Versão que declare precisar do instalador não é instalada sozinha (Q848 A).
- **Reaproveita:** `image_verify`, `keep_env`/`restore_env`, `pin_image`, `write_edge`, o `place` do executor.
- **Vermelhos:** Caddy sem assinatura válida não troca nada; falha na saúde devolve imagem, Caddy e scripts anteriores; a cópia do atualizador do executor é refeita e o próximo pedido não responde `stale`; `install.env` não é reescrito; link no lugar de arquivo é recusado.
- **Não muda:** `compose.yaml` e as unidades do systemd.

### F4 — A VM conta backup, token e versão desfeita

- **Muda:** `deploy/backup.sh` grava o último sucesso e a última falha na pasta de estado; o instalador aceita a data de vencimento do token (`--ghcr-token-expires`) e o executor a expõe, nunca o token; `update.sh --rollback` à mão passa a marcar a versão desfeita como não repetir (hoje apaga o bloqueio, linha 796).
- **Reaproveita:** a pasta `status/` somente leitura no contêiner, `parseRunner`/`readHostFacts` e `BLOCKED`.
- **Vermelhos** (`deploy-backup.test.ts`, `update-runner.test.ts`, `server/server-update.test.ts`): falha do backup aparece; depois da volta à mão o pedido do executor responde `not-retried`; instalação sem os dados novos é lida como “desconhecido”, e desconhecido segura a atualização automática.
- **Não muda:** o que o backup grava, a retenção e a cópia para fora.

### F5 — Espera dos turnos [I]

- **Muda:** `server/restart-hold.ts` ganha o modo de esvaziamento: toma o bloqueio com trabalho em curso, recusa o novo, diz quando zerou ou quando o limite venceu e se renova enquanto durar.
- **Reaproveita:** o bloqueio e a recusa atuais, a interrupção do encerramento gracioso, a retomada do runtime (`server/runtime/runtime.ts`, `open`) e o atraso das rotinas (`server/routine-catch-up.ts`).
- **Vermelhos** (`server/restart-hold.test.ts` e um e2e com motor falso): com um turno em curso, novo turno recebe `restarting` e o em curso termina; vencido o limite, o turno é interrompido e retomado depois do reinício; rotina e webhook que chegam durante a espera **não falham**, ficam para depois; passo de delegação ou sala que precisaria de turno novo é retomado, não perdido.
- **Não muda:** “Update all” e a instalação silenciosa; o prazo de 8 s do encerramento.
- **Não conferido hoje:** como rotina, webhook, sala e delegação reagem à recusa; os vermelhos dizem.

### F6 — Ajustes e agendador; liga a origem [I][R]

- **Muda:** `server/updates/auto-update.ts` (novo: ajustes, janela no fuso da instalação, sim pendente, versão adiada, pedir preparo, esvaziar, pedir troca); `shared/update-source.ts` aponta para o canal; `server/update-check.ts` lê só o arquivo de canal, sem cair para “a release mais nova”; rota dos ajustes em `server/routes/update-check.ts`.
- **Reaproveita:** `createServerUpdater` (pedido, intervalo mínimo, resultado depois do reinício), `createUpdateChecker`, o fuso de `createTimeZoneRoutes`, F5.
- **Vermelhos:** fora da janela nada acontece; dentro dela, preparo antes de esvaziar; “esperar o meu sim” não pede nada sem o sim; versão adiada é pulada e a seguinte não; backup velho, falho ou desconhecido segura e registra o motivo; `hold` da VM vale; reinício no meio não pede duas vezes; sem `server.manage`, 403.
- **Não muda:** o botão “Atualizar servidor” e a regra de só uma pessoa administradora apertá-lo.

### F7 — Avisos e tela [R][L]

- **Muda:** `src/components/ServerUpdateRow.tsx` e a visão geral (ajustes, versão pronta, adiar, último resultado, token e backup); aviso na caixa de entrada de quem tem `server.manage` e evento na Auditoria para: pronta esperando o sim, atualizado, voltou, segurado por backup, token a 30 e 7 dias, pede o instalador. A volta à mão avisa da perda.
- **Reaproveita:** `teamMessages.inbox.deliver`, `appendAdminAction`, a linha de versão atual.
- **Vermelhos:** cada evento avisa uma vez; sem ninguém conectado o aviso fica na caixa; e2e em 1440 e 390 px, dois temas.
- **Não muda:** as linhas de motores e de CLIs.

### F8 — Pela conversa [L]

- **Muda:** linhas em `app_settings` para os ajustes, o sim e o adiar, sem ferramenta nova; descrição curta, bytes medidos no golden.
- **Reaproveita:** `server/app-settings/` e a mesma função da rota da F6.
- **Vermelhos:** pede a própria pessoa, na conversa privada dela, com `server.manage`; turno sem pessoa não muda nada; conversa que leu conteúdo de fora não dá o sim; a Auditoria nomeia a pessoa.
- **Não muda:** o catálogo de ferramentas.

### F9 — Aviso mínimo ao fornecedor [I][L]

- **Muda:** `server/updates/vendor-notice.ts` (novo): um envio de saída depois de cada resultado e uma vez por dia, para o endereço que a instalação tem; ajuste para desligar.
- **Reaproveita:** `loadEnvironmentId` (identificador), os fatos da F4 e o resultado de `server-update.ts`.
- **Vermelhos:** o corpo tem exatamente os campos da spec (igualdade de chaves); desligado, nenhum pedido de rede e a atualização segue; sem endereço, nada sai; falha do envio não afeta a atualização nem repete sem fim; log sem o endereço com credencial.
- **Não muda:** `ANALYTICS_TARGET` segue `null`.

### F10 — Promoção ao estável (lado do fornecedor)

- **Muda:** conforme a Q846 A, um programa em `scripts/` que lê os avisos recebidos e a lista de instalações antecipadas do fornecedor e chama a F1; prazo de 48 h como ajuste.
- **Reaproveita:** F1 e a regra de maturação (`SOAK_MS`).
- **Vermelhos:** antes de 48 h não promove; segurada não promove; com volta no antecipado não promove e diz qual; sem nenhum “atualizado” no antecipado segue a Q847.
- **Não muda:** nada nas instalações. O recebimento dos avisos (Q844 A) é configuração do DmzBot do fornecedor, fora do código.

### F11 — Fechamento

- **Muda:** `apps/docs/.../self-hosting/deploy-vps.mdx` e `docs/deploy-vps.md`, `docs/releasing.md`, `context.md`, ADR 0028 aceita, ledger e relatório; prova de ponta a ponta em `scripts/server-update-e2e.test.ts` (versão nova, versão que falha, versão adiada).
- **Vermelhos:** o e2e de volta mostra dados e versão anteriores e a segunda rodada sem tentativa.
- **Não muda:** o ambiente funcional sem pedido do usuário.

## O que depende do GitHub Actions

| Depende | Não depende |
| --- | --- |
| Publicar imagem e pacote assinados (`release.yml`, `docker.yml`) | F1 a F10 e os testes com falsos |
| Rodar `server-update-e2e.yml` e o gate completo | Publicar, segurar e retirar o canal, se Q841 = A |
| F3 provada com imagem publicada de verdade | F3 provada com imagem falsa |
| Canal assinado pelo workflow, se Q841 = B | |

Sem o Actions não existe versão publicável: a mudança pode ser escrita e testada, mas não entregue a uma instalação real. Ligá-lo é pedido ao usuário.

## Verificação

Cada fatia: seus testes, os da pasta, `pnpm typecheck` e `pnpm lint`. `scripts/ci-scope.test.ts` quando houver teste novo; `server/bot-box/env.test.ts` se nascer variável `DMZ_`. Os e2e de Docker e a VM real: **não conferido** se rodam na máquina de desenvolvimento; quem executar a F2 confirma antes. A prova em VM real e o gate completo pedem o sim do usuário.
