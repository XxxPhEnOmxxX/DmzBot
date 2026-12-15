# Ledger da trilha B: 2026-12-12-09, instalação por empresa numa VM, no modo servidor

Spec: [2026-12-14-instalacao-por-empresa.md](../../../docs/contexts/distribuicao-e-operacao/specs/2026-12-14-instalacao-por-empresa.md). Plano: [2026-12-14-instalacao-por-empresa.md](../../../docs/contexts/distribuicao-e-operacao/plans/2026-12-14-instalacao-por-empresa.md). Divisão em trilhas: [decisions.md#emendas-e14-a-e16-da-12-09](../../../docs/changes/decisions.md#emendas-e14-a-e16-da-12-09).

Este arquivo é só da trilha B, para que as duas branches não criem o mesmo arquivo. Na junção das trilhas (Tarefa 8), as seções daqui passam ao `ledger.md` e este arquivo sai.

Branch: `dev/2026-12-12-09-instalacao-b`, a partir da `origin/main` `4854a985`. É a dona do `install.sh`, do `update.sh` e do compose, e do job `tenant stack` do `docker.yml` (E6).

| Tarefa | Commits | Estado |
| --- | --- | --- |
| 1. Pilha só no modo servidor | `38776463`, `69249b2c`, `1de3d768`, `86ab9bee`, `0f8bad9c`, `9d58d7d6`, `5e3ebd55` | entregue ao Code Review #10 |

## Tarefa 1

### Decisões do orquestrador

- **O job `tenant stack` (E6):** a trilha B edita só esse job do `docker.yml` (linhas 95-161), no mesmo commit do `DMZ_MODE=server`. A trilha A fica com o `publish`, a imagem do Caddy e o smoke.
- **`--email`:** o `install.sh` o recusa com uma frase clara, sem fallback, até a Tarefa 6 criar o primeiro dono.
- **(b) Reversão para versão sem caixa:** uma reversão do `update.sh` que devolve uma imagem sem a caixa dos bots devolve a versão e os dados e deixa o servidor **parado**, com a frase pedindo para rodar o instalador de novo. É o que a spec manda (o `update.sh` recusa `DMZ_BOT_BOX=0`), e não há instalação antiga a preservar.
- **(a) Aviso de disco:** um tipo próprio de notificação, `disk`, em `NotifyKind`, com o cliente (`src/lib/notify.ts`, `src/state/notification-click.ts`) e o filtro de `server/bot-visibility.ts`. O texto fica em `server.*`, no idioma do lugar, uma vez por subida de faixa, só para `server.manage`.
  - É uma extensão de escopo aceita: o plano pedia um módulo próprio com ganchos mínimos, e cumprir a spec (linha 70) pede as camadas do protocolo e do cliente.
  - Nenhuma branch da 2026-12-13-06 toca esses arquivos.
- **Cota no host (`DATA_QUOTA_GB`), as quatro definições aprovadas:**
  1. Sem valor, a cota é o menor entre 50 GB e `floor((livre − 5) / 3)` GB, com no mínimo 10 GB. Com menos que isso, o instalador recusa. O valor escolhido fica gravado e estável. (Corrigida em 2026-12-15: "um terço do livre", a primeira redação, nunca passava na conta da definição 3.)
  2. `DATA_DISK=/dev/…` só formata um disco sem sistema de arquivos nem partição (`blkid` vazio). Recusa qualquer outro, dizendo por quê. Com ele, `DATA_QUOTA_GB` é ignorado, com aviso.
  3. A conta do espaço livre é: livre ≥ 3 × cota + 5 GB, ou seja, a imagem, a cópia de volta do `update.sh` e o equivalente a um backup (constante `DATA_COPIES=3`). Com `DATA_DISK`, o livre ao lado precisa ser 2 × o disco + 5 GB. (Substitui em 2026-12-15 a redação com N cópias do backup: o #5 mediu um pico de 11 cópias locais, e contar cada uma como uma cota inteira tornava a conta impossível. A constante `BACKUP_LOCAL_COPIES` saiu: o próprio `backup.sh` recusa gravar sem espaço para os dados e mais 5 GiB, na Tarefa 7.)
  4. A montagem é uma unidade `.mount` com `systemd-escape --path`, com `RequiresMountsFor` no serviço do Compose e ext4 `-m 0`. Um `data/` com arquivos e sem montagem faz o instalador recusar, sem migrar nada.
- **O e2e vermelho:** o workflow `server-installer.yml` (`deploy/e2e/run.sh`) fica vermelho nesta branch desde o `69249b2c`, até a Tarefa 8. O e2e pareia e instala uma imagem sem caixa, e os dois caminhos deixaram de existir. A branch só vira PR com a Tarefa 8.
- **`shellcheck`:** autorizado na VM. Os dois comandos do CI passam.

- **NC-1 do #10 (2026-12-15 19:30), a volta do `update.sh` com a cota:** a volta RESTAURA POR CIMA, sem estágio dentro da cota.
  1. Para o servidor.
  2. Confere a cópia de volta, que fica fora da cota e já foi verificada quando foi feita.
  3. Esvazia o conteúdo de `data/`, mantendo o `lost+found` e o ponto de montagem.
  4. Copia a cópia de volta para dentro.
  5. Confere com o mesmo `same`.
  6. Sobe.
  - Se a cópia falhar no meio, a cópia de volta fica intacta fora da cota, o servidor fica parado e a mensagem diz para repetir o `--rollback`.
  - Os dados de depois da atualização são descartados na volta: é o que a spec chama de volta (dados e imagem anteriores).
  - A troca deixa de ser por `rename`.
  - O teste reproduz a falta de espaço do estágio antigo e prova que a nova volta passa com os dados a ~70 % da cota.
- **NC-2 do #10:** um teste de servidor em modo servidor para a ligação da cota no `server/index.ts` (507 depois do portão, rota que não é upload passa, aviso só para `server.manage`), com o gancho mínimo para trocar a leitura do volume. Mata M9 e M10.

### Decisões de implementação

- **Linha do modo (E3):** o `DMZ_MODE: server` aparece uma vez em cada compose: no gerador do `install.sh`, na cópia do `update.sh` e no `deploy/docker-compose.yml`. Um só teste o afirma (`scripts/server-installer.test.ts`), e outro mantém as duas cópias do gerador iguais, linha por linha.
- **Limites dos serviços:**
  - o servidor tem `mem_limit: ${DMZ_MEM_LIMIT:-3g}`, `cpus: ${DMZ_CPUS:-2}` e `pids_limit: ${DMZ_PIDS_LIMIT:-4096}`;
  - o Caddy tem `256m`, `1` e `256`;
  - o `install.sh` grava `DMZ_MEM_LIMIT` (memória da VM menos 1 GB) e `DMZ_CPUS` no `.env` quando não existem, e mantém um valor já gravado. Os padrões no compose são os mínimos do instalador. Memória e CPU ficam no `.env`, que o Compose lê; o `install.env` da Tarefa 3 guarda só os limites da borda (decisão de 2026-12-15).
- **Leitura da cota no servidor (`server/data-quota.ts`):**
  - o `statfs` da pasta de dados é lido a cada 30 s, e a recusa usa a última leitura, para que nenhuma requisição espere o disco;
  - a recusa (507, `serverError.disk.full`) vem depois do portão de identidade e do acesso, e só nas rotas que gravam um arquivo de uma pessoa (`UPLOAD_ROUTES`);
  - uma leitura que falha mantém a anterior;
  - a leitura começa no evento `listening` do servidor, porque o `index.ts` tem `await` de topo, e o aviso chama o `broadcast`.
- **`GET /api/server/disk`:** mostra o nível só para quem tem `server.manage`.
- **`shellApi`:** ainda não existe no código; é da Tarefa 6. Até lá, o job `tenant stack` afirma do descritor só o `environmentId`.
- **Texto do `pair`:** o texto que o `install.sh` imprime no fim sobre o `pair` fica para a Tarefa 6.
- **A volta por cima (NC-1, `bff31565`):**
  - O auxiliar lê a cópia inteira (`find -exec cat`) e recusa uma cópia vazia antes de tocar nos dados. Depois disso, qualquer falha sai com `PARTLY_PUT_BACK=7`, e o `roll_back` dá a mensagem da cópia que parou no meio, sem oferecer subir o servidor nos dados como estão.
  - Uma falha antes de tocar nos dados (o auxiliar que não sobe, por exemplo a imagem antiga apagada, como no e2e) mantém a mensagem "Neither was changed".
  - O `lost+found` sai do manifesto do `same` nos dois lados: é do sistema de arquivos da cota, nunca dado do servidor. Uma cópia feita sem ele (dados que ainda não tinham montagem) não falha a conferência por isso.
  - O docker falso do teste ganhou `quotaKb`: um `cp` que falha como disco cheio quando a pasta de dados passa da cota, pelo tamanho dos arquivos. Só o volume de dados tem a cota.
- **O gancho da leitura do disco (NC-2, `3f1b51da`):**
  - `server/data-quota-test-hook.ts`, com `DMZ_TEST_DISK_READING` apontando um JSON `{bsize, blocks, bavail}`, relido a cada 200 ms.
  - Segue o padrão do gancho da caixa: some do build de release (marca `__DMZ_RELEASE_BUILD__`, provado por um bundle com a marca no teste) e escreve no log que está ativo.
  - Diferente do gancho da caixa, não pede chave: num servidor rodado do código-fonte, ele só muda o que a cota acredita, sem abrir nada.
  - O `createDataQuota` ganhou `refreshMs`.

## Tarefa 3

### Decisões do orquestrador

- **Merge da trilha A em `16905919` (decisão (1), 2026-12-15):** o modelo usa `coraza_waf` e `rate_limit`, que o `caddy:2` oficial recusa. Por isso, esta branch recebe por merge, sem cherry-pick, só as Tarefas 0 e 2 da trilha A, já aprovadas pelo #10, no commit de merge `d8862541`. O topo da A (a Tarefa 7, em revisão) não vem.
  - O job `tenant stack` constrói `deploy/caddy/Dockerfile` como `dmzbot-caddy:ci`.
  - O compose pede `CADDY_IMAGE` obrigatório, como `DMZ_IMAGE`.
  - O `install.sh` recebe o nome por `DMZ_INSTALL_CADDY_IMAGE` até a Tarefa 4 trocar isso por um digest verificado.
- **Arquivos do Caddy na VM:** o `install.sh` baixa `deploy/lib/caddyfile.sh` e `deploy/caddy/Caddyfile.template` da mesma origem dos arquivos da caixa (`DMZ_INSTALL_SOURCE`; o pacote assinado a substitui na Tarefa 4), para `$INSTALL_DIR/lib/caddyfile.sh` e `$INSTALL_DIR/Caddyfile.template`. O `install.sh` e o `update.sh` montam o `Caddyfile` com eles, a partir do `install.env`.
- **Limites da borda no `install.env`:** `EDGE_RATE_EVENTS=20` e `EDGE_RATE_WINDOW=1m`, por IP, nas rotas públicas e de autenticação. Memória e CPU dos contêineres ficam no `.env`.
- **Prova do modelo nesta VM:** a VM não tem Go nem Docker. O modelo é validado com um Caddy dos mesmos `go.mod` e `go.sum` da trilha A, compilado no scratchpad pelo Go 1.27.5 oficial, conferido pelo SHA-256 publicado em go.dev (`174b28ea…`). Nada fica no sistema.
- **Sockets do servidor abertos a todo usuário (decisão (a), 2026-12-15), extensão de escopo:** o Caddy da trilha A roda como o usuário `caddy`. O servidor, como `dmzbot`, criava `http.sock` e `hooks.sock` com a umask, sem dar escrita aos outros, e o Caddy não conectaria.
  - O `server/edge-socket.ts` faz `chmod 0666` logo depois do `listen`, no socket do túnel (`server/index.ts`) e no dos hooks (`server/webhook-ingress.ts`). Está no commit `10c38885`.
  - **Os testes provam três coisas:**
    1. o modo 0666 com a umask 077;
    2. uma requisição pelo socket continua remota (`ipcPeer`, `isProxied`), mesmo com `Host: 127.0.0.1`;
    3. a caixa dos bots tem `/run` próprio e não vê `/run/dmzbot` com nenhuma mutação. No compose, só `dmz` e `caddy` montam `edge`, e o `compose.box.yaml` não monta nada.
  - **Nota:** o servidor só acredita no `X-Forwarded-For` que chega pelo socket (`server/identity/throttle.ts:111`), e o Caddy o reescreve (`trusted_proxies` vazio). Dentro do contêiner do servidor, além do próprio `dmzbot`, que já conectava, o 0666 abre a conexão ao usuário `dmz-tunnel`, o do cloudflared de uma Cloud home, que já é um proxy desse mesmo socket.
- **Pastas do Caddy:** `caddy/data` e `caddy/config` passam ao uid e gid da imagem do Caddy, como o `prepare_data` faz com a pasta de dados. Fica dentro da Tarefa 3.
- **Limites da borda e a montagem:** a função recusa um valor que poderia escrever Caddyfile próprio (chaves, aspas, espaços fora da lista de IPs, quebras de linha), e lê o `install.env` sem nunca executá-lo.
- **A ligação nos scripts (`45a99b15`):**
  - **O `install.sh`:**
    - grava o `install.env` (600, root) com `DOMAIN`, `ACME_EMAIL`, `ALLOWED_IPS` e os limites da borda;
    - instala `lib/caddyfile.sh` e `Caddyfile.template` ao lado, pela mesma origem da caixa;
    - escreve o `Caddyfile` e reinicia o Caddy só quando o arquivo mudou, porque a API de administração está desligada.
  - **O `update.sh`:**
    - reescreve o `Caddyfile` pela mesma função antes de subir;
    - o devolve na volta;
    - recusa, sem mudar nada, uma instalação sem `install.env`, `lib/caddyfile.sh` ou `Caddyfile.template`, ou seja, uma instalação de antes da 12-09: a migração do layout antigo saiu.
  - **Saíram** o `deploy/Caddyfile` e as cópias em heredoc. Um teste (E5) prova que não voltam; ele não olha `deploy/podman`, `deploy/local` nem `deploy/fly`.
  - **O caminho manual (`deploy/docker-compose.yml`, `.env.example`):** pede `CADDY_IMAGE` e ensina a escrever o `Caddyfile` com a função.
  - **O job `tenant stack`:** constrói `dmzbot-caddy:ci`, escreve o `install.env` e o `Caddyfile` pela função e confere o HSTS. Usa `EDGE_RATE_EVENTS=100000`, porque o passo pede as mesmas páginas muitas vezes.
  - **O nome de um rótulo só:** a função aceita um nome sem ponto, como o `localhost` do CI. Quem pede um domínio completo é o instalador.
  - **O e2e do `update.sh`:** usa um `Caddyfile` substituto que só responde, sobre o `caddy:2`. Ele prova o `update.sh`, não a borda.
  - **Links da documentação:** só o alvo de `deploy/Caddyfile` mudou para o modelo (`docs/self-hosting.md` e `docs/bot-api.md`). O texto fica para a Tarefa 9.
- **Decisão do orquestrador (2026-12-16), limite da borda, sobre o ponto do #10 (00:25).** Substitui os limites `EDGE_RATE_EVENTS=20` e `EDGE_RATE_WINDOW=1m`, que saem.
  - **Zona `identity_writes`:** o limite por IP vale só para as escritas de identidade, padrão 30 por minuto (`EDGE_AUTH_RATE_EVENTS=30`, `EDGE_AUTH_RATE_WINDOW=1m`).
  - **Zona `flood`:** o `GET /api/identity/me` e as páginas não entram no limite apertado. As páginas e a API ficam só com uma zona larga contra enxurrada, `EDGE_PAGE_RATE_EVENTS=1200` por minuto por IP.
  - O limite por conta continua na aplicação.
  - **Na implementação (`c3ee188c`):**
    - As escritas são os `POST` da lista `PUBLIC_IDENTITY_POSTS` do servidor: entrada, código e reenvio, recuperação, desbloqueio, aceite de convite, confirmação de e-mail e os links de setup. Um teste prende o modelo a essa lista.
    - A `flood` pega tudo menos `/assets/*`, o que inclui os hooks, que antes tinham zona própria.
    - Acrescentei `EDGE_PAGE_RATE_WINDOW=1m`, para o modelo não ter valor próprio.
    - O CI sobe só a `flood`, para 100000.
  - **Verificação:** o Caddy real valida o arquivo. O smoke local deu 429 na 4ª escrita com limite 3, deixou passar `GET /me`, um `POST` de admin e os assets, e deu 429 na `flood` no 13º com limite 12.

## Tarefa 1, re-revisão (N3 e N4 do #10, 00:20)

- **`1bf0e80d`:** um teste com a cópia de volta vazia. Os dados ficam intactos, a mensagem é "Neither was changed", a saída é 2, o journal fica e o servidor fica parado. Ele mata a N3 (a guarda `ls -A /from/` trocada por `true`).
- **N4:** um `lost+found` com um arquivo recuperado depois da cópia continua no lugar depois da volta, com a cota do fake ligada. Mata a mutação que apaga também o `lost+found`.

## Tarefa 7 (a ligação no install.sh)

### Decisões do orquestrador

- Trazer da trilha A só o necessário, por merge de um commit já aprovado: `cc696265`, com a Tarefa 7 inteira aprovada pelo #10 às 18:45. Sem cherry-pick. O merge é o `12821401`, sem conflito.
- A ligação no `install.sh`:
  - instalar `backup.sh` e `restore.sh`;
  - a unit e o timer diário como root;
  - o pacote `age`;
  - `AGE_RECIPIENT` e `BACKUP_COPY_COMMAND` no `install.env`, no formato `KEY=value`.

### Decisões de implementação (`6017e19a`)

- **`--age-recipient`:**
  - é obrigatório na primeira instalação; depois, é lido do `install.env`;
  - é conferido como bech32 (`age1` e 58 caracteres);
  - uma chave privada (`AGE-SECRET-KEY-…`) é recusada sem ser repetida na mensagem.
- **`--backup-copy-command`:**
  - é opcional, e `""` o tira;
  - vai entre aspas do tipo que o comando não usa, porque o `backup.sh` tira um par de aspas e não lê escapes;
  - um comando com os dois tipos, ou com quebra de linha, é recusado.
  - O `set_param` passou a levar o valor pelo ambiente (`ENVIRON`), porque o `awk -v` interpretaria as barras invertidas.
- **Os scripts e o `age`:**
  - os dois scripts vêm pela mesma origem da caixa, com modo 755; se não vierem, a instalação para;
  - o `age` vem pelo `apt-get update` e `install -y age` quando falta; se falhar, para antes de subir.
- **A unit e o timer:**
  - `dmzbot-backup.service` (oneshot, sem `User=`, ou seja, root) roda `backup.sh --dir <pasta>`;
  - `dmzbot-backup.timer` tem `OnCalendar=daily`, `RandomizedDelaySec=1h` e `Persistent=true`;
  - o `enable --now` acontece antes de subir o servidor.
- **O `--uninstall`** desliga o timer, se o `backup.sh` estiver instalado, e diz que os backups ficam em `/var/backups/dmzbot`.
- **Fora daqui:** o registro do operador (`auditd` para `docker exec` e a retenção do log do `sshd`, spec linha 117). O ledger da trilha A diz que essa parte é da trilha B, mas a ordem do orquestrador não a cita; a pergunta está no relatório.

## Respostas do orquestrador ao relatório de 2026-12-16 01:30

- Os três ajustes do limite estão APROVADOS: os hooks na `flood`, o `EDGE_PAGE_RATE_WINDOW` e a lista das escritas com links/check, email/confirm e setup* (o reauth fica fora).
- O registro do operador (`auditd` para `docker exec` e a retenção do log do `sshd`, spec linha 117) é da trilha B. Vai num commit próprio depois da Tarefa 6, com relatório ao #10.
- Este ledger é versionado com `git add -f`, como o ledger da 13-06, num commit só de docs.

## Tarefa 6 (sem o healthcheck do Dockerfile e o smoke do docker.yml, que são da trilha A)

### Decisões do orquestrador

- O escopo é o `owner create` no `install.sh` (`--owner-email`), a saída do `--email` recusado e os textos finais.

### Decisões de implementação (`7d843f63`)

- **`--owner-email`:**
  - é conferido como endereço no parse;
  - é obrigatório quando ainda não há `install.env`, isto é, na primeira instalação; depois, não.
- **O link do primeiro dono:**
  - Depois que o HTTPS responde, `docker compose exec -T dmz dmzbot owner create --email …`.
  - O link de uma hora vai só a um terminal (`[ -t 1 ]`). Fora de um terminal, o instalador mostra o comando e diz por que não o rodou.
  - Se o servidor já tem dono, aponta o `owner recover`.
  - Qualquer outra falha para a instalação com a mensagem do CLI e o comando para repetir.
- **Saíram** o `--email` (que agora é opção desconhecida), o `dmzbot pair` e o texto do primeiro admin.
- **Os testes do terminal** rodam num pty (`script` do util-linux) e só no Linux.
- **Não feito aqui:** o SMTP por arquivo, a conferência HTTPS por `{"ok":true}` e o `shellApi` do descritor também estão no plano da Tarefa 6, mas a ordem não os incluiu. A pergunta está no relatório.

## Registro do acesso do operador (spec "Acesso do operador", Q64; `9a2aafe6`)

- **`auditd`:** é instalado por apt quando falta o `augenrules`. A regra `/etc/audit/rules.d/dmzbot.rules` traz `-w <cliente docker, por readlink -f> -p x -k dmzbot-docker`; depois vêm o `systemctl enable --now auditd` e o `augenrules --load`.
- **Journal:** o drop-in `/etc/systemd/journald.conf.d/dmzbot.conf` traz `Storage=persistent`, `MaxRetentionSec=180day` e `SystemMaxUse=1G`, seguido do restart do `systemd-journald`. O prazo de 180 dias e o teto de 1 GB são minha proposta; a spec não dá número.
- **Ordem e desinstalação:** os dois ligam antes de o servidor subir e ficam depois do `--uninstall`.
- **Não provado na VM:** a VM não tem `auditctl`. O `systemd-analyze timespan 180day` confere 180 dias.

## Decisões do orquestrador sobre o bloco das 02:00 do #10

- **Item 2 (`96d7f6cb`):** `--backup-copy-command-file`, sem compatibilidade com `--backup-copy-command`.
  - O arquivo não pode ter permissão para o grupo nem para os outros (`mode & 077 == 0`), e não pode estar vazio.
  - A recusa nunca mostra o conteúdo.
  - A spec mudou na linha 95 e na lista de segredos.
- **Item 3 (`708f9c99`):**
  - o teste das aspas simples nas pontas, pelo `param()` do `backup.sh`, mata a B3;
  - a recusa de `INSTALL_DIR` com espaço já existia (a classe de caracteres do parse) e ganhou teste por `--dir` e por `DMZ_INSTALL_DIR`.

## Resto da Tarefa 6 da trilha B (ordem do orquestrador depois do bloco das 21:45)

- O orquestrador aprovou os 180 dias e 1 GB do registro do operador.
- **HTTPS (`ff38219c`):** `https_answers` exige o corpo exatamente igual a `{"ok":true}`, pelo Caddy (Q235). O servidor dá `{app, pid}` à própria máquina e `{"ok":true}` pela borda. O e2e das rotas fixa os bytes crus.
- **`shellApi` (`dbb82edf`):**
  - os valores estão em `shared/shell-api.ts` (`SHELL_API = { min: 1, minSecure: 1 }`), espalhados no descritor da borda em `server/identity/service.ts`;
  - o teste afirma campo a campo (E7): `shellApi`, inteiros, sem `version`, e a versão do servidor ausente do texto.
- **SMTP (`53ca70de`):**
  - `--smtp-url-file` (600) e `--smtp-from` andam juntos; com eles, o instalador grava `DMZ_SIGNIN_SMTP_URL='…'` e `DMZ_SIGNIN_SMTP_FROM=…` no `.env`;
  - a URL fica entre aspas simples, que o Compose lê literalmente (documentação do Compose: "Single-quoted values are used literally"). Por isso aspa e barra invertida são recusadas, e se escrevem `%27` e `%5C`;
  - o `environment:` sem valor do `compose.yaml` é resolvido pelo `.env` do projeto (cena e2e do Compose "without flags the project's .env applies"), e por isso ficou como estava;
  - a conferência do arquivo secreto é a mesma do comando de cópia (`private_file`).
- **Em aberto:** a spec, na linha 76, lista "as variáveis do SMTP" no `install.env`, e na linha 98 manda gravar a URL no `.env`. Implementei só no `.env`; a pergunta está no relatório.

## NC do item C (bloco das 22:30 do #10) e a decisão do orquestrador (`2bf36839`)

- **NC:** o `backup.sh` rodava `sh -c "$COPY_COMMAND"' "$1"'`, e isso punha o comando, credencial incluída, no argv a cada backup.
- **Decisão:**
  - o `install.sh` copia o conteúdo do `--backup-copy-command-file`, byte a byte, para `backup-copy.sh` (700, root), ao lado do `backup.sh`;
  - o `install.env` guarda só `BACKUP_COPY_SCRIPT=<caminho>`;
  - o `backup.sh` roda `sh <script> <arquivo>` e recusa um script que não seja só do root (dono ≠ root, ou `& 077`), ou que falte.
- **Saíram** as regras de uma linha e de um tipo de aspas do comando. Elas existiam só pelo formato do `install.env`, e com elas sai o teste da B3 (aspas simples nas pontas pelo `param()`), que deixou de ter objeto. O teste novo confere a cópia byte a byte, com duas linhas, as duas aspas e barra invertida.
- **Teste da NC:**
  - durante a cópia, o script lê `/proc/*/cmdline` de todos os processos;
  - o teste exige que nenhum contenha a marca, um UUID novo a cada execução, porque a VM tem outros processos;
  - as asserções são booleanas, para que uma falha não imprima as linhas de comando da máquina.
  - A volta ao `sh -c` é pega pela asserção da marca.
- **Spec:** as linhas 76, 95 e 111 dizem que a credencial fica num arquivo que o comando nomeia, nunca na linha de comando do programa chamado (o ponto 2 do #10).
- **Fora do commit:** o plano (Tarefa 7, linha 117) ainda cita `BACKUP_COPY_COMMAND`, como registro do que foi pedido. O guia da trilha A ainda ensina `--backup-copy-command`; isso é da Tarefa 9.

## Respostas do orquestrador ao bloco das 23:02

- **(1) SMTP só no `.env` (`e1a3856e`):** a linha 76 da spec deixa de listá-lo no `install.env`, para a senha ter um só lugar.
- **(2) Saúde pelo socket da borda, exigindo `{"ok":true}`.** O pedido pelo socket é tratado como vindo do proxy (`ipcPeer`). A imagem já tem `curl`, então nenhum pacote novo entrou.
  - **Compose (`ee346759`):** o healthcheck do serviço `dmz` no `compose.yaml` do instalador e no `deploy/docker-compose.yml` passa a ser `curl -sf --max-time 4 --unix-socket /run/dmzbot/http.sock http://localhost/api/health | grep -qxF '{"ok":true}'`. O e2e `server/edge-health.e2e.test.ts` roda o comando lido do arquivo contra o servidor real no modo servidor, com o socket, e o vê falhar contra outra resposta e sem socket.
  - **`update.sh` (`fd06a2e7`):**
    - o ramo Docker pergunta pelo socket (`${DMZ_TUNNEL_SOCKET:-/run/dmzbot/http.sock}`) e só conta `{"ok":true}`; o ramo Podman fica com a pergunta antiga (E4);
    - o fake responde `{"ok":true}` só pelo socket e ganhou os comportamentos `no-edge` e `edge-other`;
    - o `compose.yaml` substituto do e2e de update (layout `installer`) ganhou o socket, o modo servidor e o healthcheck novo, porque sem eles a pergunta nova quebraria esse e2e na CI. Ele não roda na VM, que não tem Docker.
  - **Fora:** o healthcheck do Dockerfile (trilha A, com o #5), o `docker.yml`, o Podman e os compose do e2e da VM (`deploy/e2e/run.sh`, Tarefa 8).
