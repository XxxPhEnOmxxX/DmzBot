# 2026-12-25 — Goal: terminar as mudanças abertas

Base: as [decisões de 24 a 25/12](2026-12-25-decisoes-de-24-a-25-12.md) e a [ordem e dependências](2026-12-25-ordem-e-dependencias.md). *Citações:* “A unica mudança que não vou querer executar é da atualização automática”, “A restantes vou querer executar todas” e “Todas recomendações” (2026-12-25).

## Escopo

As 13 mudanças: 2026-12-13-10, 13-11, 13-12, 13-13, 13-14, 14-27, 14-28, 21-03, 22-08, 23-06 e 24-32, mais duas abertas em 25/12: a 2026-12-25-04 (retirada do colega de outro servidor, Q867 e Q869) e a 2026-12-25-05 (correção da ponte da caixa). A 2026-12-12-06 fica fora (descartada).

## Primeiros passos

1. Rodar a suíte inteira uma vez sobre a `main`, para saber o que está de fato vermelho, e consertar o que não for de ambiente.
2. Juntar as emendas de plano que faltarem. Nenhuma fatia nova da 2026-12-13-13, nem das que dependem dela, começa antes de a emenda dela estar na `main`; as outras frentes seguem.

## Fim (Q829)

- Todas em `entregue`, salvo o que depender da prova E1, que fica como “aguarda a prova do usuário” (Q871, Q874).
- Ledger e relatório onde o `AGENTS.md` exige, inclusive os da 2026-12-22-07, já entregue sem eles.
- Gate completo rodado.
- Então parar.

## O que o Chefe aprova (Q830) e o que volta ao usuário

- O Chefe aprova o desenho de cada fatia e as emendas de plano que só detalham o que a spec já diz, e pode usar subagentes.
- Volta ao usuário, como pergunta numerada, o que mudar a spec, criar funcionalidade nova ou contrariar decisão dele.

## Sins antecipados

- **Q831, retirada dos departamentos (13-11 F9):** vale só depois que as fatias anteriores estiverem na `main` e um teste provar cada item que o departamento fazia.
- **Q832, retirada da entrada pessoal e do modelo local embutido (14-27 F13):** vale só depois que as fatias do broker que os substituem estiverem na `main`.
- **Q834, ligar a limpeza das camadas (22-08):** o padrão passa a ligado no código e a chave fica para desligar; vale quando os textos de confirmação estiverem prontos, no mesmo PR.

## O que segue pedindo o sim na hora

- Qualquer remoção, exclusão de dados, conta ou provedor real, dependência ou download fora do que está escrito aqui e nas decisões.
- A prova E1 (plano ChatGPT, conta do Codex): quem roda é o usuário.

## Provas no ambiente funcional de testes (Q872 a Q875)

*Citações:* “As provas contra o real pode fazer sem problemas no ambiente funciona de testes com a conta claude” e “Todas recomendações e não tem limite para os testes e pode fazer oque quiser” (2026-12-25).

- O Chefe roda as provas com provedor real no ambiente funcional de testes, com o login do Claude que já está lá: a E2 e a da 2026-12-24-32. Os testes lá não têm limite.
- A atualização desse ambiente, os testes e as validações nele são do Chefe e não dependem do usuário, inclusive a atualização final depois do gate completo. *Citação:* “Eu quero que a atualização e testes e validações do ambiente funcional não dependam de mim” (2026-12-25).
- O Chefe faz backup antes de cada atualização e nunca apaga dados antigos: se a versão nova recusar a pasta de dados, ela é guardada de lado, o ambiente sobe com pasta nova e o fato é relatado.
- Depois do gate completo, o Chefe atualiza o ambiente, valida nele cada mudança entregue e relata o que viu, o que falhou e o que não deu para validar.
- Segredo nunca é lido, copiado, mostrado nem gravado: isto é regra de segurança, não limite de teste.

## Regras de qualidade

*Citação:* “regras de qualidade deve ser com base ao contrato do fluxo de desenvolvimento do projeto e documentos do plano” (2026-12-25).

As regras são as do contrato do projeto e as dos planos; este arquivo não cria regra própria. Onde divergir do contrato, vale o contrato.

- **Contrato ([`AGENTS.md`](../../../AGENTS.md)):** as seções “Trilhas”, “Fluxo provisório de desenvolvimento” (verificação local e focada, merge, gate completo), “Verificação”, “Execução e verificação”, “Arquitetura”, “Segredos”, “Git” e “Frontend”.
- **Planos:** a spec e o plano de cada mudança, com as emendas de 25/12: as restrições, os testes que falham antes, o critério de aceite e as dependências de cada fatia.
- **Ordem:** a [tabela de ordem e dependências](2026-12-25-ordem-e-dependencias.md).

## Parada

O goal para e pergunta quando:

- uma emenda ou fatia pedir decisão nova;
- as duas provas, E1 e E2, falharem;
- o gate completo falhar por causa que não é de ambiente.
