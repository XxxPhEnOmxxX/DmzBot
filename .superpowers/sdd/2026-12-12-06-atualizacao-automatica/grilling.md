# Grilling — atualização automática dos servidores das instalações (2026-12-25)

Pedido (registro da mudança): “Atualizar de forma automática os servidores das instalações das empresas clientes, uma por VM, sem ação manual em cada uma.”

Mudanças relacionadas: [2026-12-12-09](../../../docs/contexts/distribuicao-e-operacao/specs/2026-12-14-instalacao-por-empresa.md) (instalação por empresa, que deixou a atualização automática para esta), [2026-12-13-02](../../../docs/contexts/distribuicao-e-operacao/specs/2026-12-13-primeira-release.md) (primeira release).

O usuário aceitou todas as recomendações.

## Fatos levantados

Conferidos no código em 2026-12-25 (`main` 5e4b0b01d6). Nada foi executado.

- O atualizador da VM já existe: `deploy/update.sh` confere a assinatura da imagem (`verify_target`, linha 713), copia os dados antes, troca, espera a saúde (`wait_healthy`, 463) e volta sozinho (`roll_back`, 550). `deploy/update-runner.sh` roda isso quando o servidor deixa um pedido, respeita `"updates":"hold"` (104) e não repete a imagem que voltou (241).
- A origem está desligada: `UPDATE_SOURCE` é `none` (`shared/update-source.ts:7`), então o servidor responde “manual” (`server/update-check.ts:156`) e o botão fica sem modo (`server/server-update.ts:155`). Não há gatilho automático.
- `update.sh` troca só a imagem do servidor. O Caddy muda ao rodar o instalador de novo (`docs/deploy-vps.md:255`); `pin_image` (381) escreve só `DMZ_IMAGE`.
- O bloqueio de turnos antes de reiniciar existe (`server/restart-hold.ts`), mas só é tomado com o servidor parado de trabalho (linha 64) e vale 10 minutos (linha 6). O encerramento dá 8 segundos (`server/graceful-shutdown.ts:10`).
- Rotina que venceu com o servidor fora roda atrasada até 12 horas depois; as anteriores viram “perdidas” numa linha só (`server/routine-catch-up.ts:17`).
- A volta manual (`./update.sh --rollback`) apaga o bloqueio do executor (`deploy/update.sh:796`): hoje a versão desfeita à mão seria oferecida de novo.
- `deploy/backup.sh` roda por temporizador e não deixa estado que o servidor leia.
- O canal `stable` herdado exige `linux/arm64` (`.github/workflows/promote-stable.yml:91`, `scripts/stable-channel.mjs:69`) e recusa pré-lançamento (`scripts/stable-channel.mjs:32`), mas toda release sai como pré-lançamento (`.github/workflows/release.yml:184`).
- O identificador da instalação já existe: um UUID na pasta de dados (`server/environment.ts:48`).
- GitHub Actions está desligado (fluxo provisório do `AGENTS.md`).

## Decisões

| Q | Decisão |
| --- | --- |
| Q806 | A instalação **puxa** a versão; o fornecedor não precisa de acesso de entrada à VM do cliente. |
| Q807 | Entra sozinha por padrão, numa janela de manutenção que quem administra a instalação escolhe; há as opções “avisar e esperar o meu sim” e adiar uma versão. |
| Q808 | Dois canais, antecipado e estável; o fornecedor segura ou retira uma versão para toda a frota num lugar só. |
| Q809 | Cópia dos dados antes; se não passar na checagem de saúde, volta sozinha, avisa quem administra e não repete aquela versão. |
| Q810 | Espera os turnos: para de aceitar novos, deixa os em curso terminarem até um limite e reinicia; o que passar é interrompido e retomado; rotinas da janela rodam depois. |
| Q811 | Aviso mínimo ao fornecedor (identificador da instalação, versão, resultado da última atualização), sem conteúdo, nomes, pessoas, bots nem uso; quem administra pode desligar e a atualização segue funcionando. |
| Q812 | Spec e plano agora; execução depois das mudanças abertas e do gate completo, perto da primeira instalação de cliente. |
| Q815 | Arquivo de canal público, só com versão e assinatura; as imagens seguem privadas, com o token de cada VM. |
| Q816 | Token da VM vencendo: aviso com 30 e 7 dias a quem administra (tela e Auditoria) e ao fornecedor pelo aviso mínimo; a renovação segue manual e automatizar fica fora. |
| Q817 | A atualização troca servidor, Caddy e scripts da VM, do mesmo pacote assinado. |
| Q818 | Volta automática só na janela da checagem de saúde; depois, problema se corrige com versão nova; a volta manual continua possível, avisando que perde o que foi escrito desde a atualização. |
| Q819 | Só `amd64` por enquanto; o canal estável deixa de exigir `arm64`. |
| Q820 | O usuário publica cada versão à mão; ela entra sozinha no antecipado; após 48 h sem ele segurar e sem volta automática registrada no antecipado, é promovida ao estável. |
| Q821 | Cópia local basta para a volta; se o último backup cifrado tiver mais de 24 h ou tiver falhado, a atualização automática espera e avisa. |

Regra de desenho, das instruções do trabalho: todo prazo e número (janela, limite de espera dos turnos, 48 h, 30 e 7 dias, 24 h) nasce como ajuste com padrão.

## Fora do escopo

- Renovação automática do token (Q816).
- `arm64` (Q819), desktop, Android e iOS.
- Acesso de entrada do fornecedor à VM e qualquer painel de frota (Q806).
- Atualização automática em instalação de outro tipo que não a do `deploy/install.sh`.
- Migração reversa de dados: a volta é a cópia tirada antes (Q818).

## Confirmação

Usuário, 2026-12-25: “Todas recomendações” (Q806 a Q812 e Q815 a Q821; a Q814 deixou de existir), transmitida pelo Chefe.

As perguntas Q828 em diante, abertas pela spec e pelo plano, **não** estão cobertas por esta confirmação.
