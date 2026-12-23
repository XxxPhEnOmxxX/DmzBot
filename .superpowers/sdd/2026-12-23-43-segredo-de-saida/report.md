# Relatório 2026-12-23-43, segredo de saída na tela do canal

[Registro](../../../docs/changes/registro/2026-12-23-43.md)

## Entregas

- [x] `CallSecret`, com `{ channel, onChanged }`
- [x] `CallSecret` montado no painel do canal
- [x] Foco do teclado à vista em todos os campos do canal
- [x] Motivos de falha da sondagem no registro do canal e, porque o registro só aparece no modo avançado, na linha do último evento

## Achado

O campo não é controlado pelo React: num campo controlado, o React escreve o valor na marcação da página, e o segredo apareceria nela enquanto a pessoa digita.

Nenhum campo de texto do canal mostrava o foco do teclado: `SETTINGS_INPUT` e `FIELD_EDGE` só mostram o anel dentro da janela de Ajustes. `field.ts` dá uma borda de verdade a todos os campos de texto do canal, e `field.test.ts` recusa um campo novo sem ela. As três listas nativas dos controles, que o CI recusava, passam a ser o `<Select>` do projeto, com rótulo obrigatório.

## Verificação

- Testes antes do código: 7 falharam. Um varre a página, os campos, o armazenamento do navegador, o endereço e o console à procura do valor.
- A lista de motivos do teste usa o tipo do servidor: um motivo novo sem texto não passa na checagem de tipos.
- Presa à origem no servidor: `poll.test.ts` (outra origem e redirecionamento), `poll-pages.test.ts` (página em outro endereço) e `event-channels.test.ts`.
- Chrome real, servidor isolado com motor falso, pela prévia com `panel=1`, no painel do canal, 17 conferências de 17, só com teclado até guardar: campo vazio, valor recusado, guardar, trocar, cancelar, ligar o canal, motivo no registro, foco à vista, outro servidor pede o segredo de novo, tela de 380 px. O valor não estava na página, no armazenamento do navegador nem, em claro, em arquivo da pasta de dados do servidor.
- As 16 conferências do quadro, da [2026-12-23-31](../../../docs/changes/registro/2026-12-23-31.md), repetidas no editor inteiro (`editor=1` na prévia): todas passam. A do passo novo virou duas, porque no editor ele abre o próprio painel e o Escape devolve o foco ao passo.
- Foco à vista em cada campo dos painéis de Origem, Decidir e Acordar, do teste de evento e do Importar, medido com toque (lista nativa) e com mouse (menu do app). Com mouse, a lista abre, escolhe e fecha só com teclado.
- Fotos em Marinho e Marfim a 1440 px e em Marfim a 380 px.

O que o bot recebe não muda.
