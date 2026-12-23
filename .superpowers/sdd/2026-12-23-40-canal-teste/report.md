# Relatório 2026-12-23-40, teste de evento na tela do canal

[Registro](../../../docs/changes/registro/2026-12-23-40.md)

## Entregas

- [x] Teste de um evento e aviso de rascunho não guardado
- [x] Importar e exportar, sobre as rotas `/file` da [2026-12-23-32](../../../docs/changes/registro/2026-12-23-32.md)

## Achado

Desde a 2026-12-23-16, gravar um canal ligado ou observando pode voltar com o que faltaria a ele. O rascunho dizia só que não salvou. Agora `save()` entrega a lista, `{ is: "lacks", lacks }`, para o editor mostrar.

O editor, montado sobre o quadro, mostrou mais dois, corrigidos aqui:

- o primeiro passo de um canal novo, e um passo criado perto da borda, ficavam em parte fora da vista. O passo escolhido agora fica inteiro à vista, também quando o painel abre;
- “Destinos” mostrava o nome interno da vaga. Agora mostra o bot ou o departamento, quando o editor diz quem é (`SlotNames`).

## Verificação

- Testes antes do código: 13 falharam. Os do nome do assunto e do valor de cada regra vieram depois das fotos e também falharam antes.
- O teste da tela roda contra o simulador do servidor, e o do rascunho confere que o pedido vai só a `/test`, com as mudanças não salvas.
- Chrome real, servidor isolado com motor falso, canal ligado com bot na vaga, pela prévia com `test=1`, 23 conferências de 23: só com teclado, colar, testar, somar um evento, escolher o resultado e abrir o passo em que parou. Depois disso, bots, conversas, registro e canal eram os mesmos no servidor, e nenhum valor do evento estava no log dele nem no armazenamento do navegador.
- Fotos em Marinho e Marfim a 1440 px e em Marinho a 380 px.

Importar e exportar:

- Testes antes do código: 9 falharam; mais 1 depois das fotos, pelos textos de arquivo que não é fluxo e de fluxo com o mesmo nome.
- Chrome real, 12 conferências de 12, só com teclado fora a escolha do arquivo: aviso antes de baixar, arquivo baixado sem bot nem id do canal, texto inteiro antes de criar, nada gravado antes do sim nem ao cancelar, canal criado desligado e sem bots, outro fluxo e quem sai, texto longo na tela de 380 px, atualização gravada.

O que o bot recebe não muda.
