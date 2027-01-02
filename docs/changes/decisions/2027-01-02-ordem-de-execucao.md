# 2027-01-02 — Ordem de execução do roadmap

O usuário mandou começar a execução do [roadmap](2027-01-02-roadmap-de-execucao.md) e mudou três pontos de como ela se faz. Onde este arquivo difere do roadmap ("Como executar") e da [passagem](2027-01-02-passagem-para-a-execucao.md), vale este.

**Citação** (2027-01-02): “Vamos prosseguir com a execução do roadmap eu quero que nessa execução seja feita passo a passo com o gate completo somente no final do roadmap durante a execução você vai utilizar executores opus 5.6 medium e toda vez que um executor finalizar oque foi delegado a ele você arquive a sessão permitindo que o executor compacte a sessão uma só vez. você é responsável por delegar e orquestrar as tarefas e revisar as execuções e interegagir e tirar dúvidas e aprovações comigo”.

**Escopo e validade:** as fases 3 a 8 do roadmap; expira com o gate completo do fim dele.

## O que vale

- **Quem executa:** a sessão orquestradora delega cada entrega a uma executora, revisa o que volta, faz push, pull request e merge, e leva dúvidas e aprovações ao usuário. Ela não escreve o código das fases.
- **Passo a passo:** na ordem das entregas do roadmap, um passo por vez.
- **Executoras:** Opus 5.6, esforço médio, no lugar de Sonnet 5.6 Medium. Cada uma compacta o contexto no máximo uma vez e é arquivada quando termina o que recebeu.
- **Gate completo:** um só, no fim do roadmap, no lugar de um por fase. Até lá, cada entrega entra na `main` com a verificação local e focada do [fluxo provisório](../../../AGENTS.md#fluxo-provisório-de-desenvolvimento) e a revisão da orquestradora. O repositório fica privado até esse gate.

## Consequência

O `AGENTS.md` exige o gate inteiro antes de atualizar o ambiente funcional. Sem gate por fase, o site de testes não é trocado ao fim de cada fase: fica na versão atual até o gate final, salvo nova ordem do usuário. Ficam para essa troca o caso da resposta aos dois canais ([16](../registro/2027-01-02-16.md)) e a ligação das demandas no site de testes.

O resto da passagem segue valendo: o que volta ao usuário, as provas com o Claude real na verba, o cuidado com a branch de prova do site e os comandos do gate.
