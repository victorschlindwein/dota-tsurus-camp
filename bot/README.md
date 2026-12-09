# tsurus-bot — Fase 0 (prova de conceito)

Serviço Go do bot de lobby do Dota 2 (Spec 09, `docs/specs/09-bot-lobby-dota2.md`). Por enquanto só existe a **PoC isolada** (`cmd/poc`): sem banco e sem site, roda no seu PC (WSL).

Fluxo da PoC (Spec 09 §12, "Fase 0"): login Steam → GC hello → `CreateLobby` (Captains Mode, senha, região Brasil, pausas ilimitadas, DotaTV 2 min, prioridade automática) → bot vai para o pool → entra no chat da sala → convida os 2 Steam IDs → loga entradas/saídas e lados → aceita `!pdg` de cada convidado (simulando 2 capitães, 1v1) → contagem de 10s no chat → `LaunchLobby` → loga o `MatchId` → espera o `MatchOutcome` → `LeaveLobby` → consulta o match id na OpenDota, no GC (`RequestMatchDetails`) e na Steam Web API (se houver chave).

Bibliotecas: `github.com/paralin/go-steam` `v0.0.0-20261127061640-11715c8eb2c6` e `github.com/paralin/go-dota2` `v0.0.0-20260922075533-6d32dc38d075`. Exigem **Go 1.26+**.

## 1. Instalar o Go no WSL (sem sudo)

```bash
curl -sSLo /tmp/go.tgz https://go.dev/dl/go1.27.5.linux-amd64.tar.gz   # ou a versão mais recente em go.dev/dl
mkdir -p ~/.local && tar -C ~/.local -xzf /tmp/go.tgz
echo 'export PATH=$HOME/.local/go/bin:$PATH' >> ~/.bashrc && source ~/.bashrc
go version
```

## 2. Configurar

```bash
cd bot
cp .env.example .env      # bot/.env e bot/.env.* são ignorados pelo git
```

Preencha no mínimo `STEAM_BOT_USERNAME`, `POC_INVITE_STEAM_IDS` (2 IDs: o 1º joga de **Radiant**/TIME-A, o 2º de **Dire**/TIME-B) e as credenciais de uma das estratégias abaixo. `OPENDOTA_API_KEY` e `STEAM_WEB_API_KEY` são opcionais (sem a chave da Steam, essa fonte é pulada).

**Importante:** não deixe a conta do bot logada no cliente Steam (nem em outro PC) durante o teste — a Steam derruba uma das sessões (`steam_logged_off` com `LoggedInElsewhere`).

## 3. Login: o que a biblioteca suporta

A versão atual do go-steam já usa o **fluxo moderno de autenticação da Steam (2023)**: troca usuário+senha por um token via `IAuthenticationService` (`BeginAuthSessionViaCredentials` → `PollAuthSessionStatus`) e faz o logon no CM com `CMsgClientLogon.access_token`. O login antigo (senha direto no CM) não existe mais na lib. Isso permite três caminhos, todos implementados na PoC:

| Estratégia | Variáveis | Como funciona | Intervenção humana |
| --- | --- | --- | --- |
| **A. Senha + TOTP** | `STEAM_BOT_PASSWORD` + `STEAM_BOT_SHARED_SECRET` | A PoC gera o código do Steam Guard (mesmo algoritmo do app) a partir do `shared_secret` e envia como `TwoFactorCode`. | Nenhuma. Mas exige o `shared_secret`, que o app oficial do celular **não mostra**; obtê-lo exige mover o autenticador para uma ferramenta como o Steam Desktop Authenticator (o que tira o Steam Guard do app do celular) ou extrair de um celular com root. |
| **B. Token reutilizável** (recomendado se o Steam Guard fica no celular) | `STEAM_BOT_REFRESH_TOKEN` (gerado por `-get-token`) | `go run ./cmd/poc -get-token` faz o login uma vez (código do app ou aprovação no celular) e grava o token em `bot/.env.token` (permissão 600, ignorado pelo git). Depois, a PoC passa o token como `AccessToken` e **não pede mais nada**. | Só ao gerar o token. A lib **não renova** o token sozinha: o log `token_info` mostra `expiresAt`/`daysLeft`; ao vencer, rode `-get-token` de novo. |
| **C. Senha + Steam Guard no terminal** (fallback) | `STEAM_BOT_PASSWORD` sem `shared_secret` | A cada execução a PoC pede no terminal o código (app ou e-mail) ou que você aprove no app do celular e aperte Enter. | Toda execução. Serve para a PoC, não para produção. |

Prioridade: se `STEAM_BOT_REFRESH_TOKEN` existir (no `.env` ou no `.env.token`), usa B; senão A (se houver `shared_secret`); senão C. Nenhum log imprime senha, shared secret, token, chaves de API ou a senha da sala.

```bash
go run ./cmd/poc -get-token     # estratégia B: gera bot/.env.token (pede o Steam Guard uma vez)
```

## 4. Rodar o teste 1v1

```bash
cd bot
go run ./cmd/poc 2>&1 | tee poc-$(date +%Y%m%d-%H%M).log
```

Roteiro (os dois jogadores de `POC_INVITE_STEAM_IDS` com o Dota aberto):

1. Esperar `lobby_created` e `lobby_invite_sent`. Aceitar o convite no Dota.
2. Jogador 1 vai para **Radiant**, jogador 2 para **Dire**. Teste também ficar no lado errado e no pool (veja `lobby_members`).
3. Quando os dois estiverem certos, o bot escreve `times prontos, aguardando o !pdg de cada capitao`.
4. Cada um digita `!pdg` no chat da sala. Teste também `!pdg` com lado errado, `!pdg` repetido, `!cancelar` durante a contagem e `!status`.
5. Contagem 10/5/3/2/1 → `LaunchLobby`. Jogar a partida até o fim (pode ser curta: um time dá `gg`/derruba o trono; para o teste de resultado vale também abandonar rápido).
6. Depois do `match_outcome`, o bot sai da sala e consulta as três fontes por até 30 min (`POC_STATS_TIMEOUT`). Pode deixar rodando.

Comandos extras só da PoC: `!forcar` (um convidado inicia a contagem ignorando lados — item 6), `!flood` (bot manda 10 mensagens seguidas — item 4).

Outros modos:

```bash
go run ./cmd/poc -lookup <MATCH_ID>   # só consulta OpenDota/GC/Steam Web API (útil horas depois)
```

**Ctrl+C** encerra limpo: se a partida não começou, o bot destrói a sala (é o líder) e sai; se já começou, só sai (nunca derruba partida em andamento). Um segundo Ctrl+C não é necessário.

## 5. O que observar nos logs (JSON, uma linha por evento)

| `msg` | Significado |
| --- | --- |
| `poc_start`, `token_info` | Estratégia de login e validade do token. |
| `steam_connected`, `steam_logged_on`, `steam_logon_failed`, `steam_guard_required` | Login Steam. |
| `gc_status`, `gc_welcome` | Sessão com o Game Coordinator do Dota. |
| `lobby_create_request`, `lobby_created`, `gc_unhandled` (`k_EMsgGCPracticeLobbyResponse` com `result`) | Criação da sala; `serverRegion` confirma a região. |
| `chat_joined`, `chat_join_event`, `chat_received`, `chat_sent` | Canal do chat (nome/tipo/id) e mensagens. |
| `lobby_invite_sent`, `invitation_created`, `lobby_members` (`INVITED`/`ABSENT`) | Convites. Qualquer `gc_unhandled` logo após um convite é candidato a sinal de falha. |
| `lobby_members` | Cada mudança de membro/lado: `OK`, `WRONG_SIDE`, `IN_LOBBY_UNASSIGNED`, `INVITED`, `ABSENT`, `STRANGER_IN_SLOT`. |
| `pdg_accepted`, `countdown_cancelled`, `lobby_launch_sent` | `!pdg` e launch. |
| `lobby_state` | Cada mudança de `state`, `gameState`, `matchId`, `matchOutcome`. |
| `match_id_seen` | Momento em que o `MatchId` apareceu (`sinceLaunch`, `state`, `gameState`). |
| `match_outcome` | Vencedor, lado real de cada convidado (`realSidesNow`). |
| `lobby_gone` | Sala sumiu do cache (se antes do outcome, responde o item 2). |
| `stats_attempt`, `stats_result`, `stats_gave_up` | Cada fonte, tentativa e tempo decorrido (`elapsed`) até achar a partida, com vencedor/kills/duração. |
| `steam_disconnected`, `gc_welcome` (`reconnected: true`, `offlineFor`), `lobby_after_reconnect` | Queda e reconexão (item 9). |
| `proc_stats` (a cada 1 min) | Memória (`heapAllocMiB`, `sysMiB`, `maxRssMiB`) e CPU acumulada. |

## 6. Checklist da Fase 0 (preencher e devolver ao Orquestrador)

Traga o **arquivo de log** completo (não contém segredos) e as respostas:

1. **Login automático:** qual estratégia funcionou (A, B ou C)? Conseguiu o `shared_secret`? Com o token (B), a execução seguinte entrou sem pedir nada? Qual `expiresAt`/`daysLeft` do `token_info`?
2. Depois do launch, o bot (no pool) continuou recebendo `lobby_state` com `gameState`, `matchId` e `matchOutcome` até o fim? Ou veio `lobby_gone` antes do `match_outcome`?
3. Após a escolha de lado dentro do jogo, `match_outcome.realSidesNow` / `lobby_members` refletem o **lado real**? Em que `state`/`gameState` e quanto tempo após o launch saiu o `match_id_seen`?
4. Nome/tipo/id do canal (`chat_joined`) e se o canal veio sozinho (`chat_join_event` com `gcInitiated: true`). A contagem 10/5/3/2/1 apareceu inteira no chat? Com `!flood`, quantas das 10 mensagens apareceram?
5. Partida de sala privada aparece na OpenDota? No GC? Na Steam Web API? Após quanto tempo (`stats_result.elapsed`)? Os dados trazem `radiantScore`/`direScore`, `durationSec` e `radiantWin`? `accountId` dos jogadores vem preenchido?
6. `LaunchLobby` com times incompletos funcionou (o 1v1 já é incompleto; teste também `!forcar` com só um jogador na sala)?
7. Convide (opcional) um Steam ID inexistente/offline: o que aparece (`invitation_created.userOffline`, `gc_unhandled`, o ID some de `pendingInvites`)?
8. Região: a sala apareceu como **Brasil** no cliente com `serverRegion: 10`? Se não, qual valor funcionou (`BOT_DEFAULT_SERVER_REGION`)?
9. Consumo (`proc_stats`: `maxRssMiB`, CPU) e reconexão: derrube a rede do PC por ~30s com a sala aberta. Quanto tempo até `steam_disconnected`? Reconectou (`gc_welcome` com `reconnected: true`)? A sala continuava no cache (`lobby_after_reconnect.stillInCache`) e o chat voltou?

## 7. Desenvolvimento

```bash
go vet ./... && go test ./... && go build ./...
```

Os arquivos `bot/**` ficam fora do ESLint, do Prettier e do deploy da Vercel (`.vercelignore`).
