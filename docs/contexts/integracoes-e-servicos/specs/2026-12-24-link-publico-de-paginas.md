# Spec — link público de páginas (2026-12-21-03)

Mudança [2026-12-21-03](../../../changes/registro/2026-12-21-03.md). Decisões: [grilling](../../../../.superpowers/sdd/2026-12-21-03-link-publico/grilling.md) e [ADR 0026](../../../architecture/decisions/0026-link-publico-de-paginas.md) (aceita; complementa a [ADR 0021](../../../architecture/decisions/0021-mandato-das-automacoes.md)). **Aprovada** pelo usuário em 2026-12-24 (“Aprovo as cinco”).

> **Três detalhes que não estavam nas perguntas**, aprovados com a spec em 2026-12-24.
>
> 1. **Desligar a chave tira todos os links do ar na hora**, sem apagar; religar devolve os que não venceram.
> 2. **Se quem autorizou perde a permissão ou é desativado**, o link fica no ar, na última versão, e **para de atualizar**.
> 3. **Só a dona muda o link**; quem administra o servidor só o tira do ar.

## Objetivo e experiência

Um agente produz uma página (relatório, status, proposta, catálogo, instruções), e alguém sem conta no DmzBot a abre por um link do próprio servidor, só para ler. Quem autoriza é uma pessoa, na hora, ou o mandato dado antes a uma automação.

**Com uma pessoa presente.** A Ana, administradora, pede: “monta o resumo do projeto e me dá um link para o cliente”. O bot publica a página para ela e pede o link público. Aparece um cartão: título, lista dos arquivos, “qualquer pessoa com o link vê”, validade (30 dias marcados) e “atualizar sozinho quando mudar” (desmarcado). A Ana abre a página, confere e confirma; o cartão passa a mostrar o link. Na semana seguinte o bot corrige um número: a página dela muda na hora, mas o cliente continua vendo a versão aprovada até ela confirmar de novo.

**Sem ninguém olhando.** O Marcos cria uma rotina que atualiza a cada hora um painel de status. Ao ligar, no mandato, marca “publicar e atualizar a página pública: pasta `status/`, sem validade”. A rotina publica na primeira execução e atualiza no mesmo link nas seguintes. Se ela tentar tornar pública outra pasta, o servidor recusa, registra e avisa o Marcos na tela de Automações; o resto da execução segue.

## Regras

### Quem vê e o quê

1. O link público é `/p/<endereço impossível de adivinhar>/`. Quem o tem lê; não há senha.
2. O visitante vê a **última versão autorizada**. A página não envia formulário, não usa sessão de ninguém, não chama ferramenta nem lê dado do bot, e pede aos buscadores para não indexar.
3. O link “só para você” continua como é: só a pessoa que publicou.

### Quem liga

1. **Chave da organização**, desligada de fábrica, ligada por quem tem “Gerenciar o servidor”.
2. **Quem torna pública**: a dona da página, com “Publicar páginas e apps” (`publish.create`; de fábrica, Dono e Administrador), confirmando num cartão. O bot só pede, mesmo em acesso total. Pelo botão Compartilhar da tela, a própria confirmação da pessoa vale.
3. Turno sem pessoa e sem permissão no mandato não publica.
4. Pedido que chega por ligação entre agentes não publica nem amplia link público.

### Automação

1. A permissão é por página (bot e pasta ou arquivo), com validade escolhida ao ligar. Marcar “Enviar e pagar” sozinho não basta.
2. Só a dá quem pode marcar classes no mandato e tem “Publicar páginas e apps”. Pela conversa, o agente propõe e a pessoa confirma num cartão. Automação não amplia.
3. Fora da permissão: recusa, registro e aviso; com “esperar aprovação”, o pedido fica em Automações com os arquivos da versão a publicar.
4. A permissão cobre o que a automação gravar naquela pasta, **inclusive o que ela copiar de texto lido de fora**. Quem liga deve saber disso; a tela diz.
5. A regra do bot “Perguntar sempre” para envios continua valendo por cima do mandato.
6. Se outra pessoa assumir a automação, o mandato e a página são novos: o link antigo fica congelado na lista.

### Vida do link

| Ação | Efeito | Pede confirmação? |
| --- | --- | --- |
| Atualizar a versão pública | O mesmo endereço passa a mostrar a nova versão | Sim, salvo “ao vivo” aprovado ou mandato |
| Ligar “ao vivo” num link já público | Passa a mudar sozinho | Sim |
| Aumentar a validade ou renovar | O mesmo endereço vale mais | Sim |
| Reduzir a validade | Vale na hora | Não |
| Trocar link | O endereço antigo morre; nasce outro | Não |
| Tirar o link público | O endereço morre; a página da pessoa fica | Não |
| Despublicar a página ou apagar o bot | O endereço morre | Não |

**"Ao vivo" e automação (Q837, 2026-12-25).** A versão pública só é renovada por publicação feita num turno com pessoa, pela própria pessoa na tela, ou por automação cujo mandato inclua publicar aquela página. Rotina sem isso atualiza só a página interna, e o link fica na última cópia autorizada. A regravação da pasta "ao vivo", sem turno identificável, não renova o link, mesmo quando a mudança vem de conversa da própria pessoa (Q852). Em conversa marcada por conteúdo de fora, vale a [ADR 0022](../../../architecture/decisions/0022-conteudo-de-fora.md).

A validade conta da autorização: atualização automática não a renova. Vencido, o endereço responde “não encontrado” e a automação não recria o link sozinha.

### Lista central

Quem tem “Gerenciar o servidor” vê todos os links públicos: título, bot, quem autorizou, validade, visitas e última visita. Pode abrir o link e tirá-lo do ar; não ganha acesso à página privada da pessoa nem muda o link de outra forma.

## Pelo agente

A web serve para ver e configurar; **publicar, atualizar e despublicar também funcionam pedindo ao agente**, com a autoridade de quem pediu (ADR 0012). `publish_page` publica e atualiza, e aceita `public` e a validade (o resultado é o cartão, ou a recusa com o motivo); `unpublish_page` despublica; uma ferramenta curta, `page_links`, lista os links, tira o link do ar, troca o endereço, muda a validade e liga ou desliga a chave. O que amplia (ligar a chave, aumentar a validade) passa por cartão. As descrições são curtas, carregadas sob demanda, com os bytes medidos na entrega.

## Registro e acompanhamento

- **Auditoria:** link criado, atualizado, trocado, validade mudada, tirado, vencido; chave ligada ou desligada. Com quem, bot e página; nunca o endereço nem o conteúdo.
- **Visitas:** contagem e última data por link. Sem IP.
- **Automações:** publicações, recusas e pendências aparecem na tela da 2026-12-14-28.

## Limites e riscos

- 5 MB, 200 arquivos, uma republicação por minuto.
- O link pode ser repassado por quem o recebe.
- Uma página enganosa escrita por um bot induzido apareceria no endereço da empresa; a defesa é a confirmação com os arquivos à vista e, na automação, a permissão de uma página só.
- O servidor não procura segredo nem dado pessoal no conteúdo (só recusa a pasta de segredos e redige o título). O cartão lista os arquivos.
- A página só carrega arquivos dela mesma e não envia formulário; um link clicado pelo visitante ainda pode levá-lo para outro site.

## Escopo

**Entra:** o acima, em tela e ferramenta. **Não entra:** formulário, senha, convite por e-mail, domínio separado, mudança em `publish_app` ou Netlify. A retirada do código do serviço externo foi autorizada depois (Q800) e feita em fatia própria.

**Depende de:** 2026-12-24-27 na `main`. A parte de automação depende da 2026-12-14-28 (mandato e tela) e da 2026-12-13-13 (classificação e portas). Grupos (2026-12-13-11) não é dependência.

## Interfaces e UX

Cartão da página (estados: só para você, aguardando confirmação, público até tal data, vencido, chave desligada), botão Compartilhar, tela de apps publicados (lista central) e configurações do servidor (chave). Larga e estreita, Midnight e Daylight, textos em `en` e `pt-br`, confirmação acessível por teclado.

## Verificação e mudança

Teste primeiro por fatia e prova em servidor isolado com motor falso. Critérios de aceite:

1. Com a chave desligada, nada público é criado nem servido.
2. Sem confirmação nem permissão de mandato, nenhum caminho (ferramenta, rota interna, tela, repasse, acesso total) cria ou atualiza um link.
3. O visitante sem sessão lê a versão autorizada e nada além dela.
4. Vencido, trocado, tirado, despublicado ou bot apagado respondem “não encontrado”.
5. A automação com permissão publica e atualiza só aquela página.
6. Auditoria sem token, endereço ou conteúdo.

Sem migração. Na entrega: `context.md` de Integrações e de Identidade, ADR 0026 aceita.
