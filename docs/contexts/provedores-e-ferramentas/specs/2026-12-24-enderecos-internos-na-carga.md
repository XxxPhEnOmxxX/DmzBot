# Spec — Liberar endereços internos para a carga de dados (2026-12-23-06)

> Decisões aprovadas em 2026-12-24 ([grilling](../../../../.superpowers/sdd/2026-12-23-06-enderecos-internos-na-carga/grilling.md), Q742 a Q747). Esta spec e o [plano](../plans/2026-12-24-enderecos-internos-na-carga.md) foram aprovados pelo usuário em 2026-12-24 (“Aprovo as cinco”).

## Confirmado pelo usuário (2026-12-24)

> **Um agente que atende um pedido vindo de outro agente por ligação (2026-12-13-14) não alcança endereço interno.** A liberação vale para a instalação inteira, e quem pede pela ligação pode não ter direito a esses dados. Regra proposta por este documento, fora das Q742 a Q747, e aprovada junto com a spec.

## Objetivo e experiência

Plugar o motor num negócio quase sempre é ler um banco ou um serviço que só existe na rede dele. Fechar tudo prenderia o DmzBot a fontes públicas; deixar aberto entrega a rede do cliente a quem conversa com um bot. A regra: **fechado por padrão, e o administrador libera endereços exatos**.

O fechamento (Q742) é uma correção à parte. Esta mudança é a liberação.

### Com uma pessoa presente

Ana, do financeiro, pede ao agente: "carregue as vendas do banco da empresa". O agente recusa e diz que o endereço é interno, que um administrador pode liberá-lo e onde. Se Ana é administradora, o agente mostra no próprio chat o controle da tela, com o endereço preenchido, e ela clica em "Liberar". Ela pede de novo e os dados carregam.

### Sem ninguém olhando

Uma rotina carrega toda manhã os pedidos de um sistema interno já liberado, e roda. Se alguém retirar o endereço, ou o nome passar a apontar para outro IP, a carga é recusada, o agente segue com o que dá, a recusa fica no acompanhamento da automação e o responsável é avisado. Nenhum cartão fica esperando, e automação nenhuma libera endereço.

## Escopo

**Incluído:** finalidade "Dados" em "Endereços internos liberados"; a carga por URL e por banco usa essa lista; a carga pública obedece à política de rede e registra o destino; o agente oferece o controle no chat; o script de rotina alcança o endereço público do próprio servidor.

**Fora:** cadastro de fonte com credencial guardada (2026-12-13-12; hoje a senha do banco passa pela conversa); faixa de rede ou curinga; exceção no shell da caixa; fechar os endereços (correção).

**Dependências:**

- A correção da 2026-12-23-06 (guarda da carga) na `main`.
- 2026-12-24-26, que hoje recusa o script de rotina também no endereço público do próprio servidor.
- 2026-12-13-12: também cria finalidades nesta lista (`mcp`, para servidor MCP, e `poll`, para sondagem de canal; a desta mudança é `data`). **É uma tela e uma lista.** Quem entregar primeiro generaliza o que é comum (ver Design); a outra só acrescenta a sua finalidade.
- 2026-12-14-28: o registro da recusa em automação usa o acompanhamento dela; a política "Acesso à internet dos agentes" na tela é dela.
- 2026-12-13-13: dados carregados já contam como conteúdo de fora, e a carga por endereço é "saída de dados".
- 2026-12-13-11: nenhuma. A liberação é da instalação, não de um grupo.

## Design

- **A lista.** Cada entrada é um endereço exato (tipo, host, porta) com os IPs gravados ao salvar, como as outras. A finalidade "Dados" aceita endereços `http`, `https`, `postgres` e `mysql`. Uma entrada de "Dados" não vale para navegador nem apps, e o contrário.
- **Portas.** As portas de banco continuam proibidas nas outras finalidades e passam a ser permitidas só em "Dados". Seguem proibidos em qualquer caso: metadados de nuvem, link-local, faixas reservadas, a rede privada de outros clientes do Fly, as portas do próprio DmzBot, Docker e a administração do Caddy.
- **Parte comum com a 13-12:** a regra de porta por finalidade, e a tela montada a partir da lista de finalidades em vez de dois blocos fixos.
- **Quais bots.** Todos os que têm ferramentas de dados (Q744). A lista de rede do próprio bot, quando existe, também vale na carga e só restringe.
- **Em toda carga.** A lista é lida na hora. A conexão vai só a um IP gravado; redirecionamento é conferido de novo.
- **Carga pública (Q746).** Obedece ao modo "Só destinos permitidos" e à lista do bot, e aparece em "Destinos alcançados". Um endereço liberado em "Dados" dispensa estar na lista da política, como já acontece com o navegador.
- **Regra deste documento, aprovada pelo usuário:** **um turno que atende um pedido vindo por ligação entre agentes (2026-12-13-14) não alcança endereço interno.** A lista é da instalação inteira, e quem pede pela ligação pode não ter direito a esses dados. A ligação não tem hoje como liberar uma fonte; se o usuário quiser, isso vira um item do que se libera na ligação, na mudança das ligações.
- **Script de rotina (Q747).** Além dos endereços públicos, alcança a origem exata de `DMZ_PUBLIC_URL` (tipo, nome e porta), e nada mais da própria máquina. Sem `DMZ_PUBLIC_URL`, nada muda. A lista "Dados" não vale para o script.

## Interfaces e UX

- **Tela:** um bloco "Fontes de dados" em "Endereços internos liberados", com exemplo de endereço de banco e o aviso de que todo bot com ferramentas de dados alcança o que estiver ali. Em `en` e `pt-br`, dois temas, 1440 e 390 px. Só `agents.network` vê e muda.
- **Endereço sem senha:** a entrada nunca guarda usuário nem senha; se vierem no texto, é recusada.
- **Agente:** a ferramenta de ajustes (`app_settings`) ganha o cartão dos endereços liberados, preenchido com o que a carga tentou; quem clica é a pessoa, com a permissão dela. Nenhuma ferramenta nova; o acréscimo na descrição é de um item curto, com os bytes a medir na entrega.
- **Recusa:** diz que o endereço é interno e quem pode liberar, sem revelar o que há na rede.

## Segurança e operação

- Cada inclusão, troca e retirada vai para a Auditoria, como hoje, com a finalidade.
- Turno sem pessoa não libera, não troca e não retira.
- Liberar um banco deixa quem conversa com qualquer bot, e tenha uma credencial válida dele, carregar o que ela permite. A recomendação na tela é usar um usuário de banco só de leitura.
- Falha ao ler a lista ou a política: recusa.
- **A provar antes de codar (L0):** como prender a conexão do DuckDB ao IP conferido em Postgres, MySQL e HTTP. Sem essa prova, não há garantia contra o nome que muda de IP entre a conferência e a conexão. A prova precisa das extensões do DuckDB, cuja instalação pede autorização do usuário.

## Verificação e mudança

Critérios de aceite: sem entrada, a carga interna é recusada; com entrada, carrega; porta de banco é aceita só em "Dados"; nome que passa a resolver para outro IP é recusado; a entrada de "Dados" não abre o navegador; bot com lista própria que não inclui o destino é recusado; carga pública no modo restrito é recusada e, permitida, aparece em "Destinos alcançados"; automação recusada registra e avisa; script de rotina alcança a origem pública e nenhuma outra porta da máquina.

**Documentos:** emenda da [ADR 0012](../../../architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) (itens 5.5 e 5.6: finalidade "Dados" e portas de banco nela), `context.md` de Provedores e ferramentas e de Identidade e acesso, e a documentação de auto-hospedagem. Sem migração.
