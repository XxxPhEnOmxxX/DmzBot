# Grilling — Módulo IAM e arquitetura cliente-servidor B2B (2026-12-12)

Pedido do usuário: “Vamos planejar a implementação do módulo IEM. E a arquitetura cliente-servidor, onde o servidor será em Docker e os clientes para interface de acesso ao servidor será via web ou via desktop, através do executável Electron. Utilize subagents Sonnet 5.5 Medium para realizar o levantamento que você precisar no código. Após realizar todo o levantamento, ou antes, vamos realizar um fluxo Grilling para alinharmos as decisões.”, corrigido em seguida para “IAM”. Mudanças relacionadas: 2026-12-12-07 (Identidade), 2026-12-12-08 (Autorização e multipessoa), 2026-12-12-09 (Cliente-servidor), 2026-12-12-06 (atualização automática distribuída), 2026-12-12-10 (hospedagem densa) e 2026-12-11-06 (absorvida pela 09). O usuário aceitou as recomendações, salvo onde a tabela marca **Escolha do usuário**; a revisão de segurança (Fable, esforço médio) foi pedida por ele e teve os achados aceitos.

## Fatos levantados

Levantamento por subagentes Sonnet (esforço médio) e conferência direta no código.

- **Servidor em Docker:** o `Dockerfile` tem o estágio `server` (usuário `maus`, `tini`, `VOLUME /data`, porta 8799, healthcheck em `/api/health`, comando `dmzbot`). O `deploy/docker-compose.yml` liga `caddy` e `dmz` por sockets unix num volume tmpfs `edge` (`DMZ_TUNNEL_SOCKET`). O servidor escuta só em `127.0.0.1` dentro do contêiner. Compose e instaladores apontam para a imagem do projeto de origem (`ghcr.io/xxxphenomxxx/dmzbot`); não há imagem nem registro próprios.
- **Instalador:** `deploy/install.sh` assume uma instalação por host (`name: dmzbot`, `/opt/dmzbot`, `/var/lib/dmzbot-update`, portas 80/443 fixas, perfis seccomp/AppArmor únicos no host que o `--remove` apaga). Nenhum compose define limites de memória, CPU ou pids. `--no-sandbox` grava `DMZ_BOT_BOX=0` (`install.sh:892-901`). O fluxo Podman usa a rede do host e monta o socket do Podman.
- **Sandbox:** `server/bot-box/` usa bubblewrap, exige user namespaces e perfis seccomp/AppArmor mais permissivos (`deploy/box/compose.box.yaml`, `systempaths=unconfined`). O egress-gate (`server/bot-box/egress-gate.ts`) bloqueia loopback, rede privada e metadados com DNS fixado, só com a caixa ligada.
- **Local VM:** `server/container-computer.ts` chama o CLI do Docker/Podman; exigiria o socket do runtime no servidor.
- **Recursos:** servidor ~1 GB; cada bot ativo ~700 MB e 45 pids; cada navegador ~400 MB; o servidor ajusta os turnos simultâneos ao limite do cgroup (4 GB → 5 turnos; 8 GB → 10).
- **Identidade atual:** `server/request-auth.ts` dá confiança `owner` ou `service` ao loopback e aceita sessões pareadas por bearer, cookie same-origin ou stream ticket, com escopos `admin` e `client` (`requiredScope()` com a lista `CLIENT_ALLOW`, padrão admin). `server/sessions.ts` guarda o sha256 do token num JSON 0600 (TTL 30 d, máximo 180 d, bloqueio 10/min e 5 em 5 min no pareamento). Login por código de e-mail via SMTP (`server/sign-in-*.ts`, `DMZ_SIGNIN_SMTP_URL`), com admins e membros em `config.json` ou nas variáveis `DMZ_SIGNIN_EMAILS` e `DMZ_SIGNIN_MEMBER_EMAILS`. Não há senha, OIDC, LDAP, RBAC granular nem tabela de usuários.
- **Risco aberto documentado:** `server/request-auth.ts:53-57` registra que o shell de um bot é chamador de loopback `service` e alcança `SERVICE_ALLOW`, que inclui ler mensagens de qualquer thread, anexos e postar pela rota `guarded`.
- **Multipessoa:** salas por pessoa, compartilhamento de conversas, níveis de acesso por bot e pedidos de acesso existem, mas só ligam com `CLOUD_TEAM` (`server/index.ts:695`), que vem das variáveis `DMZ_CLOUD_TEAM_*` do Cloud hospedado retirado na 2026-12-10-07.
- **Auditoria:** `server/admin-activity.ts` grava NDJSON mensal 0600 em `<data>/admin-activity`.
- **Eventos e rotas:** WebSocket e SSE em `/api/events` (`server/routes/event-feed.ts`); rotas em `server/routes/` com `PASS` e o teste `index-route-ratchet`; não há barramento interno genérico.
- **Clientes:** o servidor serve o build React na mesma origem quando `DMZ_STATIC_DIR` está definido; o bundle roda no navegador e como PWA. O Electron sempre sobe um servidor filho e trata servidores remotos como "lugares" salvos (`electron/saved-server.mjs`, `environments*`), com `loadURL(remote.origin)`. O preload `window.ogb` dá a páginas remotas o conjunto `REMOTE_SAFE` (`electron/preload.cjs:118`), que inclui `lendComputer`, `appUpdate`, `cloudAdd` e `placesTogether`; `electron/environments.cjs:44` aceita `http:`. Não há contrato de versão entre shell e servidor além das capabilities de `/.well-known/dmzbot/environment`. O canal de atualização do desktop é `none`.
- **Telas:** Configurações em `src/components/settings/` com páginas filtradas por `when(ctx)` (`settings-index.ts`), que só enxerga `admin`, `team`, `client` e `desktop`. Existem People (`PeopleSection.tsx`), Devices e a auditoria escondida em "data" (`ActivitySection.tsx`). As telas públicas são escolhidas em `src/main.tsx` (`chooseRoot`) e caem na `PairPage`. Não há componentes compartilhados de campo de texto nem de lista de dados. O `DESIGN.md` §2 proíbe novas settings e confirmações sem alterar o próprio `DESIGN.md`. Galerias `*-preview.html` montam componentes reais com dados falsos.
- **Domínio:** `megadmz.com.br` usa o DNS do Registro.br (`d.sec.dns.br`, `f.sec.dns.br`), sem API para o desafio DNS-01.
- **Bibliotecas consultadas (Context7):** `corazawaf/coraza-caddy` (WAF com OWASP CRS v4, aplicável por matcher de rota, exige `xcaddy`) e `mholt/caddy-ratelimit`.

## Decisões

| Q | Decisão |
| --- | --- |
| Q1 | A ADR 0005 cria o 6º contexto "Identidade e acesso", que herda de Servidor e conversas as unidades de identidade, e define a topologia cliente-servidor. Três features, nesta ordem: 07 Identidade, 08 Autorização e multipessoa, 09 Cliente-servidor. O servidor só vai para a rede depois das três. |
| Q2 | Servidor compartilhado pela equipe de cada empresa, com login próprio e dados separados por pessoa; o modo multipessoa deixa de depender do `CLOUD_TEAM`. |
| Q3.1 | Primeiro fator: senha local com hash `scrypt` do Node; segundo fator: código por e-mail. Modelo de fatores extensível. |
| Q3.2 | **Escolha do usuário:** a obrigatoriedade do MFA é configurável e não vale em todo login. |
| Q3.3 | O 2º fator é pedido no login, quando a sessão expira e na reautenticação de ações sensíveis do admin. |
| Q4 | **Escolha do usuário:** nada precisa ser local; todo o centro fica no servidor. |
| Q4.1 | Modo cliente no desktop, sem subir o servidor embutido; o código do servidor embutido fica intacto e a remoção é mudança futura. |
| Q4.2 | No modo cliente ficam desligados computer-use local, empréstimo de pastas, tela e Chrome, controle de Android e ditado local; ficam notificações, bandeja, contador de não lidas e a janela. |
| Q4.3 | Revisada pelo público B2B: build genérico; primeira tela "Endereço da sua empresa", que confere o descritor e leva ao login; qualquer pessoa troca de servidor; sem portal central. |
| Q5 | Revisada pelo público B2B: cada instalação é pública em HTTPS (443), com a porta 80 só para o desafio do Let's Encrypt e o redirecionamento. **Escolha do usuário:** a lista de IPs permitidos não fica na aplicação; é parâmetro opcional do script de provisionamento, aplicado no proxy. |
| Q6 | O cliente web é servido pelo próprio contêiner, na mesma origem da API, com cookie `HttpOnly`. |
| Q7 | "Exigir MFA" é atributo do perfil, com exceção por pessoa; o código é pedido em dispositivo novo ou quando a sessão expira; o perfil Administrador vem com MFA exigido e o Membro sem. |
| Q8 | **Escolha do usuário:** perfis criados pelo admin, com permissões selecionáveis, em vez de papéis fixos. |
| Q8.1 | Catálogo de permissões fixo no código, como contrato em `shared/`; o admin só combina itens. |
| Q8.2 | Perfil owner fixo e intransferível pela interface; Administrador e Membro de fábrica, editáveis e duplicáveis; o servidor recusa mudanças que deixem ninguém além do owner com "gerenciar pessoas" e "gerenciar perfis". |
| Q8.3 | Um perfil por pessoa. |
| Q8.4 | Nenhuma permissão dá acesso a conversas privadas ou conectores pessoais de outra pessoa. |
| Q8.5 | Cada rota declara a permissão que exige, a regra padrão é negar e um teste-catraca falha com rota `/api` sem declaração; a interface esconde, o servidor decide. |
| Q9 | Conversas e conectores pessoais privados e compartilháveis; bots privados de quem cria, com visibilidade ajustável para a equipe; chaves de provedor e conectores da organização geridos pelo admin; conectores pessoais invisíveis inclusive para o admin. |
| Q10 | Entrada só por convite do admin por e-mail; o link verifica o e-mail e cria a senha; domínio de convite opcional; sem cadastro aberto. |
| Q11 | Senha com mínimo de 12 caracteres, sem regras de composição; recuperação por link de e-mail de uso único e curta duração; o admin força troca e encerra sessões; o bloqueio por tentativas vale para senha. |
| Q12 | Tokens de script pertencem a uma pessoa, têm validade e são revogáveis (endurecidos na Q60). |
| Q13 | Banco SQLite próprio do contexto, `identity.db`; migração aditiva que importa `signIn` do `config.json`, `team-people.json` e o arquivo de sessões, mantendo os JSON intactos. |
| Q14 | Cada servidor nasce vazio; levar os dados atuais do usuário fica fora do escopo. |
| Q15 | Imagens construídas pelo CI e publicadas no GHCR do repositório privado `XxxPhEnOmxxX/DmzBot`; compose, instaladores e e2e do Podman passam a apontar para elas; a 2026-12-11-06 é absorvida pela 09. |
| Q16 | O descritor `/.well-known/dmzbot/environment` ganha `shellApi` com a versão mínima da shell; abaixo dela a shell pede atualização. |
| Q17 | **Escolha do usuário:** a atualização automática do desktop e dos servidores vai para a mudança 2026-12-12-06; na 09 o desktop é atualizado manualmente pelo instalador em `/download`. |
| Q18 | Script de backup de host com `sqlite .backup` online, compactação do volume, N cópias e restore documentado e testado. |
| Q19 | **Escolha do usuário:** e-mail só por SMTP. Configurador único com predefinições (Google Workspace, Microsoft 365, Personalizado) e envio de teste. |
| Q19.2 | Configuração na interface pelo admin, com a senha só de escrita no mecanismo de credenciais existente; `DMZ_SIGNIN_SMTP_URL` tem prioridade quando definida; a tela mostra qual fonte vale. |
| Q19.3 | Sem SMTP, convite e recuperação geram um link de uso único que o admin copia; a política de MFA não pode ser ligada; alertas de dispositivo novo ficam só na auditoria. |
| Q20 | O IAM se divide em 07 Identidade e 08 Autorização e multipessoa, seguidas da 09 Cliente-servidor. |
| Q21 | As seções de autenticação, sessão e controle de acesso do OWASP ASVS nível 2 viram a checklist de aceite, com teste ou evidência por item. |
| Q22 | Limite de tentativas por IP e por conta, com espera exponencial e bloqueio temporário de 15 min, e-mail à pessoa, desbloqueio pelo admin e auditoria; sem captcha. |
| Q23 | Respostas genéricas e de tempo constante em login, convite e recuperação; código de MFA de 6 dígitos, 10 min, uso único, 5 tentativas e reenvio limitado. |
| Q24 | Sem cadastro do owner pela web; criação por token de uso único (endurecida na correção M1). |
| Q25 | No modo servidor, nenhuma requisição vale como owner por loopback, o pareamento por código fica desligado e só o Caddy, por socket, é proxy confiável. |
| Q26 | O servidor emite cookie `__Host-` `Secure` `HttpOnly` `SameSite=Lax`, verifica `Origin` em requisições que alteram estado, CSP restritiva, `frame-ancestors 'none'`, `Referrer-Policy` e `X-Content-Type-Options`; HSTS no Caddy. |
| Q27 | Rotação do id de sessão no login, no MFA e na troca de perfil; troca de senha encerra as outras sessões; "Meus dispositivos" com revogação; e-mail de alerta em dispositivo novo; eventos de identidade na auditoria, sem dados sensíveis. |
| Q28 | Rotas públicas declaradas explicitamente; `/api/health` só "ok"; descritor público mínimo antes do login; porta 8800 não publicada. |
| Q29 | **Escolha do usuário:** certificado Let's Encrypt; a forma de validação é decidida na implantação. A 09 entrega o Caddy com HTTPS automático e um guia com as variantes. O Electron não exige certificado no build: valida pela lista de autoridades do Windows. |
| Q30 | Telas novas em pt-BR e no catálogo-base em inglês; os outros 17 idiomas usam o inglês como reserva. |
| Q31 | No desktop, servidor fora do ar mostra a tela "Servidor indisponível", com novas tentativas; sem cache offline. |
| Q32 | Tela de auditoria com filtros por pessoa, tipo e período para quem tem "ver auditoria"; retenção de 12 meses. |
| Q33 | Registro em `.superpowers/sdd/`, mudanças no índice como `aberta`, ADR 0005 e spec da 07 para aprovação; specs da 08 e da 09 depois, uma por vez. |
| Q34 | Inventário de 17 telas: Entrar, Código de verificação, Esqueci a senha e Redefinir senha, Aceitar convite, Configuração inicial, Servidor indisponível, Atualize o app, Perfil e senha, Segurança pessoal, Meus dispositivos, Tokens de script, Pessoas, Perfis com editor, Segurança do servidor, E-mail (SMTP), Auditoria e Baixar o app. |
| Q35 | Editor de perfil com permissões agrupadas por área e descritas, contagem de pessoas afetadas antes de salvar, bloqueio explicado de mudanças que trancariam o servidor e duplicação. |
| Q36 | O que a pessoa não pode usar fica invisível; acesso por URL direta mostra "Sem acesso"; o servidor recusa de qualquer jeito. |
| Q37 | Cada spec traz mockups das telas-chave com Impeccable, nas skins Marinho e Marfim, larga e estreita: 07 Entrar, Código e Minha conta; 08 Pessoas e editor de Perfil; 09 Servidor indisponível e Baixar o app. |
| Q38 | As telas ficam na janela de Configurações: People vira Pessoas; entram Perfis, Segurança (MFA, domínio de convites e SMTP), Auditoria (promovida a página) e Baixar o app; Account ganha senha, MFA e tokens; Devices vira Meus dispositivos no modo cliente; `when(ctx)` passa a receber as permissões. |
| Q39 | A 07 e a 08 alteram o `DESIGN.md` com a seção "Identidade e acesso", que justifica a exceção ao §2. |
| Q40 | No modo servidor, `chooseRoot` leva ao fluxo público novo; a `PairPage` fica só no modo local; o convite usa token de uso único em vez de `/pair?email=`. |
| Q41 | Páginas de administração aparecem também no modo Simple para quem tem a permissão; tokens de script só no Advanced. |
| Q42 | A 07 cria e registra no §9 do `DESIGN.md` os componentes base de campo de texto e de lista de dados. |
| Q43 | Mockups estáticos com Impeccable aprovados com a spec; na implementação, a galeria `identity-preview.html` cobre todos os estados nas duas skins e larguras e gera os screenshots do PR. |
| Q44 | Uma instalação por empresa cliente; o servidor não é multiempresa. |
| Q45 | A Mega Dmz hospeda cada cliente primeiro; a imagem fica pronta para on-premise depois. |
| Q46 | O desktop guarda vários servidores e alterna entre eles, com sessões e cookies separados. |
| Q47 | **Escolha do usuário:** sem whitelabel por empresa nesta fase; marca Mega Dmz em web, desktop e e-mails. |
| Q48 | O servidor declara a versão mínima da shell; a shell é compatível com versões anteriores do servidor dentro de uma janela definida na spec da 09. |
| Q49 | **Escolha do usuário:** nenhum domínio está definido (nem o da Mega Dmz nem os dos clientes). O domínio é parâmetro do provisionamento; a tela do desktop aceita o endereço completo, e completar a partir de um nome curto fica como configuração opcional do build, hoje vazia. |
| Q50 | **Pedido do usuário:** analisar contêineres isolados por instalação. Analisado para 500 instalações; decisão: uma VM por empresa agora, com uma unidade de instalação portável (nada assume uma instalação por host); a hospedagem densa (contêineres com Kata, orquestração, borda compartilhada e firewall `DOCKER-USER`) vira a mudança 2026-12-12-10. |
| Q51 | A 09 entrega um script de provisionamento que reaproveita o `deploy/install.sh`, com domínio, SMTP opcional e lista de IPs opcional como parâmetros, e entrega a instrução de criação do owner; descomissionamento fica para depois. |
| Q52 | O owner de cada instalação é o responsável do cliente; a Mega Dmz entra na aplicação só por convite do cliente, auditado; a operação da infraestrutura é feita pela VM. |
| Q53 | Um Caddy por VM; a borda é reavaliada (Caddy ou Traefik como ingress) na mudança 10. |
| Q54 | Imagem própria do Caddy com Coraza (OWASP CRS v4) e caddy-ratelimit, versões fixas, publicada no GHCR. WAF em bloqueio nas rotas públicas e de autenticação, só detecção na API autenticada, desligado no stream de eventos, estáticos e healthcheck. Caddy limita por IP as rotas públicas; a aplicação limita por conta. CrowdSec fica para depois. |
| Q55 | Local VM desligado por padrão na VM dedicada, ligável por cliente no provisionamento. |
| Q56 | Revisão de segurança (C2): o turno de um agente roda com a interseção entre as permissões de quem mandou a mensagem e as do bot; agentes nunca gerenciam pessoas, perfis, credenciais nem SMTP; ações administrativas pedidas a um agente são recusadas. |
| Q57 | Revisão de segurança (C3, M7): desktop só com `https:`; `REMOTE_SAFE` mínimo no modo cliente (plataforma, controles de janela, não lidas, notificações e `shellApi`), com o main recusando os IPCs de capacidades locais; domínio visível na moldura; confirmação ao adicionar servidor; nada de endereço por deep link; versão mínima de segurança da shell declarada pelo servidor; instalador assinado com Authenticode. |
| Q58 | Revisão de segurança (C4): quem tem perfil com MFA ou permissão administrativa não recupera a senha só pelo e-mail; a senha é redefinida por outro admin ou pelo `docker exec … dmzbot owner recover`. Toda recuperação encerra as sessões, avisa os admins e trava ações sensíveis por 24 h. Trocar o e-mail da conta exige reautenticação e avisa o endereço antigo. |
| Q59 | Revisão de segurança (C4): o MFA é obrigatório para todo perfil com qualquer permissão administrativa, seja qual for o nome; a configuração por perfil vale para os demais; a ADR registra o e-mail como fator fraco e TOTP como próximo passo. |
| Q60 | Revisão de segurança (A1): tokens de script com escopo próprio, subconjunto do perfil e sem permissão administrativa; validade máxima de 90 dias; criação com reautenticação e MFA, com alerta por e-mail; prefixo reconhecível; revogados quando a pessoa sai ou troca de perfil. |
| Q61 | Revisão de segurança (A2): sessões de perfis com MFA expiram depois de 14 dias sem uso e duram no máximo 30 dias, sem renovação silenciosa; os demais ficam com 30 dias renováveis até 180; ações sensíveis formam um catálogo fechado na spec. |
| Q62 | Revisão de segurança (A3): no modo servidor o servidor não sobe sem o sandbox e o `--no-sandbox` é recusado; `identity.db`, sessões, credenciais e backups ficam fora de qualquer caminho montado no sandbox, com teste; chaves de LLM só pelo broker, com orçamento por bot e por pessoa. |
| Q63 | Revisão de segurança (A4): bloqueios fixos no código para rede interna, privada e metadados, também nas URLs que o servidor busca (webhooks, MCP remoto, imagens). A política de rede dos agentes fica na aplicação, em Configurações → Segurança → "Acesso à internet dos agentes", com a permissão "gerenciar a rede dos agentes": modo Livre (padrão, com registro dos destinos) ou Só destinos permitidos; lista por bot só mais restrita; mudanças e negações na Auditoria. |
| Q64 | Revisão de segurança (A6): a ADR e o contrato declaram o acesso técnico da infraestrutura da Mega Dmz aos dados; acessos por SSH e `docker exec` registrados no host; chave sob controle do cliente fica para o futuro. |
| Q65 | Revisão de segurança (M2): backup criptografado com `age` e chave pública, com a chave privada fora da VM; cópias fora do host; o restore testado revoga as sessões restauradas. |
| Correções | Revisão de segurança, sem decisão nova, aceitas: **C1** nenhum loopback confiável no modo servidor, nem `service`; chamadas do shell dos bots por token de capacidade ligado a pessoa, bot e thread, com teste-catraca. **A5** `/hooks/*` com limite de tentativas, limite de corpo, WAF em detecção e assinatura validada em tempo constante. **A7** imagens fixadas por digest, módulos do xcaddy com checksum, cosign e SBOM verificados na VM, token do GHCR por VM, fim do `curl \| sudo sh`, Renovate e scanner de imagem. **M1** o token do owner não é impresso no log; criação pelo `docker exec`, com expiração de 1 h. **M3** auditoria em cadeia de hash, com syslog remoto opcional. **M4** nenhum GET muda estado (teste-catraca), checagem de `Sec-Fetch-Site` e cookie `Strict` se o fluxo permitir. **M5** healthcheck ajustado junto com `/api/health`. **M6** limites por pessoa de turnos, upload e conexões SSE, cota de disco e concorrência do `scrypt` limitada. **M8** desbloqueio da conta também por link de e-mail. **B1** domínio de convite comparado de forma exata. **B2** `trusted_proxies` vazio no Caddy. **B3** descritor público sem a versão do servidor. **B4** troca de SMTP exige reautenticação e vai para a auditoria. |

Dependências e serviços novos que as specs vão submeter à aprovação explícita: módulos do Caddy (Coraza, caddy-ratelimit, xcaddy), cosign, Renovate e scanner de imagem, `age` no host e o certificado Authenticode.

## Fora do escopo

- OIDC, LDAP, TOTP e passkey.
- Whitelabel por empresa.
- Cadastro aberto e mais de um perfil por pessoa.
- Servidor multiempresa.
- Remoção do servidor embutido no desktop.
- Atualização automática do desktop e dos servidores (mudança 2026-12-12-06).
- Hospedagem densa com contêineres em hosts compartilhados (mudança 2026-12-12-10).
- CrowdSec e chave de criptografia sob controle do cliente.
- Descomissionamento de clientes e instalação on-premise.
- Migração dos dados atuais do usuário para o servidor.
- Traduções das telas novas para os outros 17 idiomas.
- Definição dos domínios e da forma de validação do certificado.

## Confirmação

2026-12-12. Para a pergunta “Chegamos a um entendimento comum?”, depois do resumo completo e do resumo da rodada de segurança, o usuário respondeu: “Prossiga com as recomendações”.
