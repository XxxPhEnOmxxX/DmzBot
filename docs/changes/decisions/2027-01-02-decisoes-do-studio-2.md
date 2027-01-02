# 2027-01-02 — Decisões do Studio 2, consolidadas

O que vale hoje, já com as trocas que o usuário fez pelo caminho. A citação e o histórico de cada pergunta ficam no [grilling](../../../.superpowers/sdd/2027-01-02-01-studio-2/grilling.md); o detalhe, na especificação. Em conflito, vale a especificação aprovada.

## O que vale

| Tema | Decisão | Onde |
| --- | --- | --- |
| Mapa | Linha é permissão ou pertencimento, nunca ordem de execução. Quatro layouts automáticos, sem posição livre. O zoom só aproxima. Visões: Estrutura, Só setores, Só bots, Conexões e Recursos. Layout e visão são de cada pessoa. | 03, [spec](../../contexts/interface-e-desktop/specs/2027-01-02-studio-2-painel-visoes-e-mapa-vivo.md) |
| Formato dos nós | Bola ou quadrado de cantos arredondados, com o nome fora. Cada pessoa escolhe, para todos ou por grupo; a administração define o padrão da empresa. De fábrica: empresa e setores em quadrado, o resto em bola. | 03 |
| Painel | Um clique em qualquer nó abre o painel direito, com Conversa e Configurar. Janela grande só para tarefa longa. | 03 |
| Nós de recurso | Ferramentas, Skills, Memória, Informações, Canais e Automações. Navegador, computador remoto e as outras capacidades são itens de Ferramentas. | 03 e 04 |
| Mapa vivo | Todo movimento vem de um fato do servidor e só aparece a quem já vê o bot e o recurso. Completa, discreta ou desligada. | 03 |
| Interface única | Acabam os modos simples e avançado. O técnico fica em “Detalhes”; o limite é a permissão. Saem fixados em círculos, fixados universais e ferramentas em ícones. | 02, [spec](../../contexts/interface-e-desktop/specs/2027-01-02-studio-2-uma-interface-so.md) |
| Catálogo | “+” em cada nó. O item nasce incompleto e só funciona pronto. Bot novo só ativa depois de um teste que não mexe em sistema; quem administra a instalação dispensa, com registro. | 04, [spec](../../contexts/interface-e-desktop/specs/2027-01-02-studio-2-catalogo-e-biblioteca.md) |
| Biblioteca | Cuida dos itens da empresa, com versões, volta e arquivo. O responsável cuida dos do setor dele e cadastra MCP só por endereço remoto. | 04 |
| Aprendizagem | Automática no que o próprio bot aprendeu, com desfazer; no resto, só propõe. | 04 |
| Herança | Alcance por item, exceção por subsetor e item obrigatório, que vence bloqueio já gravado no bot. Abaixo só se reduz. Atualizar não muda acesso de ninguém. | 05, [spec](../../contexts/identidade-e-acesso/specs/2027-01-02-studio-2-heranca-personalizavel.md) |
| Pessoa | Um nó só: o bot pessoal. A ligação configura, por sentido, dúvida, aprovação, tarefa, conversa e ordem. Silêncio nunca autoriza. Só a ligação, nunca o bot, permite interromper o horário de silêncio. | 14, [spec](../../contexts/servidor-e-conversas/specs/2027-01-02-studio-2-no-humano.md) |
| Aprovação | Pela web ou pelo canal, configurável por ligação e por tipo de ação, os dois em linguagem natural e nenhum por link. Nasce na web; para quem só usa o canal, nasce nele, menos pagamento, exclusão e acesso. | 14 e 21 |
| Papéis | A administração decide o que existe, o responsável monta o setor com o liberado, o membro usa. Membro e bot pessoal não criam bots; motor, chave e segurança nunca vão ao membro. | 20, [spec](../../contexts/identidade-e-acesso/specs/2027-01-02-papeis-na-empresa.md) |
| Bot pessoal | A administração liga ao nó da pessoa subagentes, ferramentas, skills, recursos, automações e canais, com padrão por empresa e setor. O responsável age por ele com nível por tipo de ação. | 21, [spec](../../contexts/identidade-e-acesso/specs/2027-01-02-bot-pessoal-e-uso-pelo-canal.md) |
| Só canal | Web e canal, só web ou só canal, definido pela administração; e-mail opcional. Senha, chave e conta própria por link seguro de um uso, com PIN e aparelho lembrado. | 21 |
| “No UI” | A pessoa se liga a recursos do setor (consultar, contribuir, cuidar) e os usa pelo bot pessoal, com a autoridade dela. No mapa, um filtro próprio de Conexões. | 14 |
| E-mail das pessoas | Só para quem administra pessoas e para a própria; a web reconhece cada um pela chave. O bot também deixa de recebê-lo quando a pessoa por quem age não administra pessoas. | 2027-01-01-02, [spec](../../contexts/identidade-e-acesso/specs/2027-01-02-email-das-pessoas.md) |
| Operação | Engrenagem com configurações, fila do que pede ação, resultados por equipe e custo. Suplente nas automações, sem herdar autoridade. | 06, [spec](../../contexts/interface-e-desktop/specs/2027-01-02-studio-2-engrenagem-e-operacao.md) |
| Memória | Modal com grafo por bot e por setor. Bots ligam as próprias notas, medido antes de valer para todos. | 07, [spec](../../contexts/servidor-e-conversas/specs/2027-01-02-studio-2-memoria-em-grafo.md) |
| Informações | Pasta por setor: pessoas enviam, bots do setor leem. Base de documentos com busca e citação. | 09 e 18, [spec](../../contexts/servidor-e-conversas/specs/2027-01-02-studio-2-pastas-e-documentos.md) |
| Navegação | Conversas, caixa de entrada, busca e foto no topo. A barra lateral sai por último, com tudo em lugar novo. | 08, [spec](../../contexts/interface-e-desktop/specs/2027-01-02-studio-2-topo-e-retirada-da-barra.md) |

Padrões aprovados para quem entra depois: as demandas (`features.singleLine`) ligam só no site de testes, e em todos só com novo sim do usuário.

## Trocado pelo caminho

| Antes | Agora |
| --- | --- |
| Posição livre dos nós (Q8) | layouts automáticos |
| Pagamento, exclusão e acesso só na web (Q40) | configurável por ligação (Q87, Q95) |
| Aprendizagem “só propor” (Q70) | automática no que o bot aprendeu (Q82) |
| Aprovar pelo canal com código curto | linguagem natural (Q133, Q136) |
| Quem cuida do bot escolhe a IA | administração; responsável, entre as liberadas (Q107) |
| Só responsável e administração gravam na pasta (Q88) | membros contribuem, também pelo bot pessoal (Q91 a Q95) |

## Cancelado ou recusado

Não propor de novo sem pedido do usuário.

- Instruções com quatro partes sugeridas (Q66).
- Tela de trabalhos, resultado estruturado e demandas ligadas por padrão (Q71 a Q76).
- Teste de capacidade, fim do teto de 100 bots e uso de várias máquinas (Q77, Q78).
- Como nó ou linha: sala, computador como nó próprio, conta de IA e suplente.
- Limite de gasto; ranking de tempo de resposta por pessoa.
- As sugestões da análise para empresas de 2027-01-02 (“Não gostei dessas recomendações”): segundo canal obrigatório para quem só usa o canal, expediente e feriados, passagem em bloco na saída, cadastro por planilha, medição de qualidade, filtro de dados pessoais, “Ver como”, pacotes por área, boas-vindas do bot pessoal e cópia de segurança na tela.
