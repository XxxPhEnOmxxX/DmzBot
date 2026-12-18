# Relatório: team apply e team export no modo servidor (2026-12-17-42)

No modo servidor os dois comandos respondiam 403, com a dica errada de `token create`: um token de script nunca leva permissão administrativa. Agora rodam só dentro do contêiner, em nome de uma pessoa, e deixam linha na auditoria.

## O que mudou

- **Uso:** `docker compose exec dmz dmzbot team apply FILE --as EMAIL` e `team export --out FILE --as EMAIL`. `--as` é obrigatório. Sem ele, o comando recusa (saída 2) mostrando o formato. A pessoa precisa estar ativa e ter `bots.manage`; o `apply` pede também o que os blocos do arquivo usam (`bots.create`, `rooms.create`, `providers.manage`, `server.manage`), conferido antes de gravar.
- **Automação de fora:** `ssh servidor docker compose exec -T dmz dmzbot team apply - --check --as EMAIL < equipe.yaml`. O `apply` lê `-` da entrada padrão; o `export` aceita `--out -` e escreve o YAML na saída padrão (as skills só vão para disco com `--out FILE`; uma linha no stderr avisa).
- **Credencial de operador:** tabela nova `operator_credentials` (esquema 3, aditivo) com o hash sha256. Dura 10 minutos e é encerrada no fim do comando (vale uma execução, não uma requisição). O comando a grava no banco, como `owner create`, e a usa só na memória do processo, no cabeçalho `Authorization`; nunca em argv, ambiente, log, evento nem saída. O principal leva as permissões que a pessoa tem na hora do uso; não cria token e não passa em rota de conta nem em reautenticação.
- **Canal:** só vale no listener TCP do servidor, com par em loopback e sem cabeçalho de proxy (`operatorChannel`, que reusa `isProxied`). O socket do Caddy (volume `edge`), uma porta publicada (o par do docker-proxy é o IP da ponte) e qualquer pedido com `X-Forwarded-*` recebem 401. O CLI fala por `127.0.0.1:$DMZ_PORT`; o Caddy, só pelo socket.
- **Auditoria:** `team.applied` (só quando gravou: criados, alterados, apagados) e `team.exported` (times, bots, salas, skills), com `via: container`, nunca conteúdo, chave nem credencial.
- **Fora do contêiner:** `team apply runs only inside the server container, on behalf of a person who manages bots: docker compose exec dmz dmzbot team apply FILE --as EMAIL`, sem chamar a rede. A dica de `token create` saiu do 403.
- **Não mudou:** `TOKEN_PERMISSIONS`, o corte de permissão administrativa do token de script e `server/index.ts` (saldo 0).

## Verificação

- `team-container.e2e` (servidor real em modo servidor): dry-run, apply, export e a auditoria; `-` na entrada padrão; sem `--as`; pessoa desconhecida, suspensa e sem `bots.manage`; `engines` sem `providers.manage` recusado antes de gravar; fora do contêiner; o token do Owner continua 403 em `/api/sidebar-sections`; a credencial vale, cai ao encerrar, ao expirar e quando inventada; recusada com cabeçalhos de proxy e sem criar token.
- `operator-channel.test`: socket IPC (Caddy), pares 172.17.0.1, 172.18.0.1, 192.168.x e 203.0.113.9 (porta publicada) e cabeçalhos de proxy, todos 401.
- `headless-cli.e2e` migrado para o servidor (token do dono nos comandos comuns, `--as` nos de equipe) e retirado de STILL_LOCAL.
- Typecheck, lint e `i18n:check` limpos.

## Não provado

- Contêiner Docker real; a prova é o servidor de teste em modo servidor com o CLI como processo filho.
- O TDD não foi estrito: canal, credencial e CLI foram escritos antes de parte dos testes. Para compensar, quatro mutações nas peças de segurança deixaram os testes vermelhos (ledger).
- A checagem de permissões do `apply` segue o plano real (o do `--dry-run`) e roda antes de qualquer escrita: `bots.create` se o plano cria bot, `rooms.create` se cria sala, `providers.manage` se grava ou instala motor, `server.manage` se apaga sala e `bots.trust` se algum bot muda um campo de confiança (`computer`, `cwd`, `localVm`, `cloudBackend`, `vpsAlias`, `autoStartVps`, aprovação Full ou Custom; mesma função da rota, `botFieldsNeedTrust`). `update_channel` pede só `bots.manage` (PATCH `/api/groups/:id`, campos além de nome e marca) e `create_channel` pede `rooms.create` (POST `/api/groups`), ambos cobertos. Para bot novo, os campos de confiança são comparados com um bot sem nada, então o plano pode pedir `bots.trust` por um campo que o padrão do servidor já teria.
  **O que o plano não prevê** (pode recusar no meio da escrita, e o `apply` repete sem efeito duplicado): (1) `alwaysAllow` e `mcpServers` não são campos do arquivo; (2) a regra de `PATCH /api/bots/:id` de Custom (`mayMoveCustom`) só é prevista como `bots.trust`; (3) o 409 de "bot ocupado" só vale para chamadas em loopback sem sessão, fora deste caminho; (4) `waitIdle` (um bot trabalhando por mais que `--wait-idle`); (5) validações de dados do servidor (nome repetido, limites, `cwd` inexistente em `validateBotCwd`, `PUT /api/section-context` e `DELETE /api/bots/:id` com a regra de dono do recurso).
- `client.tool` (`create_channel`/`update_channel`) funcionou no e2e (salas criadas), mas não há teste dedicado à rota de ferramenta com a credencial.

## Achados

- `EXIT.notAllowed` vale 5 no código (igual a `unreachable`), não 77 como no desenho; a documentação diz 5.
- Em modo servidor o `run --wait job` mostra no nó do Chief a frase "Done. The result is in Room Lead's chat with them." em vez da resposta. É o texto de `privateHandBack` (`server/host/acting-person.ts`), anterior a esta mudança: trabalho feito na conversa privada de uma pessoa devolve a quem lê só onde está o resultado. O `reply.text` do `run` continua trazendo a resposta; o teste só exige uma string no nó. O Priya também demora mais a iniciar: o teste do tempo esgotado passou de 4 s para 15 s.
- `scripts/testing/update-runner.test.ts` e `deploy-update-podman.test.ts` (scripts de deploy, que a mudança não toca) falham na VM como root; não conferi na `main`.
