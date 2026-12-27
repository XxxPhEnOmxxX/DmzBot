# 2026-12-27 — Varredura de lacunas e grilling das decisões

## Origem

Pedido do usuário em 2026-12-27: “Preciso que analise o projeto atual em busca de lacunas. Dispare sub agents sonnet 5.6. Diversos para analisar o front e o back end e o QA para analisar as regras de negocio do sistema”. Onze analistas leram a `main` 60c3eecc25 (PR #748), só leitura, sem executar nada. Depois: “Agora revise todos esses achados e os problemas de fato confirmado e coerentes vamos mapear quais mudanças devem ser abertas” e “Vamos seguir um fluxo grilling para tomar essas decisões”.

A revisão conferiu os achados por leitura do código, um a um. Nenhum foi reproduzido em execução: cada mudança começa pelo teste que falha.

## Citação

Às três rodadas do grilling (Q1 a Q12, Q13 a Q22 e Q23 a Q27), o usuário respondeu, a cada uma: “Todas recomendações” (2026-12-27). Vale a recomendação escrita em cada pergunta abaixo.

## Decisões de produto

- **Q1 — bot pausado que recebe evento de fora.** O servidor recusa com 409, como a API do bot; não guarda nada, quem envia reenvia. [2026-12-27-33](../registro/2026-12-27-33.md).
- **Q2 — pergunta feita por bot sem ninguém na conversa.** Vence, a execução termina como falha e o responsável é avisado; o bot não segue com um palpite. [2026-12-27-34](../registro/2026-12-27-34.md).
- **Q3 — mandato por grupo.** Implementado, como feature. Agente de fora continua sem mandato por ora, e o sistema recusa o que não sabe honrar. [2026-12-27-38](../registro/2026-12-27-38.md).
- **Q4 — link de redefinição de senha.** Só aparece para o admin quando o envio do e-mail falha, como nos convites. [2026-12-27-35](../registro/2026-12-27-35.md).
- **Q5 — tetos de gasto que já existem.** Ficam como estão, desligados de fábrica; só se corrige a documentação que ainda os promete. [2026-12-27-28](../registro/2026-12-27-28.md).
- **Q6 — ligação quando quem a concedeu sai.** Quem gerencia bots é avisado e pode assumi-la; o processo continua parando até alguém assumir. [2026-12-27-37](../registro/2026-12-27-37.md).
- **Q7 — rotina de conversa privada de quem saiu.** Um gestor pode assumi-la, vendo as instruções e não o histórico; ela passa a escrever numa conversa nova de quem assumiu. [2026-12-27-40](../registro/2026-12-27-40.md).
- **Q8 — bot que foi para um setor.** Deixa de ter dono pessoal e fica com o responsável do setor e com quem gerencia bots; revê a ADR 0011, como feature. [2026-12-27-39](../registro/2026-12-27-39.md).
- **Q9 — “sempre permitir” em bot compartilhado.** Só quem pode editar o bot concede; quem só conversa aprova uma vez, na própria conversa. [2026-12-27-36](../registro/2026-12-27-36.md).
- **Q10 — visão da rede de agentes na web.** Registrada como feature, executada depois das correções, com grilling próprio do desenho. [2026-12-27-41](../registro/2026-12-27-41.md).
- **Q13 — prazo da pergunta sem pessoa.** Uma hora.
- **Q14 — quem é avisado quando algo para.** O responsável pela automação; sem ele, ou com ele desativado, quem gerencia bots. Pelo sino e pela caixa de entrada que já existem, sem canal novo. Vale para a pergunta vencida, a ligação pausada e o backup que falhou.
- **Q15 — canal de eventos com bot pausado.** O lote destinado a um bot único espera a retomada, como já espera o destinado a um grupo.
- **Q16 — alcance do mandato por grupo.** Vale para todo bot que estiver no grupo na hora do pedido, também os que entrarem depois; subgrupo precisa ser autorizado pelo nome.
- **Q17 — quem pode assumir.** Quem gerencia bots e o responsável do grupo onde o bot está. Quem assume vira o responsável e dá mandato novo; o antigo não é herdado.
- **Q18 — bot de setor, os detalhes.** As conversas privadas do criador com o bot continuam só dele; edita o responsável do setor e quem gerencia bots; se o bot sair do setor, quem o tirou escolhe o novo dono.
- **Q23 — fuso da rotina diária.** Guarda o fuso de quem a criou e roda nele; como acrescenta campo ao contrato da agenda, é feature. [2026-12-27-07](../registro/2026-12-27-07.md).
- **Q24 — eventos de app sem produtor.** O bot e a tela param de oferecer enquanto não houver produtor; o código fica. [2026-12-27-12](../registro/2026-12-27-12.md).
- **Q25 — chave da API do bot de quem saiu.** Pausa e avisa, até alguém assumir; não é apagada. [2026-12-27-02](../registro/2026-12-27-02.md).

## Decisões de ordem e de execução

- **Q11 — o que entra.** As 31 mudanças da tabela da revisão, com as trilhas propostas, todas `aberta`; primeiro as de gravidade alta, na ordem da tabela.
- **Q12 — os dez achados não provados.** Uma mudança só de prova, com um teste para cada; o que falhar vira correção própria. [2026-12-27-32](../registro/2026-12-27-32.md).
- **Q19 — delegação.** Correções e ajustes desta lista rodam no nível `delegado`: o agente aprova o plano curto, executa e reporta ao entregar. Features e a remoção esperam o “sim” do usuário no plano de cada uma. **Escopo:** as mudanças 2026-12-27-01 a 2026-12-27-41 e as correções que nascerem da 2026-12-27-32. **Validade:** até a última delas ser entregue ou descartada.
- **Q20 — quem executa e com que verificação.** Executoras Sonnet 5.6 em paralelo, uma por mudança em worktree próprio, com testes focados e checks estáticos por mudança; um gate completo no fim da fila, antes de atualizar o ambiente funcional, disparado só a pedido do usuário.
- **Q21 — a pasta local desatualizada.** `/root/DmzBot` está atrás da `main` e tem dois commits locais de documentação nunca enviados; fica como está. O trabalho acontece em worktrees criados da `main` atual.
- **Q22 — ordem geral.** O registro; depois, em paralelo, as correções altas e a mudança de prova; depois as médias e baixas; por último as features, cada uma com o seu grilling.
- **Q26 — forma do registro.** Um pull request só de documentação, com um arquivo por mudança e este arquivo.
- **Q27 — entendimento fechado.** Sem decisão em aberto; segue-se o registro e, com ele na `main`, as correções altas e a prova.

## Mudanças registradas

| Id | Trilha | Contexto | Gravidade | Título |
| --- | --- | --- | --- | --- |
| [2026-12-27-01](../registro/2026-12-27-01.md) | correção | Provedores e ferramentas | alta | motor Pi fora do mandato |
| [2026-12-27-02](../registro/2026-12-27-02.md) | ajuste | Identidade e acesso | alta | chave da API do bot de quem saiu |
| [2026-12-27-03](../registro/2026-12-27-03.md) | correção | Servidor e conversas | alta | limite de idas e voltas por pedido de origem |
| [2026-12-27-04](../registro/2026-12-27-04.md) | correção | Servidor e conversas | alta | arquivos de controle ilegíveis falham calados |
| [2026-12-27-05](../registro/2026-12-27-05.md) | correção | Identidade e acesso | alta | token de script sobrevive à resposta a incidente |
| [2026-12-27-06](../registro/2026-12-27-06.md) | correção | Servidor e conversas | alta | rotina cortada por reinício não repete ação para fora |
| [2026-12-27-07](../registro/2026-12-27-07.md) | feature | Servidor e conversas | alta | rotina diária no fuso de quem criou |
| [2026-12-27-08](../registro/2026-12-27-08.md) | correção | Distribuição e operação | alta | backup avisa a falha e copia os dados dos bots em repouso |
| [2026-12-27-09](../registro/2026-12-27-09.md) | correção | Interface e desktop | alta | tela de acesso do bot considera “todos” |
| [2026-12-27-10](../registro/2026-12-27-10.md) | correção | Interface e desktop | alta | falha de leitura não aparece como vazio |
| [2026-12-27-11](../registro/2026-12-27-11.md) | correção | Interface e desktop | alta | ações otimistas desfazem e avisam na falha |
| [2026-12-27-12](../registro/2026-12-27-12.md) | ajuste | Servidor e conversas | média | eventos de app deixam de ser oferecidos sem produtor |
| [2026-12-27-13](../registro/2026-12-27-13.md) | correção | Identidade e acesso | média | excluir ou desligar automação exige autoridade |
| [2026-12-27-14](../registro/2026-12-27-14.md) | correção | Identidade e acesso | média | cofre, logins e setup do bot entram na auditoria |
| [2026-12-27-15](../registro/2026-12-27-15.md) | correção | Identidade e acesso | média | exclusão de bot olha todos os dependentes |
| [2026-12-27-16](../registro/2026-12-27-16.md) | correção | Identidade e acesso | média | grupo não fica sem responsável em silêncio |
| [2026-12-27-17](../registro/2026-12-27-17.md) | correção | Servidor e conversas | média | erro 500 é registrado e não devolve texto interno |
| [2026-12-27-18](../registro/2026-12-27-18.md) | ajuste | Servidor e conversas | média | limites nas filas, no histórico e nos recibos |
| [2026-12-27-19](../registro/2026-12-27-19.md) | correção | Provedores e ferramentas | média | uso de turno Claude interrompido conta inteiro |
| [2026-12-27-20](../registro/2026-12-27-20.md) | ajuste | Provedores e ferramentas | média | chamadas do decisor entram no registro de uso |
| [2026-12-27-21](../registro/2026-12-27-21.md) | ajuste | Servidor e conversas | média | check-back em cadeia tem limite |
| [2026-12-27-22](../registro/2026-12-27-22.md) | ajuste | Distribuição e operação | média | contêiner: logs, reinício, log do Caddy e restore |
| [2026-12-27-23](../registro/2026-12-27-23.md) | ajuste | Interface e desktop | média | erros do servidor no idioma da pessoa |
| [2026-12-27-24](../registro/2026-12-27-24.md) | correção | Interface e desktop | média | textos fixos em inglês no editor de automação e no navegador |
| [2026-12-27-25](../registro/2026-12-27-25.md) | ajuste | Interface e desktop | média | confirmação em ações sobre pessoas e credenciais |
| [2026-12-27-26](../registro/2026-12-27-26.md) | correção | Interface e desktop | média | foco de teclado preso nas janelas |
| [2026-12-27-27](../registro/2026-12-27-27.md) | ajuste | Interface e desktop | média | disco cheio aparece em Armazenamento |
| [2026-12-27-28](../registro/2026-12-27-28.md) | correção | plataforma | média | documentação alinhada ao que o código faz |
| [2026-12-27-29](../registro/2026-12-27-29.md) | ajuste | Interface e desktop | baixa | polimento das telas vazias e de erro |
| [2026-12-27-30](../registro/2026-12-27-30.md) | correção | Provedores e ferramentas | baixa | `own_apps` como nome reservado de MCP |
| [2026-12-27-31](../registro/2026-12-27-31.md) | remoção | Interface e desktop | baixa | restos de Cloud e rotas sem consumidor |
| [2026-12-27-32](../registro/2026-12-27-32.md) | correção | plataforma | a provar | prova dos dez achados não confirmados |
| [2026-12-27-33](../registro/2026-12-27-33.md) | ajuste | Servidor e conversas | alta | bot pausado recusa o evento de fora |
| [2026-12-27-34](../registro/2026-12-27-34.md) | ajuste | Provedores e ferramentas | alta | pergunta sem pessoa na conversa vence |
| [2026-12-27-35](../registro/2026-12-27-35.md) | ajuste | Identidade e acesso | média | link de redefinição só aparece ao admin se o e-mail falhar |
| [2026-12-27-36](../registro/2026-12-27-36.md) | ajuste | Identidade e acesso | média | “sempre permitir” em bot compartilhado é de quem edita |
| [2026-12-27-37](../registro/2026-12-27-37.md) | ajuste | Servidor e conversas | média | ligação pausada avisa e pode ser assumida |
| [2026-12-27-38](../registro/2026-12-27-38.md) | feature | Servidor e conversas | média | mandato por grupo |
| [2026-12-27-39](../registro/2026-12-27-39.md) | feature | Identidade e acesso | média | bot de setor sem dono pessoal |
| [2026-12-27-40](../registro/2026-12-27-40.md) | feature | Identidade e acesso | média | assumir a rotina de conversa privada de quem saiu |
| [2026-12-27-41](../registro/2026-12-27-41.md) | feature | Interface e desktop | média | visão da rede de agentes na web |

As features são cinco: 07, 38, 39, 40 e 41. A 31 é a remoção. A 02, que a tabela da revisão trazia como correção, ficou `ajuste` porque ganha o “assumir” (Q25); a 07 ficou `feature` (Q23); a 37 volta ao usuário se pedir rota ou contrato novo.

## Achados descartados na revisão

- **Tabela com 38 mudanças `aberta`:** o [`README.md`](../README.md) diz que a tabela é histórico e que o arquivo de cada mudança prevalece; `node scripts/changes.mjs` não listava nenhuma aberta.
- **Nenhuma tela confere `routines.create`:** falso; `RoutinesSection.tsx` e `NewBotDialog.tsx` conferem.
- **Leitura inicial dos gatilhos de app falha uma vez:** sem efeito enquanto não houver produtor; ver a 2026-12-27-12.
- **Mandato sem validade:** a ADR 0021 não exige.
- **Link público de quem saiu continua no ar:** decisão já registrada na [2026-12-21-03](../registro/2026-12-21-03.md).
- **Cota única de anexos e cópia externa do backup opcional:** escolhas de desenho.
- **Sentinel sem consumidor no app:** `docs/sentinel.md` já o descreve como etapa futura.
- **Prazos de sessão frente ao ASVS:** o código segue a spec; só o checklist marca “atende” errado, e isso está na 2026-12-27-28.

## Segunda rodada

Nove perguntas feitas durante a execução, sobre o que as executoras levantaram. Resposta do usuário, literal: “Q4 como assim agente de fora ? Restante as recomendações”. Valem as recomendações de Q1 a Q3 e de Q5 a Q9; a Q4 ficou sem decisão, aguardando o esclarecimento.

- **Q1 (08, parte b):** um comando novo no servidor gera a cópia consistente dos DuckDB, e o backup passa a usá-lo.
- **Q2:** a [2026-12-27-13](../registro/2026-12-27-13.md) é descartada; pausar e apagar automação alheia que a pessoa enxerga já está decidido na ADR 0027.
- **Q3:** as [48](../registro/2026-12-27-48.md), [49](../registro/2026-12-27-49.md), [51](../registro/2026-12-27-51.md) e [52](../registro/2026-12-27-52.md) entram como correção no nível delegado.
- **Q4:** a [50](../registro/2026-12-27-50.md) fica como feature (respondida depois; ver abaixo).
- **Q5:** os desvios da [02](../registro/2026-12-27-02.md) ficam como entregues: o aviso vai a gestores e ao autor ativo; assume quem tem `webhooks.create` e edita o bot; a pausa se desfaz se o autor recupera o acesso.
- **Q6:** o convite passa a mostrar o link ao admin só quando o e-mail falha: [2026-12-27-53](../registro/2026-12-27-53.md).
- **Q7:** o turno aberto por check-back passa a contar como turno sem pessoa: [2026-12-27-54](../registro/2026-12-27-54.md), começando pelo teste que reproduz.
- **Q8:** apagar um bot encerra as ligações e o tira dos destinos de canais: [2026-12-27-55](../registro/2026-12-27-55.md).
- **Q9:** a auditoria do setup de bot da [14](../registro/2026-12-27-14.md) fica como entregue: registra quem quer que mude, inclusive o dono.

Perguntas seguintes da mesma rodada, feitas conforme as executoras voltaram. Resposta do usuário, literal: “Todas recomendações”.

- **Q4 (refeita, com a explicação de “agente de fora”):** o limite de idas e voltas para agente de fora ([50](../registro/2026-12-27-50.md)) fica na fila das features, com plano e sim antes de qualquer código.
- **Q10:** a [25](../registro/2026-12-27-25.md) abre exceção ao “No new asks” do `DESIGN.md` só para as três ações que não se desfazem com outro clique: cancelar convite, revogar token e pedir senha nova. Desligar pessoa e desconectar continuam num clique.
- **Q11:** a [54](../registro/2026-12-27-54.md) é descartada, porque a ADR 0021, item 7.2, já decide que o retorno marcado por pessoa é pedido dela; o mandato próprio do check-back entra como feature, a [56](../registro/2026-12-27-56.md).

## Features e remoção

- **41, visão da rede de agentes:** spec e plano aprovados. Resposta literal às perguntas P1 a P7: “Todas recomendações”.
- **50, limite de idas e voltas para agente de fora:** descartada. Resposta literal às perguntas P1 a P3 do plano: “Não quero essa funcionalidade de agente de fora”. Ver a [50](../registro/2026-12-27-50.md).
- **07, 31, 38, 39, 40, 41 e 56:** descartadas. Resposta literal, depois da lista das sete mudanças ainda não entregues: “Descarte todas essas mudanças abertas” (2026-12-27). A 41 já tinha o plano aprovado e estava em execução; foi interrompida sem nada entrar na `main`.
- **Direção de produto (2026-12-27):** “Não vai existir agente de ia de fora, não vamos ter nenhum tipo de api externa que irá interagir diretamente com os bots hoje a unica forma de uma ferramenta interagir com os bots será por meio dos canais”. A retirada do que já existe (agente de fora, API do bot e o que mais o usuário confirmar) ainda não tem mudança registrada nem alcance decidido.

## Achados da execução

Tudo o que as executoras anotaram fora do escopo, nos registros e nos pull requests #749 a #801. A: resolvido por outra mudança; B: descartado, com o motivo; C: defeito ou brecha, mudança nova; D: pede decisão do usuário. As trilhas das mudanças novas são propostas.

| Achado | Origem | Destino |
| --- | --- | --- |
| Pi: computador montado agia sem passar pelo mandato. | 01 | A: resolvido na [49](../registro/2026-12-27-49.md) |
| Pi: confirmação de MCP próprio julgada como ação nativa. | 01 | A: resolvido na [49](../registro/2026-12-27-49.md) |
| O sim do mandato dado depois do prazo do motor não alcança a chamada e o turno é interrompido. | 01, 49 | D: [74](../registro/2026-12-27-74.md) |
| A pausa da chave da API se desfaz sozinha se o autor recupera o acesso, e outro editor do bot pode assumir. | 02 | B: descartado, o usuário aceitou o desvio (Q5 da segunda rodada). |
| Chave da API sem autor registrado não pausa. | 02 | B: descartado, só nasce fora de sessão de pessoa e não há instalação antiga. |
| O limite de idas e voltas não acumula para agente de fora, e se um objetivo de grupo vale como um pedido só. | 03 | B: descartado, o usuário não quer a funcionalidade de agente de fora ([50](../registro/2026-12-27-50.md), PR #801). |
| O contador de idas e voltas fica em memória; passos de objetivo e retornos próprios contam à parte. | 03 | B: descartado, é o desenho anotado; o check-back ganhou limite próprio na 21. |
| Retomar todos depois de um arquivo de pausa ilegível perde as pausas por nome, e o arquivo não é relido com o servidor no ar. | 04 | B: descartado, limite aceito: a cópia guarda as pausas e o caso exige arquivo corrompido. |
| Reexecução de rotina após falha que não é reinício não conferia ações para fora. | 06 | A: resolvido na [51](../registro/2026-12-27-51.md) |
| Frase de rotina cortada por reinício fica em inglês. | 06 | C: [76](../registro/2026-12-27-76.md) |
| Consulta longa é cancelada, tabelas temporárias se perdem e banco criado durante o backup entra cru. | 08 | B: descartado, limites da cópia consistente, anotados no registro. |
| Instalação já feita precisa rodar o instalador de novo para o aviso de backup. | 08 | B: descartado, não há instalação em produção. |
| Backup, socket, `OnFailure=` e rotação de log não foram provados em host com Docker e systemd. | 08, 22 | B: descartado, é verificação, não defeito achado; cabe à atualização do ambiente de testes e ao gate do fim da fila (Q20). |
| Aviso de backup falho não vai para a caixa de entrada, como a Q14 pede. | 08 | D: [73](../registro/2026-12-27-73.md) |
| O trecho que descarta a escolha “Quem pode usar” no novo bot não tem caminho até ele. | 09 | C: acrescentado à [31](../registro/2026-12-27-31.md) |
| Falha de leitura de webhooks, agentes externos e calendário ainda cai em vazio. | 10 | C: [66](../registro/2026-12-27-66.md) |
| Cartão sem `requestId` em sala não envia resposta. | 11 | C: [76](../registro/2026-12-27-76.md) |
| Se só a gravação do cartão falha, ele fica respondido; `/read` segue silencioso. | 11 | B: descartado, reabrir mandaria a resposta duas vezes, e leitura confirmada não é ação da pessoa. |
| Automações de evento de app já criadas continuam listadas e o código fica. | 12 | B: descartado, decisão Q24. |
| Biblioteca de skills, memória de grupo e da equipe, login pelo cartão e mudanças pelo bot não deixam auditoria. | 14 | C: [63](../registro/2026-12-27-63.md) |
| Setup de bot da equipe é auditado para quem quer que mude, inclusive o dono. | 14 | B: descartado, aceito pelo usuário (Q9 da segunda rodada). |
| Segredo com id de outro computador aparece como criado mesmo quando substitui. | 14 | C: [63](../registro/2026-12-27-63.md) |
| Ligações e destinos de canal ficam apontando para bot apagado. | 15 | A: resolvido na [55](../registro/2026-12-27-55.md) |
| O id do bot apagado fica na lista de segredos do cofre, em check-backs pendentes e no registro de runtime externo da configuração. | 55 (PR #800) | B: descartado, são referências a um bot que não existe mais; o check-back falha ao vencer e nada dá acesso a outro bot. |
| Coordenação segura o dono sempre, e canal com destino num grupo inteiro não segura o bot. | 15 | B: descartado, escolha de desenho anotada: o grupo segue com os outros bots. |
| Linhas órfãs antigas e revisões antigas de canal guardam o id do bot apagado. | 15, 55 | B: descartado, não há instalação em produção, e o destino volta apenas como desligado. |
| Grupo com bots e outros membros pode ficar sem responsável; a recusa não olha os grupos acima. | 16 | B: descartado, regra decidida (Q769, ADR 0014), e o caso agora é avisado. |
| Mover ou criar bot em grupo exige só alguém na lista de responsáveis. | 16 | B: descartado, o aviso de órfãos cobre o grupo sem responsável ativo. |
| Manipuladores de erro próprios e erros sem `status` não foram auditados. | 17 | C: [64](../registro/2026-12-27-64.md) |
| Recibos de comando nunca são apagados. | 18 | D: [70](../registro/2026-12-27-70.md) |
| Abrir bot ou trocar de conversa entrega o histórico inteiro. | 18 | D: [71](../registro/2026-12-27-71.md) |
| Uso no `result` de uma interrupção provado só com o Claude falso. | 19 | C: [68](../registro/2026-12-27-68.md) |
| Turno cortado fica sem custo quando o CLI não informa um. | 19 | B: descartado, sem dado do fornecedor não há custo a gravar. |
| Chamada de decisor que falha ou estoura o prazo não gera linha; fornecedor sem tokens fica sem preço. | 20 | B: descartado, sem resposta não há contagem a registrar. |
| No roteamento de sala o custo vai ao bot padrão, e cada chamada conta como turno nos totais. | 20 | B: descartado, o bot ainda não foi escolhido na hora da chamada; é a forma de registro que já existia. |
| O turno de check-back herda a origem de pessoa e o mandato não decide. | 21 | A: decidido pela ADR 0021, item 7.2 ([54](../registro/2026-12-27-54.md) descartada); o mandato próprio é a [56](../registro/2026-12-27-56.md) |
| Após reinício no meio de um check-back, a cadeia conta do zero. | 21 | B: descartado, limite anotado: exige reinício repetido dentro do turno. |
| Cadeias por `wait_until` não foram examinadas. | 21 | C: [62](../registro/2026-12-27-62.md) |
| A mensagem do WAF pode gravar o endereço com o segredo. | 22 | C: [65](../registro/2026-12-27-65.md) |
| Contêiner `unhealthy` não é reiniciado. | 22 | D: [72](../registro/2026-12-27-72.md) |
| O log do Caddy perdeu o User-Agent. | 22 | B: descartado, custo aceito para não gravar o segredo do cabeçalho. |
| Muitas recusas do servidor seguem sem chave de tradução. | 23 | C: [76](../registro/2026-12-27-76.md) |
| Diagnóstico do navegador em inglês e nenhum guarda contra texto fixo na web. | 24 | C: [76](../registro/2026-12-27-76.md) |
| Bloco do disco lê uma vez ao abrir e não repete o usado. | 27 | B: descartado, escolha de desenho: as duas leituras contam blocos de forma diferente. |
| Aviso de disco cheio aparecia a qualquer membro. | 27 | A: resolvido na [52](../registro/2026-12-27-52.md) |
| Documentos sem linha apontada não foram conferidos frase a frase; ASVS 4.2.1 espera reavaliação. | 28 | B: descartado, conferência ampla sem defeito apontado; a linha segue como parcial, que é o lado seguro. |
| Não se sabe como `oneOwner` conta convidado para a chave que age como o dono. | 28 | B: descartado, conferido aqui por leitura: `sharedMembership()` devolve sempre `true`, então essa chave nunca fica disponível; o resto morto foi à 31. |
| Outros botões usam a cor antiga. | 29 | C: [76](../registro/2026-12-27-76.md) |
| No Claude, `.mcp.json` com nome de ponte não montada seria aceito pelo nome. | 30 | C: [59](../registro/2026-12-27-59.md) |
| Override de mandato de `own_apps` valeria para a ferramenta homônima de um servidor do usuário. | 30 | B: descartado, o nome reservado impede a homonímia. |
| `docs/self-hosting.md` descreve errado o endereço que conta no limite de entrada. | 32 | C: [69](../registro/2026-12-27-69.md) |
| Seis defeitos provados: turno de automação não interrompido, watchdog sem uso, webhook duplicado, arquivar em execução, painel lateral e cookie antigo. | 32 | A: resolvidos nas [42](../registro/2026-12-27-42.md), [43](../registro/2026-12-27-43.md), [44](../registro/2026-12-27-44.md), [45](../registro/2026-12-27-45.md), [46](../registro/2026-12-27-46.md), [47](../registro/2026-12-27-47.md) |
| Fila de sala na pausa e turno digitado na desativação não foram exercitados. | 32 | B: descartado, lacuna de teste sem defeito apontado. |
| O webhook que só posta continua aceito com o bot pausado. | 33 | B: descartado, não abre turno e nada se perde (Q1). |
| Execução de canal com turno anterior, largada pela pausa, conta como falha. | 33 | C: [67](../registro/2026-12-27-67.md) |
| Rotina de período menor que uma hora substitui a pergunta sem aviso. | 34 | D: [75](../registro/2026-12-27-75.md) |
| “Run now” conta como turno sem pessoa; falha igual não avisa de novo; a linha `NEEDS INPUT` não tem prazo. | 34 | B: descartado, segue as regras que o mandato e as falhas de rotina já tinham. |
| Convite devolvia o link sempre. | 35 | A: resolvido na [53](../registro/2026-12-27-53.md) |
| Envio que falhe depois de 10 s conta como enviado, sem nova tentativa, e quem gerencia o servidor alcança os e-mails pelo SMTP. | 35, 53 | B: descartado, limites aceitos da espera da fila de e-mail e da própria administração do servidor. |
| A tela de regras de comando aparece a quem não edita o bot. | 36 | C: [76](../registro/2026-12-27-76.md) |
| Ampliar uma ligação pausada mantém o que o anterior liberou. | 37 | C: [58](../registro/2026-12-27-58.md) |
| O responsável do grupo que não gerencia bots pode assumir a ligação, mas não é avisado; a de agente pessoal ninguém assume. | 37 | B: descartado, a Q14 define quem é avisado, e só o dono concede o próprio agente. |
| A auditoria de ligação pausada usa o texto das automações. | 37 | C: [76](../registro/2026-12-27-76.md) |
| Turno de sala de webhook, chamada da API do bot e agente externo não são interrompidos na perda de autoridade. | 42 | C: [57](../registro/2026-12-27-57.md) |
| Turno de sala parado pelo watchdog fora do registro de uso. | 43 | C: [68](../registro/2026-12-27-68.md) |
| `server/webhooks.ts` acima da catraca de tamanho. | 43, 45, 47 | A: resolvido na [44](../registro/2026-12-27-44.md) |
| Webhook sem chave de idempotência, ou mensagem apagada ou antiga, posta de novo. | 44 | B: descartado, sem chave não há como reconhecer a entrega; a janela é a mesma do recibo de execução. |
| A CLI que arquiva passa a receber 409, sem teste próprio. | 45 | B: descartado, é a mesma rota e a mesma recusa já testadas. |
| Sobras do nome antigo do cookie. | 47 | C: acrescentado à [31](../registro/2026-12-27-31.md) |
| Pi: a documentação promete confirmação do computador em turno com pessoa, e a pergunta de MCP próprio vai sem argumentos. | 49 | C: [61](../registro/2026-12-27-61.md) |
| A nova tentativa de tópico de colega não confere ações para fora. | 51 | C: [60](../registro/2026-12-27-60.md) |
| O e2e do “sempre permitir” fora do escopo de testes da web quebrava o `ci-scope`. | 36 (PR #772) | A: resolvido no PR #792 |
| Dois testes do `update-runner` falham sem a mudança da 22 (reproduzido). | 22 (PR #783) | C: [77](../registro/2026-12-27-77.md) |

> Depois desta varredura o usuário descartou a 31 (“Descarte todas essas mudanças abertas”, 2026-12-27). Os itens que a tabela mandou para a 31 ficam descartados com ela: são sobras de código morto, sem efeito no uso.
