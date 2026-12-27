# Decisões arquiteturais transversais

ADRs que valem para mais de um contexto ou para a plataforma inteira. ADRs internas de um contexto ficam em `docs/contexts/<contexto>/decisions/`.

- Nome `NNNN-kebab-case.md`, numeração sequencial, nunca reutilizada.
- Estados: `proposed`, `accepted`, `superseded` ou `rejected`. ADR aceita é imutável; a decisão posterior usa `supersedes` e a anterior recebe `superseded-by`.
- Guia de conteúdo: [`../../contexts/_templates/decision.md`](../../contexts/_templates/decision.md).
- A `0001` registra a adoção do framework de desenvolvimento, criada no bootstrap.
- A `0002`, aceita em 2026-12-11, estabelece uma branch e um pull request por mudança, com o GitHub Actions como gate.
- A `0003`, aceita em 2026-12-11, altera a `0002`: merge automático com o CI verde, Auto-fix obrigatório e `grilling` só no planejamento.
- A `0004`, aceita em 2026-12-12, altera a `0002` e complementa a `0003`: limpeza automática de branches e worktrees, autorizada por validações.
- A `0005`, aceita em 2026-12-12, cria o contexto Identidade e acesso e define a arquitetura cliente-servidor com uma instalação por empresa.
- A `0006`, aceita em 2026-12-12, altera a `0003`: o merge é do agente, autorizado pelo usuário, e não de um script.
- A [0007](0007-ipe-motion.md), aceita em 2026-12-12, define a identidade dos avatares e o motor de animação por camadas Ipê Motion.
- A `0008`, aceita em 2026-12-12, deixa a interface só com `en` e `pt-br` e substitui a decisão “Mudança 01 descartada”.
- A [0009](0009-release-manual-em-rascunho.md), aceita em 2026-12-13, monta a release por disparo manual e em rascunho e só publica a imagem do servidor com o repositório privado.
- A `0010`, aceita em 2026-12-13, complementa a `0005`: portão de permissões por tabela central, que nega toda rota sem regra, e a autorização dividida em três entregas.
- A [0011](0011-dados-por-pessoa-no-modo-servidor.md), aceita em 2026-12-13, complementa a `0005` e a `0010`: no modo servidor, a pessoa tem chave estável pelo id do `identity.db`, ninguém lê a conversa privada de outra pessoa e só quem gerencia bots libera o acesso a eles.
- A [0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md), aceita em 2026-12-14, complementa a `0010` e a `0011`: autoridade do turno pela interseção, nenhum loopback confiável, modo servidor só em Linux com caixa e broker, e política de rede dos agentes.
- A [0013](0013-openmausbot-como-referencia.md), aceita em 2026-12-14, complementa a `0001`: o OpenMausBot fica como referência, sem merge do upstream.
- A [0014](0014-modelo-da-organizacao.md), aceita em 2026-12-24, define os grupos de pessoas e de bots: acesso, responsável e alcance entre bots.
- A [0016](0016-somente-modo-servidor.md), aceita em 2026-12-14, retira o modo local: o DmzBot passa a ter só o modo servidor, e o desktop vira cliente (emendada pelo passo 6 da 2026-12-14-26: não há aplicativo de desktop, só o servidor com a interface web).
- A [0017](0017-assinaturas-pelo-broker.md), aceita em 2026-12-15, emenda a `0012` (§4 e §5.1): assinaturas e demais provedores pelo broker, com a credencial atual a cada requisição, renovada pelo servidor, e o modelo interno só pelo broker.
- A [0019](0019-main-verificada-e-juncao-por-sobreposicao.md), aceita em 2026-12-21, altera a `0002` e a `0006`: o CI roda na `main` depois de cada merge, um PR verde só junta a `main` de novo com sobreposição, e cada mudança tem um arquivo próprio no registro.
- A [0018](0018-modelo-leve-por-instancia.md), aceita em 2026-12-21, complementa a `0017` (§6): modelo leve por instância, usado só na consulta e no aviso que um bot recebe de outro, numa conversa própria, quando o bot o liga.
- A [0020](0020-canal-de-entrada.md), aceita em 2026-12-22, emenda a `0011` e complementa a `0012`: eventos de qualquer sistema, por webhook ou sondagem, entram por um canal descrito como fluxo de dados, com conversa por assunto.
- A [0021](0021-mandato-das-automacoes.md), aceita em 2026-12-24, emenda a `0012` (item 1.6, no agente pessoal) e define o mandato das automações: o que roda sozinho é autorizado antes, por classe de ação, e se acompanha fora das conversas.
- A [0022](0022-conteudo-de-fora.md), aceita em 2026-12-24, complementa a `0012`: trata o conteúdo de fora como dado: a ação de risco que ele possa provocar é decidida pelo servidor.
- A [0023](0023-ligacoes-entre-agentes.md), aceita em 2026-12-24, define a ligação entre agentes e emenda a `0011` (audiência da conversa de uma ligação) e a `0012` (autoridade de quem atende).
- A [0024](0024-provedores-por-declaracao-e-caixa-obrigatoria.md), aceita em 2026-12-24, emenda a `0017` (motor por declaração, sem modelo reserva por instância, experimentos) e a `0012` (caixa obrigatória por padrão com o servidor no ar).
- A [0025](0025-catalogo-de-recursos-e-enderecos-internos.md), aceita em 2026-12-24, complementa a `0012`, a `0014` e a `0021`: recurso da empresa só vale para o bot que o recebeu, e endereço interno é liberado por finalidade.
- A [0026](0026-link-publico-de-paginas.md), aceita em 2026-12-24, complementa a `0010`, a `0011` e a `0012`: link público só de leitura, servido pelo servidor, autorizado por uma pessoa ou pelo mandato da automação.
- A [0027](0027-quem-ve-cada-automacao.md), aceita em 2026-12-24, define quem vê o conteúdo de cada automação: completo, resumo ou nada.
- A [0029](0029-uma-instalacao-nao-fala-com-outra.md), aceita em 2026-12-25, emenda a `0023`: a rede de agentes é de uma instalação só, e o colega de outro servidor é retirado.
- A [0030](0030-aparencia-da-propria-pessoa.md), aceita em 2026-12-25, emenda a `0022`: trocar a aparência da própria pessoa não pede confirmação, salvo tema com folha de estilo própria além do fundo do chat.
- A [0031](0031-enderecos-internos-na-carga-de-dados.md), aceita em 2026-12-25, complementa a `0012` e a `0025`: a carga de dados alcança só o endereço interno liberado para dados e obedece ao acesso à internet dos agentes.
- A [0032](0032-ligacao-entre-grupos-um-sentido-e-leitura-na-tela.md), aceita em 2026-12-25, emenda a `0023`: a ligação entre os bots de dois grupos tem um sentido, e os responsáveis leem pedido e resposta na tela da ligação.
- A [0033](0033-coordenador-herda-o-chefe-e-importacao-com-confirmacao.md), aceita em 2026-12-25, emenda a `0014`: o coordenador do grupo herda os poderes do Chefe de departamento, e a importação grava contexto só com confirmação.
- A [0034](0034-linha-por-chave-e-operador-do-bot.md), aceita em 2026-12-27, emenda a `0011` e a `0020`: a memória isolada pertence à chave, não à conversa, e um bot da organização pode ter operadores, que leem e agem através das chaves com registro.
- A [0036](0036-demanda-retomada-pelo-servidor.md), proposta em 2026-12-27, emenda a `0021` (item 7.2) e complementa a `0012`, a `0014` e a `0034`: o turno que o servidor começa por uma demanda nunca abre cartão, e a demanda travada sobe ao bot de recurso do grupo.
