# Foto da pessoa no modo servidor (2026-12-17-12)

Plano para aprovação. Causas lidas no código; nada testado.

## Hoje no modo local

- Em Ajustes, a pessoa escolhe, recorta e remove a foto (`src/components/ProfileSettings.tsx:55,70`), com limites de tipo e tamanho (`:26-40`).
- A foto aparece no menu da pessoa (`src/components/SidebarProfileMenu.tsx:674`) e nas próprias mensagens no mural da sala (`src/components/room-feed/RoomFeedView.tsx:72`).

## O que falta no servidor

- A tela mostra só nome, e-mail e "Sobre você" (`ProfileSettings.tsx:164`).
- O armazenamento por pessoa já aceita `avatarUrl` (`server/host/cloud-team-host.ts:148`), mas o membro não chega a ele: `PUT /api/config` com perfil pede `server.manage` (`server/config-permissions.ts:25`, `server/routes/config.ts:171`) e `PUT /api/me` aceita só `aboutMe` (`server/routes/me.ts`). A correção que o inventário propõe não basta.
- A limpeza de anexos guarda a foto dos bots e a do perfil do servidor, não a das pessoas (`server/index.ts:11632,11644`).

## Solução

1. `PUT /api/me` aceita `aboutMe` e `avatarUrl` (só `botAvatarUrlSchema` ou vazio). Nome e e-mail seguem recusados.
2. `GET /api/me` devolve `avatarUrl`.
3. A limpeza de anexos passa a guardar as fotos das pessoas.
4. `AccountProfileFields` ganha o mesmo componente de foto (`ProfilePhoto`), gravando por `saveTeamProfile`.

## Quem vê o quê

- Só a própria pessoa vê a foto, como no modo local. As outras continuam vendo as iniciais; `/api/team/people/:id/picture` segue desligada.
- Cada um grava só a própria foto: a rota age sobre a sessão.
- O anexo é lido por quem tem o identificador, como qualquer anexo hoje; o identificador só vai ao dono.

## Arquivos

- `server/routes/me.ts`, `server/host/cloud-team-host.ts` (devolver as fotos guardadas).
- `server/index.ts` (só a ligação nas duas linhas da limpeza).
- `src/components/ProfileSettings.tsx`, `src/lib/own-profile.ts`.
- Textos: reusa `settings.profile.avatar.*`; sem chave nova prevista.

## Testes (arquivos novos, duas pessoas)

- vermelho: membro sem permissão administrativa grava a foto e a relê;
- a segunda pessoa não a recebe em `/api/me`, `/api/config` nem nos quadros ao vivo;
- não há como gravar a foto de outra; `name` e `email` no corpo são recusados;
- endereço fora do formato de anexo é recusado;
- a limpeza de anexos não apaga a foto de quem a usa.

## Dependências

- 17-05 (conta no desktop e nome) e 16-10 (nome no perfil) tocam a mesma tela e `me.ts`: combinar com a exec-conta.
- 13-11, 13-12, 14-28, 16-15: nenhuma.

## Riscos

- Arquivo que não é imagem com extensão aceita: o envio de imagem já confere o tipo no servidor (`server/routes/threads.ts:402`).
- Foto antiga trocada fica como anexo solto, como no modo local.

## Tamanho

P.

## Perguntas

Nenhuma. Mostrar a foto a colegas seria função nova, fora da paridade.
