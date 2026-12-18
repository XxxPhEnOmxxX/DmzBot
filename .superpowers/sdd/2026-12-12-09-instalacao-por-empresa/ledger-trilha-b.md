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

## Tarefa 5 (verificação e credencial do GHCR na VM)

### Decisões de implementação

- **`deploy/lib/verify.sh` (novo, POSIX sh, carregado pelo `install.sh` e pelo `update.sh`):**
  - cosign `v3.1.6`, sha256 `318a99ad…94c6` (do `cosign-linux-amd64`, o da Tarefa 0 da trilha A), atribuídos no arquivo sem `${…:-}`: nada do ambiente os troca. O download vem do release do sigstore, é gravado ao lado do destino e só fica se o checksum bate. Um cosign já no lugar com o checksum certo não é baixado de novo; um com outro checksum é substituído. Só `x86_64`.
  - `image_verify COSIGN IMAGEM VERSÃO` roda `cosign verify --certificate-identity https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/docker.yml@refs/tags/v<versão> --certificate-oidc-issuer https://token.actions.githubusercontent.com <imagem>` (identidade exata, sem regexp, sem flag que pule o log de transparência) e devolve `repo@sha256:…` pelo **digest que o cosign verificou**: é o único nome que o chamador usa depois. Uma imagem pedida por digest só passa se for o digest verificado; resposta com zero ou mais de um digest é recusa. Falha = recusa com o motivo do cosign, sem segunda tentativa.
  - Token: `ghcr_token_store ORIGEM DESTINO` lê de arquivo ou de `-` (entrada padrão), exige uma linha de letras, dígitos e `_`, grava em `/etc/dmzbot/ghcr-token` (600; a pasta, 700 quando é criada aqui; `prepare-host.sh` a deixa 755 depois, o arquivo segue 600). `ghcr_login` roda `docker login ghcr.io -u dmzbot --password-stdin <arquivo`. O token nunca é argumento nem é impresso.
- **Como o digest sai da versão (sem rede insegura):** a versão (`--version X.Y.Z`) vira a tag `ghcr.io/xxxphenomxxx/dmzbot:vX.Y.Z` (e `-caddy`), o cosign a resolve e devolve o digest assinado, e só esse digest é baixado e gravado no `.env`. Se o registro mentisse, o digest não teria assinatura da identidade da tag. Nada foi inventado como fallback.
- **`install.sh`:**
  - `--version X.Y.Z` e `--ghcr-token-file ARQUIVO|-` entram; `DMZ_INSTALL_IMAGE` e `DMZ_INSTALL_CADDY_IMAGE` saem, e com eles o código morto da sondagem do registro (`registry_*`, `newest_release`, canal `stable`).
  - A ordem em `install_server`: baixa `lib/verify.sh` da mesma origem dos outros arquivos (pela tag da versão quando não há `DMZ_INSTALL_SOURCE`), guarda o token, faz o login, instala o cosign, verifica as duas imagens, **só então** escreve o compose e o `.env` (com os digests), baixa e sobe. Uma falha em qualquer passo para antes de gravar `.env`.
  - Rodar de novo **sem** `--version` mantém os digests que `.env` já tem (foram verificados quando gravados) e não chama o cosign; sem versão e sem digests fixados, o `--check` aponta o que falta.
  - `--check` valida o arquivo do token (modo) e a falta dele, e não grava nada.
- **`update.sh`:** no ramo Docker, `verify_target` roda depois do `phase pull` e **antes** de baixar, parar ou copiar qualquer coisa: login, cosign checado e instalado, `image_verify`. O alvo passa a ser o digest verificado. A versão vem do canal, de `--version` ou da tag de `--image`; `--image …@sha256:` sem `--version` é recusado. Falha = `refuse` (saída 4, "Nothing was changed"), sem `--allow-older` ou `--replace-local-build` que a levante. A volta (`--rollback`) não verifica: repõe o que já rodava. O ramo Podman fica intocado, com o comentário "sai no passo 5.2 da 14-26".
- **Caminhos e variáveis de teste:** o cosign fica em `<pasta da instalação>/bin/cosign`; o token em `/etc/dmzbot/ghcr-token`, trocável no `update.sh` por `DMZ_GHCR_TOKEN_FILE` (só o caminho do arquivo; nada desliga a verificação, e um teste procura qualquer variável assim no script).
- **O Caddy no `update.sh`:** o `update.sh` só move a imagem do servidor. A imagem do Caddy muda quando o instalador roda de novo com `--version`. Não mudei isso (fora do plano da Tarefa 5).
- **CI:** `deploy/lib/verify.sh` entrou na linha do `shellcheck` de `server-installer.yml`; os `paths` já cobriam `deploy/lib/**`.

### Testes

- **Novos/ajustados:** `scripts/testing/deploy-verify.test.ts` (o rascunho de 16/12, com 14 testes mais os de identidade/emissor/digest contra um cosign exato), `scripts/testing/fake-cosign.ts` (cosign de teste que só aceita a identidade, o emissor e a imagem registrados), `scripts/server-installer.test.ts` (7 testes novos; os que usavam `DMZ_INSTALL_IMAGE` passam a `--version`), `scripts/testing/deploy-update.test.ts` (14 testes novos; `install()` põe `lib/verify.sh` com o checksum do cosign de teste, o cosign de teste e o token), `scripts/testing/update-runner.test.ts` (assinaturas das imagens do teste) e `fake-compose-docker.mjs` (`docker login`).
- **Vermelhos vistos:**
  - `deploy-verify.test.ts`: o rascunho não tinha o `deploy/lib/verify.sh` (vermelho por ausência); os testes contra o cosign exato foram escritos depois da lib e passam por construção da identidade, do emissor e do digest que a lib manda.
  - `server-installer.test.ts`, bloco "signatures and the GHCR credential": **7 de 7 vermelhos** antes do `install.sh` (`Unknown option --version`).
  - `deploy-update.test.ts`, bloco "the signature of the image it moves to": **14 de 14 vermelhos** contra o `update.sh` anterior (rodado numa cópia limpa do HEAD com os testes novos).
- **Portão:** os sete arquivos (`deploy-verify`, `deploy-update`, `update-runner`, `deploy-update-podman`, `stable-channel`, `server-update-e2e`, `server-installer`): 242 passam, 1 pulado, **8 falham, as mesmas 8 que falham no HEAD limpo** (rodando como root nesta VM: 6 do Podman, que recusam root, e 2 do `update-runner`, o dono da pasta e o `--install`). `shellcheck` limpo nos comandos dos dois jobs do CI e no `-x` com `deploy/lib/verify.sh`.

### O que não foi provado (só VM real e GHCR provam)

- Que `cosign verify` 3.1.6 imprime o JSON com `docker-manifest-digest` na saída padrão para uma assinatura feita pelo `cosign sign` da trilha A (formato novo de bundle). Os testes usam um cosign de teste com o JSON que a documentação mostra. Se o formato mudar, `image_verify` recusa (fecha para o lado seguro).
- Que o GHCR aceita `docker login -u dmzbot` com um token clássico (o nome de usuário não importa para PAT; é o que se espera, não foi tentado).
- Que o cosign lê a credencial do `docker login` em `/root/.docker/config.json` para ler a assinatura de um pacote privado.
- O download real do cosign (o checksum é o da Tarefa 0 da trilha A, conferido por ela no `cosign_checksums.txt`).
- `deploy/e2e/run.sh` e `deploy/e2e/update.sh` ainda usam `DMZ_INSTALL_IMAGE` e o `update.sh` sem cosign: ficam vermelhos até a Tarefa 8.

## Tarefa 8 (e2e da VM)

### Decisões de implementação

- **Imagens assinadas, sem abrir seam em produção (a decisão que a ordem pediu para descobrir):**
  - O `verify.sh` fixa identidade, emissor, versão do cosign e checksum; o `install.sh` fixa `ghcr.io/xxxphenomxxx/dmzbot` e `-caddy`. Nenhum job assina como `docker.yml@refs/tags/v…`, e uma assinatura keyless de verdade pede Fulcio e Rekor. Então o e2e **não troca a identidade**: a identidade e o emissor do `verify.sh` ficam como estão, e o e2e assina com uma chave sua exatamente essa identidade, esse emissor e o digest.
  - O que muda é só o que o e2e roda, nunca o arquivo do repositório (`deploy/e2e/signing.sh`):
    - um **cosign de teste** (`deploy/e2e/test-cosign.sh`) só aceita `verify --certificate-identity X --certificate-oidc-issuer Y IMAGEM` (qualquer outra opção é recusada, o que pega quem enfraquecer a chamada), resolve o digest no registro da runner e só responde se houver assinatura da chave do e2e sobre exatamente os três; senão `no matching signatures`, saída 1. Cada chamada vai a `calls.log`, que o e2e lê;
    - o e2e roda **cópias** de `lib/verify.sh` (checksum do cosign de teste e o registro do `docker login`) e de `install.sh` (os dois nomes de imagem, na runner `localhost:5000`). Cada cópia é feita por um `sed` por linha e comparada com o original: `e2e_changed_lines` exige **exatamente 2 linhas** diferentes, e um teste (`scripts/testing/deploy-e2e.test.ts`) monta o pacote e confere o `diff` linha a linha e a igualdade byte a byte de todos os outros arquivos. O padrão já existia nos testes (`verifyLibFor` troca só o checksum).
  - O pacote é a lista de arquivos de `deploy/` que o `install.sh` baixa (`E2E_PACKAGE_FILES`); um teste a iguala à lista dos `fetch` do `install.sh`. O `scripts/pack-deploy.sh` é da trilha A.
  - Caminho com mudança em produção que ficou **de fora**: ler a identidade de um arquivo ou do ambiente. Não foi preciso.
- **O dono (E16):** o e2e roda `dmzbot owner create --email` ele mesmo (o instalador não faz o link fora de terminal), guarda o link numa variável, sem mostrá-lo, e segue o fluxo real: `links/check`, `setup`, `setup/smtp`, `setup/code`. O código chega a uma caixa de e-mail (`deploy/e2e/mailbox.cjs`, SMTP mínimo) que roda **dentro do contêiner do servidor**, em `127.0.0.1:2525`: o servidor exige STARTTLS para qualquer endereço que não seja loopback, e dentro do contêiner o loopback é o dele. O `--smtp-url-file` do instalador aponta para `smtp://127.0.0.1:2525`. A caixa é religada sempre que o contêiner é outro. Token do link, código e senha vão por ambiente e entrada padrão (`jq` com `env.`, `curl --data-binary @-`), nunca em argumento; um teste procura isso.
- **A cota sem o gancho de teste:** o gancho `DMZ_TEST_DISK_READING` não existe na imagem (o bundle do servidor define a marca de release e o código sai). Então o e2e usa o sistema de arquivos de verdade: `DATA_QUOTA_GB=10`, `fallocate` na pasta de dados até 82 % (aviso, e o fluxo de eventos do dono leva `"kind":"disk"`) e 96 % (`POST /api/attachments` dá 507 `disk_full`; uma escrita que não é upload continua), `fallocate -l 11G` falha (o teto), e ao liberar volta a `ok`. A leitura leva até 30 s; o e2e espera até 120 s.
- **A borda:** cada endereço de cliente é um endereço do próprio host (`198.51.100.7/8` e `fd00:e2e::7/8` em `lo`, destino `fd00:e2e::1`), com `curl --interface`: o Docker não esconde a origem de um pedido a um endereço que não seja 127.0.0.1 no IPv4. Confere 200 para o da lista, 403 para outro, 403 com `X-Forwarded-For`/`Forwarded`/`X-Real-IP` forjados, 403 para 127.0.0.1 (que chega pelo proxy do Docker com o endereço da ponte), a Caddyfile com `not remote_ip` e o `install.env` guardando a lista. O limite: 45 POSTs em `/api/identity/sign-in` de um endereço, e o 429 do Caddy se reconhece por **não ter corpo** (o do servidor tem JSON); nenhum nos 25 primeiros, pelo menos 5 depois, leituras do mesmo endereço não param, e outro endereço tem a sua conta. WAF: 403 em páginas, hooks e `/api/identity/*` (bloqueio), 200 em `/api/bots` com sessão (só detecta, e o log do Caddy tem a detecção), `/api/health`, `/api/events` e `/assets/*` sem WAF. HSTS no `/api/health`. SSE com sessão, `text/event-stream`, `event: hello`, com e sem consulta que parece ataque; cookie `__Host-dmz_session` com `Path=/; HttpOnly; Secure; SameSite=Lax` e sem `Domain`.
- **Mantido da `main`:** `free_the_ports`, `HOST_KEEPS_PORT`, `start_stopped_units`, `prepare_like_a_server` como estavam; o gancho é o `trap cleanup EXIT`, que chama `start_stopped_units` e desfaz os endereços de `lo`.
- **Saiu do `run.sh`:** o pareamento (`pair`, `pair-cli.js`, `/api/auth/pair`), `DMZ_INSTALL_IMAGE`, `OLD_IMAGE` e a atualização de uma imagem sem sandbox (o instalador não aceita mais `--no-sandbox`; a recusa de uma imagem sem sandbox pelo `update.sh` continua, com a 0.0.3), o passo da disposição antiga com o Caddy na rede do servidor (sem instalações em produção), o backup e restore por `tar` (agora são `backup.sh` e `restore.sh`), e o `DMZ_INSTALL_GITHUB_TOKEN` (o instalador não consulta mais a API do GitHub).
- **Versões do e2e:** o workflow monta as imagens 0.0.1 (instalada), 0.0.2 (alvo da atualização), 0.0.3 (sem sandbox), 0.0.4 (imagem do servidor nunca assinada) e 0.0.5 (imagem da borda nunca assinada), em `localhost:5000`. O e2e de atualização (`deploy/e2e/update.sh`) assina FROM, TO e a versão que não responde, que agora é publicada no registro (o `update.sh` só aceita imagem que o cosign resolve), e acrescenta o passo 9b: uma imagem nunca assinada e outra assinada como a release de outra versão são recusadas (saída 4, "Nothing was changed", `.env`, cópias e diário intactos), e o `calls.log` mostra a identidade e o emissor exatos.
- **Workflows:** `server-installer.yml` troca `deploy/caddy/Caddyfile.template` por `deploy/caddy/**` (a lista já tinha `deploy/lib/**`) e inclui `deploy/backup.sh` e `deploy/restore.sh`; o `shellcheck -x` cobre agora `backup.sh`, `restore.sh`, `lib/*.sh` e os três arquivos novos do e2e; a folga de disco pede 45 GB (a cota de 10 GB pede 35). `server-update-e2e.yml` ganha `signing.sh` e `test-cosign.sh` nos `paths` e no `shellcheck`. `docker.yml`, `release.yml` e `ci-scope.mjs` não foram tocados e nada pede linha nova ali.

### Testes

- `scripts/testing/deploy-e2e.test.ts` (novo, 17 testes): o contrato do `run.sh` (só os comandos permitidos, sem pareamento, sem `DMZ_INSTALL_IMAGE`, pelo pacote, recusa do não assinado, o dono pelo link, segredos fora de argumento, a borda, a cota sem o gancho, backup/restore, o registro do `docker exec`, o que veio da `main` mantido), a diferença exata das cópias (2 linhas de cada), a lista do pacote igual à dos `fetch`, o rigor do cosign de teste, e o workflow (`paths`, `shellcheck`, imagens, `E2E_REPO`, folga de disco). `scripts/server-update-e2e.test.ts` (2 novos) e `scripts/server-installer.test.ts` (o teste antigo do `OLD_IMAGE` virou um que o proíbe).
- **Vermelhos vistos:** com `run.sh`, `update.sh` e os dois workflows do HEAD, 12 dos 17 de `deploy-e2e` e os 2 novos de `server-update-e2e` falham (os 5 que passam são os do contrato do pacote, do cosign de teste e das cópias, que não dependem do `run.sh`); com os arquivos novos, 22 de 22 passam. Os testes do `run.sh` foram escritos depois do script, e o vermelho foi visto trocando os arquivos pelos do HEAD, não por teste escrito antes.
- O pipeline de assinatura (`openssl dgst -sign`/`-verify` por stdin, `base64`) e a leitura do `Docker-Content-Digest` por `curl -sfI` foram rodados à mão contra um registro de mentira em Python; a assinatura certa confere e a de outra identidade falha.
- `shellcheck -x` limpo (todas as severidades) em `install.sh`, `backup.sh`, `restore.sh`, `lib/*.sh`, `update-runner.sh`, `e2e/run.sh`, `e2e/signing.sh`, `e2e/test-cosign.sh`, `box/prepare-host.sh`; e `-x -S warning` em `update.sh` e `e2e/update.sh`.

### O que NÃO foi provado (só o Actions roda)

- **Tudo do `run.sh` e do `update.sh` do e2e**: não há Docker, Go, cosign nem systemd de verdade aqui. Só foram provados por teste estático, `shellcheck`, YAML e a parte do pacote e da assinatura rodada à mão.
- **IPv6:** o Docker publica `[::]:443` por um proxy no espaço do usuário, que pode mostrar ao Caddy o endereço da ponte em vez do cliente. É exatamente o que o e2e confere (`fd00:e2e::7` aceito, `::8` recusado); se ficar vermelho, a saída é o Caddy na rede do host, e isso muda o `compose.yaml` ou a Caddyfile, que **não** foram mexidos. É a pergunta que o Chefe precisa estar pronto para receber do primeiro run.
- Que `--resolve nome:443:[fd00:e2e::1]` e `curl --interface` com IPv6 funcionam na runner; que `docker login localhost:5000` passa num registro sem autenticação; que a imagem tem `curl`, `node` e `/tmp` gravável no contêiner (a caixa de e-mail os usa); que `ausearch -k dmzbot-docker` e `auditctl -l` respondem no kernel da runner; que a leitura da cota chega em 120 s; que o texto do código ("verification code is NNNNNN") não muda.
- A unidade do botão "Update server" sob systemd e o `update.sh` rodado por ela agora verificam a assinatura: o e2e de atualização grava o token em `/etc/dmzbot/ghcr-token` e põe `bin/cosign` e `lib/verify.sh` na pasta, mas o passo 11 nunca rodou com a verificação.
