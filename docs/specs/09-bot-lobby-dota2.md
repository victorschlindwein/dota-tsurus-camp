# Spec 09 — Bot Worker de Lobby do Dota 2 (Agendamento, Sala Automática, `!pdg`, W.O. e Resultado Automático)

> Número reservado pela Spec 05b ("futuro Bot Worker de Lobby") e pela Spec 10. Reaproveita `isPlayerReadyForBotLobby` e o estado lógico **`BOT_READY` / `STEAM_PENDING`** definidos na Spec 05b §2.3 e §3.4. As decisões do usuário estão registradas em §14.

## 1. Objetivo e Escopo

Quando os confrontos estão definidos, o administrador agenda **data e horário** de cada partida (série Md1/Md2/Md3/Md5) e pode ativar o **bot de sala**. Para cada jogo da série:

1. **10 minutos antes** do horário **de cada jogo** (configurável por campeonato), ou na hora em que o admin clicar **"Criar sala agora"**, um bot Steam cria uma **lobby privada do Dota 2 em Captains Mode, com senha,** e convida os 10 jogadores dos dois times. Cada jogo da série tem horário próprio: o jogo 1 sempre tem data/hora; os seguintes acontecem **logo após o anterior** (padrão) ou numa **data/hora específica** (ex.: uma Md3 com um jogo por dia, §7).
2. Quando os 10 estão nos **lados certos**, o bot escreve no chat da sala: `times prontos, aguardando o !pdg de cada capitao`.
3. Quando os **dois capitães** digitam `!pdg`, o bot faz uma **contagem de 10 segundos** no chat e chama `LaunchLobby`.
4. A partir daí moeda/prioridade de escolha, lado e picks acontecem **dentro do jogo**. O bot não controla nada dentro da partida.
5. No fim, o bot obtém o **match id**, consulta os dados (OpenDota como fonte principal; GC `RequestMatchDetails` e Steam Web API como alternativas) e o site atualiza **vencedor, kills por time, duração, placar da série e chaveamento**. Se a série não acabou, o próximo jogo segue o modo dele: sala na hora ("logo após o anterior") ou no seu horário próprio. Jogos que deixam de ser necessários (ex.: Md3 decidida em 2–0) são cancelados.
6. **W.O. automático por jogo:** 10 minutos após o horário do jogo (ou após a criação da sala, se ela nascer depois do horário), se só um time estiver completo na sala, o bot dá W.O. **daquele jogo** ao time presente (§8.1).

**Regra de negócio:** jogadores **não** fazem login com Steam. O admin cadastra a Steam de todos (`players.steam_id64` / `steam_account_id32`, Spec 05b). **Steam vinculada é obrigatória para o bot**: ao agendar, a tela avisa quais jogadores dos dois times estão em `STEAM_PENDING` (não `BOT_READY`), e o bot **não cria a sala** enquanto algum dos 10 estiver pendente.

**Fora de escopo do MVP:** controlar draft/picks dentro do Dota; ligas/tickets; GSI; **substitutos** (o admin troca o jogador no time antes do jogo, se precisar); **estatísticas por jogador** (fase 2 — a tabela já é criada).

---

## 2. Arquitetura Geral

```
┌──────────────────────── Vercel (Next.js) ─────────────────────────┐
│ Admin agenda partida ──► matches.scheduled_at / bot_enabled        │
│                          match_games (1 linha por jogo possível)   │
│ Admin comandos ────────► match_game_commands (CANCEL, REINVITE…)   │
│ POST /api/internal/bot/game-sync ◄── notificação do bot (HTTPS)    │
│   └─ aplica resultado/W.O. na série (lógica TS existente)          │
│   └─ ativa o jogo N+1 (logo após, ou no horário próprio dele)      │
│   └─ grava tournament_events + publica Redis (SSE existente)       │
└──────────────────────────────▲────────────────────────────────────┘
                               │ lê/escreve tabelas do bot (SQL direto)
                        ┌──────┴───────┐
                        │ Neon Postgres│
                        └──────▲───────┘
                               │ pgx (conexão direta, não pooled)
┌──────────── Railway (container Docker a partir de bot/) ──────────┐
│ tsurus-bot (Go + paralin/go-dota2)                                 │
│  scheduler (poll) → lease da conta → máquina de estados da lobby   │
│  Steam CM + Dota GC (conexão persistente)                          │
│  stats worker (OpenDota → GC → Steam Web API, backoff)             │
└────────────────────────────────────────────────────────────────────┘
```

### 2.1 Por que um serviço separado em Go

- Vercel Functions não mantêm conexão persistente com Steam CM / Dota GC (a lobby e o chat dependem de um socket vivo por dezenas de minutos).
- `github.com/paralin/go-dota2` (MIT, ativa) expõe exatamente as operações necessárias (`CreateLobby`, `InviteLobbyMember`, `KickLobbyMember`, `KickLobbyMemberFromTeam`, `JoinLobbyTeam`, `LaunchLobby`, `DestroyLobby`, `AbandonLobby`, `LeaveLobby`, `JoinChatChannel`, `SendChannelMessage`, evento `events.ChatMessage`, cache `cso.Lobby` → `CSODOTALobby`).
- Binário estático pequeno (~64–128 MB RAM em uso), fácil de empacotar em container.

### 2.2 Onde o código mora e como fica fora do build do Next

Pasta **`bot/` no mesmo repositório**, com `go.mod` próprio (módulo `tsurus-bot`):

```
bot/
  go.mod / go.sum
  Dockerfile                    # multi-stage: golang:1.x → distroless/static
  .env.example                  # nomes das variáveis, sem valores
  cmd/tsurus-bot/main.go        # serviço
  cmd/poc/main.go               # Fase 0 (prova de conceito isolada)
  internal/config/              # leitura/validação de env vars
  internal/steamclient/         # login, Steam Guard, reconexão, GC hello
  internal/lobby/               # máquina de estados, checagem de lados, comandos de chat, W.O.
  internal/store/               # SQL (pgx v5) — único pacote que fala com o banco
  internal/scheduler/           # poll de jogos, lease da conta, heartbeat
  internal/stats/               # OpenDota, GC RequestMatchDetails, Steam Web API
  internal/sitesync/            # cliente do POST /api/internal/bot/game-sync
  internal/health/              # HTTP /healthz e /readyz
```

Isolamento do toolchain Node (tarefa T0, feita pelo Orquestrador):

- `eslint.config.mjs`: adicionar `"bot/**"` em `globalIgnores`.
- `.prettierignore`: adicionar `bot/`.
- `.vercelignore` (novo): `bot/` — o deploy do site não sobe o código Go.
- `.gitignore`: `bot/.env`, `bot/.env.*` (exceto `.env.example`) — credenciais da Fase 0 no PC do usuário nunca entram no git.
- `tsconfig.json`: nenhum `.ts` em `bot/`, nada a mudar. `npm test` já usa o glob `src/features/**`.
- `lint-staged`: a regra `"*": "prettier --check --ignore-unknown"` passa a ignorar `bot/` pelo `.prettierignore`. Go é validado por `go vet` + `go test` (local ou CI do bot).
- Fronteiras de agentes: `bot/**` não pertence a nenhum agente hoje. Opções: criar o agente `bot-engineer` ou liberar `bot/**` para o `backend-engineer` em `.claude/hooks/enforce-agent-paths.sh` (decisão do Orquestrador, T0).

### 2.3 Banco direto vs API — decisão

O bot **lê e escreve direto no Neon** nas tabelas **do próprio bot** (§3.4). Ele **não** escreve em `matches`, `teams`, `players`, `tournaments` nem `tournament_events`. Para tudo que envolve regra de domínio ou tempo real, o bot chama **um único endpoint interno** do site (`POST /api/internal/bot/game-sync`, §6.1). Justificativa:

1. **Regra do placar e do chaveamento existe só em TypeScript** (`validateMatchScore`, `applyPlayoffMatchMutation`, `computeGroupStandings`, cascata de playoffs com `confirmCascade`). Reimplementar em Go duplicaria a lógica e divergiria.
2. **Eventos SSE têm invariantes** que o bot quebraria facilmente: `recordTournamentEventInTx` calcula `seq = max+1` (índice único `uq_tournament_events_seq`), incrementa `tournaments.version` e `draft_sessions.event_seq`, e o SSE (`/api/tournaments/[slug]/events`) faz poll de `latest_seq` **no Redis quando o Redis está configurado** — um insert feito só no Postgres ficaria invisível até o próximo evento do site. O prefixo das chaves Redis ainda depende de `VERCEL_ENV`.
3. `revalidatePath` só pode ser chamado de dentro do Next.

O endpoint é **idempotente** (recalcula a partir de `match_games`), então o bot pode reenviar à vontade. Se o site estiver fora, o bot marca `site_sync_pending = true` e reenvia com backoff (§8.5).

---

## 3. Modelagem de Entidades e Banco de Dados

### 3.1 Datas, UTC e fuso de exibição (atenção ao bug de palpites)

- Toda data agendada é gravada como **`timestamp with time zone`** (`timestamp(..., { withTimezone: true, mode: "date" })`), ou seja, um **instante UTC**. Nunca `timestamp without time zone` (origem da classe de bug de fuso já vista no bolão).
- Nos DTOs, datas trafegam como **epoch ms (`number`)**, igual a `finishedAt` e `turnEndsAt`.
- **Entrada do admin:** `<input type="datetime-local">` produz `YYYY-MM-DDTHH:mm` **sem fuso**. O servidor interpreta esse valor **explicitamente em `America/Sao_Paulo`** (nunca no fuso do processo — na Vercel é UTC) com um helper puro `parseSaoPauloLocalToUtc(local: string): Date` usando `Intl.DateTimeFormat` para descobrir o offset do instante (não fixar `-03:00` no código, para sobreviver a eventual volta do horário de verão).
- **Exibição:** helper único `formatSaoPaulo(epochMs, style)` em `src/lib/datetime.ts` com `timeZone: "America/Sao_Paulo"`, sempre com o sufixo "(horário de Brasília)" nas telas de agendamento. Consolidar os formatadores já duplicados em `prediction-leaderboard.tsx` e `mock-draft-leaderboard.tsx`.
- Testes unitários obrigatórios: `"2026-12-12T20:00"` → `2026-12-12T23:00:00.000Z`; ida e volta `formatSaoPaulo(parse(x)) === x`.
- No Go, tudo em `time.Time` UTC; comparações de prazo feitas no SQL com `now()` ou com `time.Now().UTC()`.

### 3.2 Alterações em tabelas existentes

#### `matches` (série)

| Coluna         | Tipo                                   | Descrição                                                                                                                                                |
| -------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scheduled_at` | `timestamptz` null                     | Horário do **jogo 1** (= horário da série, usado no bolão e nas listas). Espelha `match_games.scheduled_at` do jogo 1. Pode existir sem bot (só exibir). |
| `bot_enabled`  | `boolean not null default false`       | "Usar bot de sala" nesta série.                                                                                                                          |
| `scheduled_by` | `text` null FK `users.id` (`set null`) | Auditoria de quem agendou.                                                                                                                               |
| `updated_at`   | `bigint` null                          | Epoch ms da última alteração de agendamento.                                                                                                             |

Índice: `idx_matches_scheduled_at (scheduled_at)` parcial `WHERE scheduled_at IS NOT NULL`.

`matches.is_walkover` **continua existindo e mantém o significado de "série inteira decidida por W.O."**; a regra de quando ele vira `true` a partir dos jogos está em §6.2.

#### `tournaments` (padrões da sala)

| Coluna             | Tipo                        | Descrição                                         |
| ------------------ | --------------------------- | ------------------------------------------------- |
| `bot_lobby_config` | `jsonb not null default {}` | Padrões da sala do campeonato (`BotLobbyConfig`). |

```ts
// src/types/domain.ts — padrões refletem as decisões de §14
export interface BotLobbyConfig {
  serverRegion?: number; // enum ServerRegion do Dota; padrão Brasil (conferir o valor no go-dota2 na Fase 0)
  visibility?: "PUBLIC" | "FRIENDS" | "UNLISTED"; // padrão UNLISTED (sala com senha, fora da lista pública)
  allowSpectating?: boolean; // padrão true
  pauseSetting?: "UNLIMITED" | "LIMITED" | "DISABLED"; // padrão UNLIMITED
  dotaTvDelay?: 10 | 120 | 300; // padrão 120 (2 min)
  usePassword?: boolean; // padrão true (senha aleatória por jogo)
  leadMinutes?: number; // padrão 10 (criar sala X min antes do horário); 0..60
  noShowWalkoverMinutes?: number; // padrão 10 (prazo para W.O. automático, §8.1); 5..60
  noShowWarningMinutes?: number; // padrão 5 (aviso no chat X min antes do prazo); 0 = sem aviso
}
```

O bot lê `bot_lobby_config` e aplica defaults das env vars quando uma chave estiver ausente. O site valida com Zod ao salvar.

Não há configuração de "próximo jogo" no campeonato (`autoCreateNextGame` / `nextGameDelayMinutes` foram removidos): o modo de cada jogo é escolhido no agendamento da série, com padrão "logo após o anterior" no formulário (§7).

### 3.3 Novas tabelas

#### Enums

```ts
export const matchGameStatusEnum = pgEnum("match_game_status", [
  "SCHEDULED", // AGENDADA (scheduled_at pode ser null = aguardando horário)
  "CREATING_LOBBY", // CRIANDO_SALA
  "WAITING_PLAYERS", // CONVIDANDO / aguardando jogadores nos lados certos
  "WAITING_PDG", // AGUARDANDO_PDG
  "COUNTDOWN", // CONTAGEM (10s)
  "IN_PROGRESS", // EM_JOGO
  "RESULT_PENDING", // jogo acabou ou foi perdido de vista; aguardando dados para saber o vencedor
  "FINISHED", // FINALIZADA (vencedor conhecido — por jogo ou por W.O. — e aplicado na série)
  "CANCELLED", // CANCELADA
  "ERROR", // ERRO (exige ação do admin)
]);

export const matchGameStatsStatusEnum = pgEnum("match_game_stats_status", [
  "NONE",
  "PENDING",
  "OK",
  "PARTIAL",
  "FAILED",
]);

export const matchGameResultSourceEnum = pgEnum("match_game_result_source", [
  "BOT_LOBBY", // vencedor pelo MatchOutcome da lobby
  "BOT_WALKOVER", // W.O. automático do bot (§8.1)
  "OPENDOTA",
  "STEAM_GC",
  "STEAM_WEB_API",
  "ADMIN_MANUAL", // resultado ou W.O. lançado pelo admin
]);

export const lobbySideEnum = pgEnum("lobby_side", ["RADIANT", "DIRE"]);

export const matchGameScheduleModeEnum = pgEnum("match_game_schedule_mode", [
  "AT_TIME", // data/hora específica (obrigatório no jogo 1)
  "AFTER_PREVIOUS", // logo após o fim do jogo anterior (padrão dos jogos 2+)
]);

export const botCommandEnum = pgEnum("bot_command", [
  "CANCEL",
  "FORCE_START",
  "REINVITE",
  "FETCH_RESULT",
]);
```

> `ESTATISTICAS_OK` virou a coluna ortogonal `stats_status`: o ciclo da sala termina em `FINISHED`, enquanto a coleta de dados pode levar horas com retentativas, sem bloquear o placar. "Recriar sala" e "Criar sala agora" não são comandos para o bot: o site só reabre o jogo (`SCHEDULED` + `lobby_requested_at`) e o bot o assume no próximo ciclo.

#### `match_games` — um jogo da série (= uma lobby = um match id)

| Coluna                      | Tipo                                                         | Dono      | Descrição                                                                                                                                                                              |
| --------------------------- | ------------------------------------------------------------ | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                        | `text` PK                                                    | site      |                                                                                                                                                                                        |
| `tournament_id`             | `text not null` FK `tournaments` (`cascade`)                 | site      |                                                                                                                                                                                        |
| `match_id`                  | `text not null` FK `matches` (`cascade`)                     | site      | Série.                                                                                                                                                                                 |
| `game_number`               | `integer not null` (1..5)                                    | site      |                                                                                                                                                                                        |
| `scheduled_at`              | `timestamptz` null                                           | site      | Horário oficial do jogo. `AT_TIME`: data informada pelo admin. `AFTER_PREVIOUS`: null até o jogo anterior terminar; aí recebe o `ended_at` dele (§7). Jogo 1 = `matches.scheduled_at`. |
| `schedule_mode`             | `match_game_schedule_mode not null default 'AFTER_PREVIOUS'` | site      | Modo do jogo; o jogo 1 é sempre `AT_TIME`.                                                                                                                                             |
| `lobby_requested_at`        | `timestamptz` null                                           | site      | "Criar sala agora" / "Recriar sala": o bot assume mesmo antes de `scheduled_at − leadMinutes`. Não altera o horário oficial.                                                           |
| `bot_enabled`               | `boolean not null default true`                              | site      | Permite jogo manual dentro de série com bot.                                                                                                                                           |
| `team_a_lobby_side`         | `lobby_side not null default 'RADIANT'`                      | site      | Lado de **slot da lobby** do time A (time B no oposto). Sem alternância: o lado real é escolhido pela moeda no jogo.                                                                   |
| `status`                    | `match_game_status not null default 'SCHEDULED'`             | ambos     | Ver §4.                                                                                                                                                                                |
| `status_reason`             | `text` null                                                  | ambos     | Código curto (`NO_SHOW_BOTH`, `WO_BLOCKED_RECONNECT`, `STEAM_MISSING`, `WALKOVER_REVERTED`, `NOT_NEEDED`, `SUPERSEDED`, `SCHEDULE_PASSED`…).                                           |
| `bot_account_id`            | `text` null FK `bot_accounts`                                | bot       | Conta que assumiu o jogo.                                                                                                                                                              |
| `claim_attempt`             | `integer not null default 0`                                 | bot       | Nº de salas criadas para este jogo.                                                                                                                                                    |
| `roster_snapshot`           | `jsonb` null                                                 | bot       | `RosterSnapshot` congelado no claim (§5.4).                                                                                                                                            |
| `lobby_id`                  | `text` null                                                  | bot       | `uint64` como texto.                                                                                                                                                                   |
| `lobby_name`                | `text` null                                                  | bot       |                                                                                                                                                                                        |
| `lobby_password`            | `text` null                                                  | bot       | Gerada por jogo; visível ao **admin e aos dois capitães** (portal). Nunca no SSE público.                                                                                              |
| `lobby_members`             | `jsonb` null                                                 | bot       | `LobbyMemberStatus[]` para o painel ao vivo.                                                                                                                                           |
| `pdg_team_a_at`             | `timestamptz` null                                           | bot       |                                                                                                                                                                                        |
| `pdg_team_b_at`             | `timestamptz` null                                           | bot       |                                                                                                                                                                                        |
| `countdown_ends_at`         | `timestamptz` null                                           | bot       |                                                                                                                                                                                        |
| `lobby_created_at`          | `timestamptz` null                                           | bot       |                                                                                                                                                                                        |
| `walkover_deadline_at`      | `timestamptz` null                                           | bot       | Prazo do W.O. calculado na criação da sala (§8.1).                                                                                                                                     |
| `observation_continuous`    | `boolean not null default false`                             | bot       | `true` ao criar a sala; vira `false` em qualquer queda/reconexão/falha de convite até o prazo (§8.1 regra e).                                                                          |
| `observation_broken_reason` | `text` null                                                  | bot       | `STEAM_DISCONNECTED`, `GC_UNAVAILABLE`, `BOT_RESTARTED`, `INVITE_FAILED`, `LOBBY_LOST`.                                                                                                |
| `ready_at`                  | `timestamptz` null                                           | bot       | Entrada em `WAITING_PDG`.                                                                                                                                                              |
| `launched_at`               | `timestamptz` null                                           | bot       |                                                                                                                                                                                        |
| `ended_at`                  | `timestamptz` null                                           | bot/admin | Fim do jogo ou instante do W.O.                                                                                                                                                        |
| `no_show_alerted_at`        | `timestamptz` null                                           | bot       | Alerta ao admin no prazo sem W.O. aplicado (ambos completos sem `!pdg` ou W.O. bloqueado).                                                                                             |
| `dota_match_id`             | `text` null                                                  | bot/admin | `uint64` como texto. Índice único parcial.                                                                                                                                             |
| `radiant_team_id`           | `text` null FK `teams`                                       | bot       | Lado **real** no jogo (após a moeda in-game). Null em W.O.                                                                                                                             |
| `winner_team_id`            | `text` null FK `teams`                                       | bot/admin |                                                                                                                                                                                        |
| `is_walkover`               | `boolean not null default false`                             | bot/admin | Jogo decidido por W.O. (vitória de `winner_team_id`, kills 0, sem duração).                                                                                                            |
| `radiant_win`               | `boolean` null                                               | bot       |                                                                                                                                                                                        |
| `duration_seconds`          | `integer` null                                               | bot/admin | Null em W.O.                                                                                                                                                                           |
| `kills_team_a`              | `integer` null                                               | bot/admin | null = ainda desconhecido; 0 em W.O.                                                                                                                                                   |
| `kills_team_b`              | `integer` null                                               | bot/admin |                                                                                                                                                                                        |
| `result_source`             | `match_game_result_source` null                              | bot/admin |                                                                                                                                                                                        |
| `lobby_outcome`             | `integer` null                                               | bot       | `EMatchOutcome` bruto (diagnóstico).                                                                                                                                                   |
| `stats_status`              | `match_game_stats_status not null default 'NONE'`            | bot       | `NONE` em W.O.                                                                                                                                                                         |
| `stats_attempts`            | `integer not null default 0`                                 | bot       |                                                                                                                                                                                        |
| `stats_next_attempt_at`     | `timestamptz` null                                           | bot       |                                                                                                                                                                                        |
| `stats_fetched_at`          | `timestamptz` null                                           | bot       |                                                                                                                                                                                        |
| `series_applied_at`         | `timestamptz` null                                           | site      | Último recálculo da série aplicado pelo site.                                                                                                                                          |
| `site_sync_pending`         | `boolean not null default false`                             | bot       | Notificação ao site pendente.                                                                                                                                                          |
| `last_error_code`           | `text` null                                                  | bot       |                                                                                                                                                                                        |
| `last_error_message`        | `text` null                                                  | bot       | Sem credenciais/senha.                                                                                                                                                                 |
| `version`                   | `integer not null default 1`                                 | ambos     | Lock otimista: todo `UPDATE` faz `WHERE version = $v` e `version = version + 1`.                                                                                                       |
| `created_at` / `updated_at` | `timestamptz not null default now()`                         | ambos     |                                                                                                                                                                                        |

Constraints e índices:

- `uq_match_games_match_number (match_id, game_number)` — **todas as linhas possíveis da série** (1 para Md1, 2 para Md2, 3 para Md3, 5 para Md5) são criadas no agendamento; cada linha é reaproveitada em "Recriar sala", em reagendamentos e ao desfazer W.O.
- `uq_match_games_dota_match_id (dota_match_id) WHERE dota_match_id IS NOT NULL`.
- `uq_match_games_active_account (bot_account_id) WHERE status IN ('CREATING_LOBBY','WAITING_PLAYERS','WAITING_PDG','COUNTDOWN','IN_PROGRESS')` — **1 conta = 1 lobby por vez** garantido pelo banco.
- `idx_match_games_claim (status, scheduled_at) WHERE status = 'SCHEDULED' AND bot_enabled`.
- `idx_match_games_stats (stats_status, stats_next_attempt_at)`.
- `chk_match_games_number (game_number BETWEEN 1 AND 5)`.
- `chk_match_games_first_at_time (game_number > 1 OR schedule_mode = 'AT_TIME')`.
- `chk_match_games_winner_finished (status <> 'FINISHED' OR winner_team_id IS NOT NULL)`.
- `chk_match_games_walkover (is_walkover = false OR (status = 'FINISHED' AND kills_team_a = 0 AND kills_team_b = 0 AND duration_seconds IS NULL))` — espelha `chk_matches_walkover_kills_zero` no nível do jogo.

```ts
// jsonb tipados (src/types/domain.ts e espelhados em bot/internal/store)
interface RosterSnapshotPlayer {
  playerId: string;
  teamId: string;
  nickname: string;
  isCaptain: boolean;
  steamId64: string;
  steamAccountId32: number;
}
interface RosterSnapshot {
  teamA: RosterSnapshotPlayer[];
  teamB: RosterSnapshotPlayer[];
  takenAt: string;
}

type LobbyMemberState =
  | "NOT_INVITED"
  | "INVITED"
  | "IN_LOBBY_UNASSIGNED"
  | "WRONG_SIDE"
  | "OK"
  | "LEFT";
interface LobbyMemberStatus {
  playerId: string;
  teamId: string;
  state: LobbyMemberState;
  slot: number | null;
}
```

#### `match_game_player_stats` — estatísticas por jogador por jogo (**Fase 2**)

Criada já na migration do MVP (barata e evita outra migration), mas **não é preenchida nem exibida no MVP** (D1).

| Coluna                                          | Tipo                                         | Descrição                                 |
| ----------------------------------------------- | -------------------------------------------- | ----------------------------------------- |
| `id`                                            | `serial` PK                                  |                                           |
| `game_id`                                       | `text not null` FK `match_games` (`cascade`) |                                           |
| `tournament_id`                                 | `text not null` FK `tournaments` (`cascade`) | Para ranking por campeonato.              |
| `team_id`                                       | `text not null` FK `teams`                   |                                           |
| `player_id`                                     | `text` null FK `players` (`set null`)        | null se não foi possível casar.           |
| `steam_account_id32`                            | `bigint` null                                | null quando o jogador é anônimo na fonte. |
| `is_radiant`                                    | `boolean not null`                           |                                           |
| `player_slot`                                   | `integer not null`                           | 0–4 Radiant, 128–132 Dire (padrão Valve). |
| `hero_id`                                       | `integer not null`                           |                                           |
| `kills` / `deaths` / `assists`                  | `integer not null`                           |                                           |
| `last_hits` / `denies`                          | `integer` null                               |                                           |
| `gold_per_min` / `xp_per_min`                   | `integer` null                               |                                           |
| `hero_damage` / `tower_damage` / `hero_healing` | `integer` null                               |                                           |
| `net_worth` / `level`                           | `integer` null                               |                                           |
| `items`                                         | `jsonb` null                                 | `number[]` (6 itens + neutro).            |
| `source`                                        | `match_game_result_source not null`          |                                           |
| `created_at`                                    | `timestamptz not null default now()`         |                                           |

Únicos: `(game_id, player_slot)` e `(game_id, player_id) WHERE player_id IS NOT NULL`.

**MVP:** grava apenas vencedor, kills por time e duração em `match_games`.

#### `bot_accounts` — pool de contas (MVP com 1)

| Coluna              | Tipo                                      | Descrição                                                                          |
| ------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `id`                | `text` PK                                 | Chave lógica, ex.: `main`. Casa com `BOT_ACCOUNT_KEY` no env. **Sem credenciais.** |
| `steam_id64`        | `varchar(20)` null                        | Preenchido pelo bot após login (exibição/diagnóstico).                             |
| `persona_name`      | `text` null                               | Exibido no portal ("convite do bot **<persona>**").                                |
| `is_enabled`        | `boolean not null default true`           | Admin pode tirar do pool.                                                          |
| `state`             | `text not null default 'OFFLINE'`         | `OFFLINE`, `CONNECTING`, `IDLE`, `BUSY`, `GC_UNAVAILABLE`.                         |
| `current_game_id`   | `text` null FK `match_games` (`set null`) |                                                                                    |
| `lease_owner`       | `text` null                               | UUID da instância do processo.                                                     |
| `lease_expires_at`  | `timestamptz` null                        | Renovado a cada 30s.                                                               |
| `last_heartbeat_at` | `timestamptz` null                        |                                                                                    |
| `bot_version`       | `text` null                               | Versão do binário.                                                                 |
| `updated_at`        | `timestamptz not null default now()`      |                                                                                    |

Lease: na partida o bot só assume a conta se `lease_expires_at < now()` ou `lease_owner = eu` (`UPDATE ... RETURNING`). Evita dois containers (deploy sobreposto no Railway, ou o PC da Fase 0 ligado junto com produção) dirigindo a mesma conta Steam — a Steam derrubaria um deles com `LoggedInElsewhere`.

#### `match_game_commands` — comandos do admin para o bot

| Coluna         | Tipo                                         | Descrição                                            |
| -------------- | -------------------------------------------- | ---------------------------------------------------- |
| `id`           | `serial` PK                                  |                                                      |
| `game_id`      | `text not null` FK `match_games` (`cascade`) |                                                      |
| `command`      | `bot_command not null`                       |                                                      |
| `payload`      | `jsonb` null                                 | ex.: `{ "dotaMatchId": "..." }` para `FETCH_RESULT`. |
| `requested_by` | `text` null FK `users`                       |                                                      |
| `created_at`   | `timestamptz not null default now()`         |                                                      |
| `consumed_at`  | `timestamptz` null                           | Bot preenche.                                        |
| `result`       | `text` null                                  | `OK` ou código de erro.                              |

#### `match_game_logs` — linha do tempo/auditoria do jogo

`id serial`, `game_id` FK (`cascade`), `level` (`INFO|WARN|ERROR`), `code` (`LOBBY_CREATED`, `PLAYER_JOINED`, `WRONG_SIDE_KICK`, `PDG_TEAM_A`, `COUNTDOWN_CANCELLED`, `LAUNCHED`, `WO_WARNING`, `WO_APPLIED`, `WO_BLOCKED`, `NO_SHOW_BOTH`, `OBSERVATION_BROKEN`, `WO_REVERTED`…), `message text`, `steam_id64` null, `created_at timestamptz`. Índice `(game_id, created_at)`. Exibida só ao admin. Serve de evidência ao avaliar um W.O. contestado.

#### View `bot_player_steam` (fonte única de Steam efetiva para o bot)

Migration com SQL customizado, espelhando `resolveEffectivePlayerSteamFields` (prioridade `players`, fallback `users`):

```sql
CREATE VIEW bot_player_steam AS
SELECT p.id AS player_id, p.tournament_id, p.team_id, p.nickname, p.is_captain,
       COALESCE(p.steam_id64, u.steam_id64) AS steam_id64,
       COALESCE(p.steam_account_id32, u.steam_account_id32,
                CASE WHEN COALESCE(p.steam_id64, u.steam_id64) ~ '^[0-9]{17}$'
                     THEN (COALESCE(p.steam_id64, u.steam_id64)::numeric - 76561197960265728)::bigint
                END) AS steam_account_id32
FROM players p LEFT JOIN users u ON u.id = p.user_id;
```

O bot revalida com a mesma regra de `isPlayerReadyForBotLobby`, reimplementada em Go com os mesmos casos de teste da Spec 05b. Capitão: `teams.captain_player_id` → `bot_player_steam.player_id`.

### 3.4 Permissões de escrita do bot (contrato)

| Tabela                                                       | Bot pode                                                                                                                             | Bot **não** pode                                                                                                                                                    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `match_games`                                                | `UPDATE` das colunas "bot" e "bot/admin" da tabela acima (inclui `is_walkover`) + `status`, `status_reason`, `version`, `updated_at` | `INSERT`, `DELETE`, mudar `match_id`, `game_number`, `scheduled_at`, `schedule_mode`, `lobby_requested_at`, `bot_enabled`, `team_a_lobby_side`, `series_applied_at` |
| `match_game_player_stats`                                    | `INSERT`/`UPDATE`/`DELETE` (por `game_id`) — fase 2                                                                                  | —                                                                                                                                                                   |
| `match_game_commands`                                        | `UPDATE (consumed_at, result)`                                                                                                       | `INSERT`                                                                                                                                                            |
| `match_game_logs`                                            | `INSERT`                                                                                                                             | `UPDATE`/`DELETE`                                                                                                                                                   |
| `bot_accounts`                                               | `UPDATE` da própria linha (`id = BOT_ACCOUNT_KEY`)                                                                                   | `INSERT`/`DELETE`                                                                                                                                                   |
| `matches`, `teams`, `tournaments`, `bot_player_steam`        | `SELECT`                                                                                                                             | qualquer escrita                                                                                                                                                    |
| `tournament_events`, `users`, `sessions`, `players` e demais | — (nem `SELECT` em `users`/`sessions`; a view basta)                                                                                 | tudo                                                                                                                                                                |

O bot **decide** o W.O. do jogo (grava `is_walkover`, `winner_team_id`, `result_source = BOT_WALKOVER` em `match_games`), mas **quem reflete na série** (`matches`) é sempre o site, no `game-sync`. **Agenda é exclusiva do site:** só o site cria linhas de `match_games` (no agendamento da série) e altera `scheduled_at`, `schedule_mode` e `lobby_requested_at` (agendar/reagendar, ativação do próximo jogo, "Criar sala agora", "Recriar sala", cancelamento por `NOT_NEEDED`).

**Recomendado:** role Postgres dedicada `tsurus_bot` no Neon com `GRANT` por coluna refletindo a tabela acima (script SQL documentado na tarefa B1, executado manualmente pelo admin no console do Neon — role com senha não vai em migration).

### 3.5 Atualização de DTOs

- `MatchDTO` (`src/types/realtime.ts`): `scheduledAt: number | null` (jogo 1), `botEnabled: boolean`, `games: MatchGamePublicDTO[]` (todas as linhas da série, vazio quando não agendada) e `nextGame: { gameNumber: number; scheduleMode: "AT_TIME" | "AFTER_PREVIOUS"; scheduledAt: number | null } | null` (primeiro jogo não final da série, calculado na query).
- Novo `MatchGamePublicDTO`: `id, matchId, gameNumber, status, statusReason, scheduledAt, teamALobbySide, lobbyMembers (LobbyMemberStatus[] | null), pdgTeamA (bool), pdgTeamB (bool), countdownEndsAt, walkoverDeadlineAt, isWalkover, dotaMatchId, radiantTeamId, winnerTeamId, durationSeconds, killsTeamA, killsTeamB, resultSource, statsStatus, scheduleMode, adminAlert (`null | "NO_SHOW_BOTH" | "WO_BLOCKED" | "TEAMS_WITHOUT_PDG" | "SCHEDULE_PASSED" | "PREVIOUS_GAME_PENDING"`), updatedAt` — **sem** `lobbyPassword`, logs ou erros brutos.
- Novo `MatchGameAdminDTO extends MatchGamePublicDTO`: `lobbyName, lobbyPassword, observationContinuous, observationBrokenReason, lastErrorCode, lastErrorMessage, botAccountId, claimAttempt, logs (últimos 50), pendingCommands`.
- Portal do capitão: `CaptainLobbyAccessDTO { gameId, lobbyName, lobbyPassword }`, servido só para o capitão de um dos dois times do jogo (query server-only com checagem de sessão), nunca via SSE.
- Novo `BotAccountStatusDTO`: `id, personaName, state, online (heartbeat < 2× intervalo), currentGameId, lastHeartbeatAt, botVersion`.

---

## 4. Máquina de Estados do Jogo (`match_games.status`)

```
      admin agenda a série (cria 1 linha por jogo possível; jogos 2+ AT_TIME ou AFTER_PREVIOUS)
                         │
                    SCHEDULED ──(admin cancela / série decidida antes: NOT_NEEDED)──► CANCELLED
                         │ bot: jogos anteriores FINISHED e (now ≥ scheduled_at − leadMinutes ou lobby_requested_at); conta livre
                         ▼
                  CREATING_LOBBY ──(3 falhas / Steam faltando)──────► ERROR
                         │ GC confirma lobby; calcula walkover_deadline_at
                         ▼
        ┌────────► WAITING_PLAYERS ──(prazo: só 1 time completo, observação contínua)──► FINISHED (W.O.)
        │                │          ──(prazo: nenhum time completo, observação contínua)─► CANCELLED (NO_SHOW_BOTH)
        │ alguém sai /   │          ──(prazo: observação interrompida)──► segue aberto + alerta ao admin
        │ troca de lado  ▼ 10 jogadores certos nos lados certos
        │◄──────────  WAITING_PDG ──(prazo: ambos completos, sem !pdg)──► segue aberto + alerta ao admin
        │                │ !pdg capitão A e !pdg capitão B (ou FORCE_START)
        │                ▼
        └──────────── COUNTDOWN ──(!cancelar)──► WAITING_PDG
                         │ 10s → LaunchLobby confirmado
                         ▼
                    IN_PROGRESS ──(lobby perdida / bot reiniciou / timeout 3h)──► RESULT_PENDING
                         │ lobby MatchOutcome com vencedor              │ API retorna radiant_win
                         ▼                                              ▼
                     FINISHED ◄──────────────────────────────────────────┘
   (NotScored / falha de launch / conflito de cascata) ──► ERROR

  Qualquer estado ativo ──(comando CANCEL)──► CANCELLED
  ERROR / CANCELLED ──("Recriar sala")──► SCHEDULED + lobby_requested_at → bot assume de novo
  ERROR / CANCELLED ──(admin reagenda o jogo)──► SCHEDULED (novo horário)
  CANCELLED (NOT_NEEDED / SUPERSEDED) ──(série volta a precisar do jogo)──► SCHEDULED
  Qualquer estado não-final ──(admin lança resultado ou W.O. do jogo)──► FINISHED (ADMIN_MANUAL)
  FINISHED com is_walkover ──("Desfazer W.O.")──► SCHEDULED (rejogar) ou CANCELLED (anular)
```

| De → Para                                             | Disparo                                                                                                                                                                                          | Quem               | Timeout / regra                                                                                                                                                                                                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| — → `SCHEDULED`                                       | Agendar a série (`scheduleMatchAction`): cria as linhas de **todos** os jogos possíveis                                                                                                          | site               | Jogo 1 `AT_TIME` com data; jogos 2+ `AFTER_PREVIOUS` (`scheduled_at` null) ou `AT_TIME` com data. O bot ignora jogo com `scheduled_at` null e sem `lobby_requested_at`.                                                                                       |
| `SCHEDULED` (ativação do jogo N+1)                    | Jogo N termina (disputado ou W.O.) sem série decidida                                                                                                                                            | site (`game-sync`) | `AFTER_PREVIOUS` → `scheduled_at = ended_at` do jogo N + `lobby_requested_at = now()` (sala na hora). `AT_TIME` no futuro → nada muda (sala `leadMinutes` antes). `AT_TIME` já vencido → como imediato + `status_reason = SCHEDULE_PASSED` e alerta ao admin. |
| `SCHEDULED` → `CANCELLED (NOT_NEEDED)`                | Série decidida antes de usar o jogo (ex.: Md3 em 2–0)                                                                                                                                            | site               | Todos os jogos ainda não iniciados da série.                                                                                                                                                                                                                  |
| `CANCELLED (NOT_NEEDED / SUPERSEDED)` → `SCHEDULED`   | Série volta a ficar indefinida (desfazer W.O., correção de resultado)                                                                                                                            | site               | Reabre preservando modo e horário; ativa conforme §7 se o anterior já terminou.                                                                                                                                                                               |
| `SCHEDULED` → `CREATING_LOBBY`                        | Claim: **todos os jogos anteriores da série `FINISHED`**, série não `FINISHED`, (`now() ≥ scheduled_at − leadMinutes` **ou** `lobby_requested_at IS NOT NULL`), conta com lease e sem jogo ativo | bot                | Claim com `FOR UPDATE SKIP LOCKED`. Se o horário de um jogo chega com o anterior ainda pendente, ele espera (alerta `PREVIOUS_GAME_PENDING` no painel).                                                                                                       |
| `SCHEDULED` → `ERROR (STEAM_MISSING)`                 | No claim, algum dos 10 jogadores não é `BOT_READY` ou time com ≠ 5 jogadores                                                                                                                     | bot                | Sala **não** é criada (D8); admin corrige e usa "Recriar sala". Sem W.O. automático nesse caso.                                                                                                                                                               |
| `CREATING_LOBBY` → `WAITING_PLAYERS`                  | `CSODOTALobby` com `LobbyId` no cache; bot no pool, chat entrado, 10 convites enviados                                                                                                           | bot                | 60s por tentativa; até 3 tentativas com backoff 10s/30s → `ERROR (LOBBY_CREATE_FAILED)`. Grava `lobby_created_at`, `walkover_deadline_at`, `observation_continuous = true`.                                                                                   |
| `WAITING_PLAYERS` → `WAITING_PDG`                     | Os 10 jogadores do snapshot estão no time certo; nenhum estranho em slot de jogador                                                                                                              | bot                | Mensagem: `times prontos, aguardando o !pdg de cada capitao`.                                                                                                                                                                                                 |
| `WAITING_PDG` → `WAITING_PLAYERS`                     | Alguém saiu, foi para o lado errado ou estranho ocupou slot                                                                                                                                      | bot                | Zera `pdg_team_a_at` / `pdg_team_b_at`.                                                                                                                                                                                                                       |
| `WAITING_PLAYERS` → `FINISHED (W.O.)`                 | `now() ≥ walkover_deadline_at`, **exatamente um** time presente e `observation_continuous = true`                                                                                                | bot                | `is_walkover = true`, vencedor = time presente, kills 0/0, duração null, `result_source = BOT_WALKOVER`, `DestroyLobby`, sync com o site. §8.1.                                                                                                               |
| `WAITING_PLAYERS` → `CANCELLED (NO_SHOW_BOTH)`        | Prazo, **nenhum** time presente e `observation_continuous = true`                                                                                                                                | bot                | `DestroyLobby`, alerta ao admin, que decide (reagendar, W.O. manual etc.).                                                                                                                                                                                    |
| `WAITING_PLAYERS` (sem mudança)                       | Prazo com `observation_continuous = false`                                                                                                                                                       | bot                | W.O. **não** aplicado: `status_reason = WO_BLOCKED_<motivo>`, `no_show_alerted_at`, sala continua aberta até o admin agir.                                                                                                                                    |
| `WAITING_PDG` / `COUNTDOWN` (sem mudança)             | Prazo com os dois times presentes                                                                                                                                                                | bot                | Nunca há W.O.; em `WAITING_PDG` grava `no_show_alerted_at` (alerta "times completos sem !pdg").                                                                                                                                                               |
| `WAITING_PDG` → `COUNTDOWN`                           | `!pdg` dos dois capitães, ou comando `FORCE_START`                                                                                                                                               | bot                | `countdown_ends_at = now()+10s`.                                                                                                                                                                                                                              |
| `COUNTDOWN` → `WAITING_PLAYERS`                       | Roster quebrou durante a contagem                                                                                                                                                                | bot                | Chat: "contagem cancelada: <nick> saiu do lado". PDGs zerados.                                                                                                                                                                                                |
| `COUNTDOWN` → `WAITING_PDG`                           | `!cancelar` de qualquer capitão (D6)                                                                                                                                                             | bot                | PDGs zerados.                                                                                                                                                                                                                                                 |
| `COUNTDOWN` → `IN_PROGRESS`                           | `LaunchLobby()` e lobby passa a `State = RUN` (ou `GameState ≥ HERO_SELECTION`)                                                                                                                  | bot                | Confirmação em 60s; 1 retentativa; senão `ERROR (LAUNCH_FAILED)`. `dota_match_id` gravado assim que `MatchId ≠ 0`. O site marca a série `LIVE` (fecha o bolão no launch do jogo 1, D9).                                                                       |
| `IN_PROGRESS` → `FINISHED`                            | `MatchOutcome` = `RadVictory`/`DireVictory` no cache da lobby                                                                                                                                    | bot                | Vencedor mapeado por Steam ID (§5.7).                                                                                                                                                                                                                         |
| `IN_PROGRESS` → `ERROR (NOT_SCORED)`                  | `MatchOutcome` `NotScored_*` (servidor caiu, abandono cedo etc.)                                                                                                                                 | bot                | Admin decide recriar ou lançar manual.                                                                                                                                                                                                                        |
| `IN_PROGRESS` → `RESULT_PENDING`                      | Lobby sumiu sem outcome, bot reiniciou fora da lobby, ou `launched_at + 3h`                                                                                                                      | bot                | Passa a buscar por `dota_match_id` nas APIs.                                                                                                                                                                                                                  |
| `RESULT_PENDING` → `FINISHED`                         | API retorna `radiant_win`                                                                                                                                                                        | bot                | Backoff de §8.4; após 24h sem dados → `ERROR (RESULT_UNAVAILABLE)`.                                                                                                                                                                                           |
| `RESULT_PENDING`/`ERROR` → `RESULT_PENDING`           | Admin informa match id (`FETCH_RESULT`)                                                                                                                                                          | site → bot         |                                                                                                                                                                                                                                                               |
| qualquer não-final → `CANCELLED`                      | Comando `CANCEL`                                                                                                                                                                                 | site → bot         | Bot `DestroyLobby` se houver lobby. Se o bot estiver offline (heartbeat velho) e o jogo não estiver `IN_PROGRESS`, o site marca `CANCELLED` direto; o bot, ao voltar, destrói a lobby órfã.                                                                   |
| `ERROR`/`CANCELLED` → `SCHEDULED`                     | "Recriar sala"                                                                                                                                                                                   | site               | `lobby_requested_at = now()`, zera campos de lobby/observação/prazo; `scheduled_at` e `claim_attempt` mantidos.                                                                                                                                               |
| `SCHEDULED` (sem mudança de estado)                   | "Criar sala agora"                                                                                                                                                                               | site               | `lobby_requested_at = now()` + wake (§5.2). Só libera o claim se os jogos anteriores estiverem `FINISHED`.                                                                                                                                                    |
| `SCHEDULED` / `ERROR` / `CANCELLED` → `SCHEDULED`     | Admin agenda/reagenda o jogo (`scheduleMatchGameAction`)                                                                                                                                         | site               | Novo modo/horário; limpa `lobby_requested_at` e campos de sala; valida ordem cronológica (§6.3).                                                                                                                                                              |
| qualquer não-final → `FINISHED`                       | Admin lança resultado ou W.O. do jogo                                                                                                                                                            | site               | `result_source = ADMIN_MANUAL`; enfileira `CANCEL` se houver lobby ativa.                                                                                                                                                                                     |
| `FINISHED (is_walkover)` → `SCHEDULED` ou `CANCELLED` | "Desfazer W.O." (`revertGameWalkoverAction`, §6.3)                                                                                                                                               | site               | Rejogar → `SCHEDULED` + `lobby_requested_at`; Anular → `CANCELLED (WALKOVER_REVERTED)`. Série recalculada; cascata como no "Reverter" existente.                                                                                                              |

`FINISHED` e `CANCELLED` são finais, exceto por "Recriar sala" (de `CANCELLED`) e "Desfazer W.O.". Após `FINISHED` (não W.O.), `stats_status` evolui `PENDING → OK | PARTIAL | FAILED` independentemente.

---

## 5. Fluxo do Bot Passo a Passo

### 5.1 Ciclo de vida do processo

1. Lê env, valida, loga versão (nunca segredos).
2. Conecta ao Neon (pgx, URL **direta/unpooled** — processo único e longo; evita problemas de prepared statements no pooler).
3. Adquire lease de `bot_accounts[BOT_ACCOUNT_KEY]` (a linha é criada pelo seed/migration; ausência = erro fatal claro).
4. Login Steam com a estratégia validada na Fase 0 (D11): usuário + senha + código TOTP do `shared_secret`, **ou** token de login reutilizável (refresh token). Depois `SayHello` ao GC do Dota (app 570) até `GCConnectionStatus_HAVE_SESSION`.
5. **Reanexação** (§8.2) e então entra no loop do scheduler.
6. `/healthz` responde 200 se o processo está vivo; `/readyz` 200 se Steam+GC+DB ok (usado pelo health check do Railway).
7. `SIGTERM`: se não houver jogo ativo, `LeaveLobby` e sai; se houver, **não** destrói a lobby (a próxima instância reanexa), libera o lease e sai em ≤10s. Isso interrompe a observação contínua do jogo ativo (W.O. automático fica bloqueado para ele, §8.1) — evitar deploy do bot em horário de jogo.

### 5.2 Scheduler e economia de compute do Neon

- **Jogo ativo:** loop a cada 2s (consome comandos, atualiza `lobby_members`, checa prazo de W.O., renova lease).
- **Próximo jogo em ≤ 30 min:** poll a cada 15s.
- **Ocioso:** o bot calcula, numa única consulta, o próximo instante em que algo pode acontecer — `min(COALESCE(lobby_requested_at, scheduled_at − leadMinutes))` dos jogos `SCHEDULED` liberados (anteriores `FINISHED`) e `min(stats_next_attempt_at)` — e dorme até `min(esse instante − 1 min, BOT_IDLE_POLL_MINUTES)`. Com Redis configurado (obrigatório em produção), `BOT_IDLE_POLL_MINUTES` padrão = **360 min** (só uma consulta de segurança a cada 6h); sem Redis (dev/Fase 0), 10 min.
- **Neon entre jogos (ex.: Md3 com um jogo por dia):** durante os dias de espera o bot **não** consulta o Neon a cada poucos minutos — acorda no horário calculado, por wake do Redis ou na consulta de segurança de 6h. Como o Neon suspende o compute após ~5 min sem consultas, o banco fica dormindo quase o tempo todo. Com o padrão antigo (poll a cada 10 min) ele ficaria ligado ~50% do tempo; por isso o padrão mudou.
- **Wake-up rápido:** qualquer ação do site que crie ou antecipe trabalho para o bot (agendar/reagendar jogo, "Criar sala agora", "Recriar sala", comandos, "Desfazer W.O. (rejogar)", ativação do jogo N+1) grava `SET {envPrefix}:bot:wake 1 EX 600` no Upstash Redis; o bot checa essa chave a cada 30s via REST (~86 mil comandos/mês, não toca o Neon) e, se presente, faz `DEL` e consulta o banco imediatamente. Além disso, quando a resposta do `game-sync` traz `nextGameId`, o bot tenta o claim na hora.
- Sem Redis (só dev/Fase 0) vale o poll ocioso de 10 min; nesse modo o site recusa agendar com bot para menos de `leadMinutes + 10 min` à frente, e "Criar sala agora" pode levar até 10 min para ser atendido.
- **Heartbeat:** ocioso → só no Redis (`{envPrefix}:bot:heartbeat:<id>` `EX 180`, renovado a cada 60s; não acorda o Neon); ativo/próximo → também em `bot_accounts.last_heartbeat_at` a cada 30s. O site considera "online" se a chave Redis existir (fallback: `last_heartbeat_at` < 2× o intervalo).

Claim (uma transação):

```sql
SELECT g.* FROM match_games g
JOIN matches m ON m.id = g.match_id
WHERE g.status = 'SCHEDULED' AND g.bot_enabled AND m.bot_enabled
  AND m.status <> 'FINISHED'
  AND NOT EXISTS (SELECT 1 FROM match_games p
                  WHERE p.match_id = g.match_id AND p.game_number < g.game_number
                    AND p.status <> 'FINISHED')
  AND (g.lobby_requested_at IS NOT NULL
       OR (g.scheduled_at IS NOT NULL AND g.scheduled_at - make_interval(mins => $lead) <= now()))
ORDER BY COALESCE(g.lobby_requested_at, g.scheduled_at)
FOR UPDATE OF g SKIP LOCKED LIMIT 1;
-- depois: UPDATE match_games SET status='CREATING_LOBBY', bot_account_id=$me, claim_attempt=claim_attempt+1,
--         roster_snapshot=$snap, version=version+1 WHERE id=$id AND version=$v;
--         UPDATE bot_accounts SET current_game_id=$id, state='BUSY' WHERE id=$me;
```

Com uma conta só e dois jogos no mesmo horário, o segundo fica em `SCHEDULED` até a conta liberar; o painel mostra "aguardando conta do bot". Como o prazo de W.O. é calculado na **criação da sala** (§8.1), esse atraso nunca gera W.O. injusto.

### 5.3 Criação da sala

`CreateLobby(&CMsgPracticeLobbySetDetails{...})`:

| Campo                                  | Valor                                                                             |
| -------------------------------------- | --------------------------------------------------------------------------------- |
| `GameName`                             | `Tsurus Camp · <TAG_A> vs <TAG_B> · Jogo <n>` (máx. ~40 caracteres; truncar tags) |
| `PassKey`                              | 6 caracteres aleatórios `[a-z0-9]` (`usePassword = true`, D5)                     |
| `ServerRegion`                         | `bot_lobby_config.serverRegion` ou `BOT_DEFAULT_SERVER_REGION` — **Brasil** (D4)  |
| `GameMode`                             | `DOTA_GAMEMODE_CM`                                                                |
| `CmPick`                               | `DOTA_CM_RANDOM` (sem efeito prático com prioridade automática)                   |
| `SelectionPriorityRules`               | `AUTOMATIC` — a moeda/prioridade (e o lado) é decidida no jogo (D3)               |
| `AllowSpectating`                      | `true` (D5)                                                                       |
| `PauseSetting`                         | `UNLIMITED` (D5)                                                                  |
| `DotaTvDelay`                          | `LobbyDotaTV_120` — 2 min (D5)                                                    |
| `Visibility`                           | `UNLISTED` (padrão; com senha)                                                    |
| `SeriesType`                           | Md1 → 0; Md3 → 1; Md5 → 2 (Md2 → 0)                                               |
| `RadiantSeriesWins` / `DireSeriesWins` | vitórias atuais dos times (inclui jogos ganhos por W.O.) conforme o lado de slot  |
| `FillWithBots`, `AllowCheats`          | `false`                                                                           |

Em seguida: `JoinLobbyTeam` para o **pool/unassigned** (o bot nunca ocupa slot de jogador), `JoinChatChannel` do canal da lobby (nome/tipo exato confirmado na Fase 0), grava `lobby_id`, `lobby_name`, `lobby_password`, `lobby_created_at`, `walkover_deadline_at`, `observation_continuous = true`, status `WAITING_PLAYERS`, e `InviteLobbyMember` para os 10 `steam_id64` do snapshot. Notifica o site.

Se o `CreateLobby` falhar porque a conta **já está em outra lobby** (cache já tem `CSODOTALobby`): se o `LobbyId` não corresponde a nenhum jogo ativo desta conta, `DestroyLobby` (se líder) ou `AbandonLobby`, espera o cache limpar e tenta de novo.

### 5.4 Snapshot do elenco

No claim o bot lê `bot_player_steam` para `team_id IN (teamA, teamB)` e congela `roster_snapshot`. Regras: exatamente 5 por time (sem substitutos, D10); todos `BOT_READY` (D8); capitão = `teams.captain_player_id`. Falhou → `ERROR (STEAM_MISSING | ROSTER_INCOMPLETE)` com a lista de nicks em `last_error_message`. Mudanças de elenco depois do claim (ex.: admin trocou um jogador) exigem "Recriar sala".

### 5.5 Verificação de lados, presença e convites

A cada atualização do cache da lobby (`GetCache().SubscribeType(cso.Lobby)`), o bot recalcula `lobby_members`:

- **Jogador do snapshot no time certo** (time A no lado `team_a_lobby_side`, time B no oposto) → `OK`.
- **No time errado** → `WRONG_SIDE`: mensagem no chat `"<nick>, seu time é <TAG> — vá para <Radiant|Dire>"`; se continuar errado após `BOT_WRONG_SIDE_GRACE_SECONDS` (padrão 20s), `KickLobbyMemberFromTeam` (volta para o pool, não sai da sala).
- **No pool/espectador/coach** → `IN_LOBBY_UNASSIGNED` (lembrete no chat a cada 60s).
- **Convite pendente** (`PendingInvites`) → `INVITED`; **fora e sem convite** → reconvida automaticamente a cada 2 min (no máx. 5 vezes) e via comando `REINVITE`.
- **Estranho em slot de jogador** (Steam ID fora do snapshot) → mensagem + `KickLobbyMemberFromTeam` imediato. Estranho no pool/espectador é tolerado (casters, admin).
- Alterações de `lobby_members` notificam o site com **debounce de 2s**.

**Time presente** (regra do W.O., D2-b): os **5 jogadores cadastrados** do time estão na sala **no lado certo** (`OK`). `!pdg` **não** conta para presença. Um estranho ocupando slot do time não torna o time ausente (ele é removido do slot).

**Avisos de prazo:** em `walkover_deadline_at − noShowWarningMinutes` (padrão 5 min) e a 1 min do prazo, se algum time estiver incompleto: `"W.O. em <n> min: <TAG> incompleto (faltam: <nicks>)"`.

### 5.6 Comandos de chat

Autor identificado pelo Steam ID do `events.ChatMessage`. Mensagens fora de comando são ignoradas.

| Comando     | Quem                                                               | Efeito                                                                                                                                                                                                                                                                                                                               |
| ----------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `!pdg`      | Capitão do time A ou B (`teams.captain_player_id` → Steam efetiva) | Em `WAITING_PDG`: grava `pdg_team_X_at`, responde `"<TAG> pronto (1/2)"`; com os dois → `COUNTDOWN`. Em `WAITING_PLAYERS`: responde `"time incompleto: faltam <nicks> / lado errado: <nicks>"` e **não** registra. Repetido: ignora com `"<TAG> já deu !pdg"`. De não-capitão: `"apenas o capitão <nick> pode dar !pdg pelo <TAG>"`. |
| `!cancelar` | **Qualquer um dos dois capitães** (D6)                             | Em `COUNTDOWN`: volta a `WAITING_PDG` e zera os dois PDGs. Em `WAITING_PDG`: retira o PDG do próprio time. **Não destrói a sala** — cancelar a sala é ação do admin no site.                                                                                                                                                         |
| `!status`   | Qualquer pessoa na sala                                            | Resume: faltando, lado errado, PDGs, prazo do W.O. Rate limit 1 resposta / 10s.                                                                                                                                                                                                                                                      |
| `!ajuda`    | Qualquer pessoa                                                    | Lista os comandos.                                                                                                                                                                                                                                                                                                                   |

Contagem: mensagens em 10, 5, 3, 2, 1 (evita limite de flood do chat — confirmar na Fase 0) e `"valendo! boa partida"`, depois `LaunchLobby()`. A cada tick o bot reconfere o roster; qualquer quebra cancela.

### 5.7 Durante e depois do jogo

- O bot **permanece na lobby** (pool) durante a partida para receber `GameState`, `MatchId` e `MatchOutcome` (comportamento a confirmar na Fase 0; senão, cai em `RESULT_PENDING` por match id).
- Notifica o site ao entrar em `IN_PROGRESS` → o site marca a série `LIVE` (reusa a lógica de `setMatchLiveAction`), o que **fecha o bolão** daquela partida no launch do jogo 1 (D9).
- **Lado real:** com prioridade automática, o time pode escolher Radiant/Dire **dentro do jogo**, então o lado de slot da lobby pode não ser o lado real. O vencedor é mapeado por **Steam ID**: o bot lê os membros da lobby após o início (time real) e, se necessário, os `account_id` dos jogadores no match details; o lado com maioria de IDs do time A é o lado do time A. Grava `radiant_team_id`.
- Ao `MatchOutcome` vencedor → `FINISHED`, `winner_team_id`, `radiant_win`, `ended_at`, `result_source = BOT_LOBBY`, `stats_status = PENDING`; `LeaveLobby`/`DestroyLobby`; libera a conta (`current_game_id = null`, `IDLE`); notifica o site. Se a série não acabou e o próximo jogo é "logo após o anterior" (ou tem horário já vencido), a resposta traz `nextGameId` e o bot cria a sala **na hora**; se tem horário futuro, o bot volta ao modo ocioso até `scheduled_at − leadMinutes` (§7).
- **Kills e duração** não vêm da lobby: o stats worker busca imediatamente (§8.4). O site aplica a série assim que o vencedor é conhecido, com kills `0` provisórias se ainda não houver dados, e reaplica quando chegarem (§6.2).

### 5.8 Casar jogadores anônimos (fase 2)

Fontes podem retornar `account_id` nulo/`4294967295` para perfis com dados privados. Ordem de casamento:

1. `account_id` = `roster_snapshot.steamAccountId32` → `player_id`.
2. Restantes: por **lado real + `player_slot`** usando o slot que o bot registrou para cada Steam ID na lobby no momento do launch (`lobby_members.slot`), corrigido pela troca de lado se houve.
3. Sobrou ambiguidade → `player_id = null`, `stats_status = PARTIAL`; admin pode associar manualmente (fase 2).

---

## 6. Integração com o Site

### 6.1 Endpoint interno `POST /api/internal/bot/game-sync`

- **Auth:** `Authorization: Bearer <BOT_INTERNAL_TOKEN>` comparado com `timingSafeEqual`; 401 caso contrário. Em previews protegidos, o bot envia `x-vercel-protection-bypass` (mesma estratégia do QStash na Spec 03).
- **Entrada:** `{ gameId: string; reason: "STATE_CHANGED" | "MEMBERS_CHANGED" | "RESULT" | "WALKOVER" | "NO_SHOW" | "STATS"; version: number }`.
- **Processamento (uma transação):**
  1. Carrega `match_games` + `matches` + `tournaments`.
  2. Se `status = IN_PROGRESS` e série não `LIVE` → série `LIVE`.
  3. Se há jogos `FINISHED` (inclusive W.O.) cujo resultado ainda não está refletido (`series_applied_at` null ou `updated_at > series_applied_at`) → `applySeriesFromGames` (§6.2).
  4. Se o jogo atual terminou (`FINISHED`): série **não** decidida → ativa o jogo N+1 conforme o modo dele (§7) — o `applySeriesFromGames` também reabre linhas `CANCELLED (NOT_NEEDED / SUPERSEDED)` se necessário; série **decidida** → jogos restantes não iniciados viram `CANCELLED (NOT_NEEDED)`.
  5. `CANCELLED (NO_SHOW_BOTH)`, `no_show_alerted_at` novo ou `SCHEDULE_PASSED` → o evento leva `adminAlert` (badge no painel do admin).
  6. `recordTournamentEventInTx` com `match_game_updated` (e `match_updated` quando a série mudou).
  7. Após commit: `publishTournamentEvent` + `revalidatePath` (mesmos caminhos de `revalidateMatchPaths`) + wake no Redis se criou/reabriu jogo.
- **Saída:** `200 { ok: true, seriesApplied: boolean, nextGameId?: string }` (`nextGameId` só quando o próximo jogo foi ativado para sala imediata); `409 { code: "CASCADE_CONFLICT" }` quando o resultado exigiria `confirmCascade` — o site grava `match_games.status_reason = 'CASCADE_CONFLICT'` e o painel pede ação do admin (o bot não tenta de novo para esse motivo).
- Idempotente: chamar N vezes produz o mesmo estado (apenas eventos extras).

### 6.2 Reaproveitamento da lógica de resultado e regra do W.O. por jogo (`src/features/match`)

Hoje `recordMatchResultAction` (em `match-actions.ts`) faz `requireAdmin()` + validação + transação (grupos: update direto; playoffs: `applyPlayoffMatchMutation` com cascata + status do campeonato) + `buildMatchUpdatedEventInTx`. Refatoração (sem mudar comportamento):

- Novo `src/features/match/match-result-core.ts` (`import "server-only"`):
  - `applyMatchResultInTx(tx, { tournamentId, matchId, scoreTeamA, scoreTeamB, killsTeamA, killsTeamB, isWalkover, confirmCascade }, now)` — corpo atual da transação de `recordMatchResultAction`, sem auth.
  - `revertMatchResultInTx(tx, { tournamentId, matchId, confirmCascade }, now)` — corpo atual de `adminRevertMatchAction` (grupos: zera; playoffs: `applyPlayoffMatchMutation` `REVERT` com cascata).
  - `setMatchLiveInTx(tx, ...)` — idem para `setMatchLiveAction`.
  - `applySeriesFromGames(tx, matchId, now, { confirmCascade = false })` — abaixo.
- `recordMatchResultAction`, `adminRevertMatchAction` e `setMatchLiveAction` passam a chamar o core. `validateMatchScore` **não muda**.

**`applySeriesFromGames` — regra exata:**

1. Lê os jogos `FINISHED` da série (ignora `CANCELLED`, `ERROR` e não-finais).
2. `scoreA/B` = número de jogos vencidos por cada time, **contando jogos W.O. como vitória do time presente**.
3. `killsA/B` = soma de `kills_team_a/b` dos jogos (null conta 0; jogos W.O. contribuem 0 por construção).
4. `winsNeeded = ceil(bestOf/2)`; Md2 é "decidida" com 2 jogos finalizados.
5. **`seriesIsWalkover`** = série decidida **e** todos os jogos finalizados da série são W.O. **e** o placar é `winsNeeded–0` (Md2: `2–0`). Consequências:
   - Md1 com o único jogo W.O. → série W.O. (`1–0`).
   - Md3 com W.O. nos jogos 1 e 2 para o mesmo time → série W.O. (`2–0`).
   - Qualquer série com ao menos um jogo disputado, ou W.O. para lados diferentes (ex.: Md3 `2–1` só de W.O.s; Md2 `1–1` de W.O.s) → `is_walkover = false`, kills = soma dos jogos disputados (0 se nenhum).
   - Isso respeita `chk_matches_walkover_kills_zero` (kills da série são 0 quando `is_walkover = true`, pois todos os jogos foram W.O.) e as regras de `validateMatchScore` (W.O. exige `winsNeeded–0`; Md2 W.O. não aceita `1–1`).
6. **Série decidida:**
   - série ainda não `FINISHED` → `applyMatchResultInTx({ scoreA, scoreB, killsA, killsB, isWalkover: seriesIsWalkover, confirmCascade })`;
   - já `FINISHED` com **mesmo placar, vencedor e `is_walkover`** → atualiza só `kills_team_a/b` em `matches` (sem reexecutar cascata) e emite `match_updated`;
   - placar/vencedor mudou → retorna `CASCADE_CONFLICT` (resolvido pelo admin; ver também "Desfazer W.O.").
7. **Série em andamento:** `UPDATE matches SET score_team_a, score_team_b, kills_team_a, kills_team_b, status = 'LIVE'` (inclusive quando o placar parcial veio só de W.O., ex.: Md3 com W.O. no jogo 1 → `1–0` ao vivo; isso também fecha o bolão da série) e emite `match_updated`. Linhas `CANCELLED (NOT_NEEDED / SUPERSEDED)` que voltaram a ser necessárias são reabertas para `SCHEDULED` (preservando modo e horário).
8. **Jogos não necessários:** quando a série fica decidida (passo 6), os jogos ainda `SCHEDULED` (ou `ERROR`/`CANCELLED` não finais de outro motivo) viram `CANCELLED (NOT_NEEDED)`; se algum tivesse sala aberta, enfileira `CANCEL` (na prática não ocorre, pois o claim exige o jogo anterior `FINISHED`).
9. Grava `series_applied_at = now()` nos jogos considerados.

**Impactos em classificação, chaveamento e bolão:**

- **Standings (grupos):** `computeGroupStandings` já usa `matches.winnerTeamId` e soma `killsTeamA/B` (zerando quando `isWalkover`). Como os jogos W.O. entram com 0 kills, o `totalKills` do time é a soma só dos jogos disputados — com ou sem a flag na série. Vitórias/pontos não mudam de regra.
- **Chaveamento (playoffs):** `applyPlayoffMatchMutation` recebe o vencedor da série; o `isWalkover` da série é só informativo. Nada muda no avanço.
- **Bolão:** série decidida por W.O. tem vencedor e conta normalmente no ranking de acertadores (comportamento atual de W.O. manual).
- **Exibição:** a série mostra "W.O." quando `matches.is_walkover`; cada jogo mostra "W.O." quando `match_games.is_walkover` (ex.: "Jogo 2 — W.O. para TAG").

**Resultado manual da série** (formulário atual) continua valendo e tem precedência: ao salvar, o site enfileira `CANCEL` para qualquer jogo ativo da série e marca jogos `SCHEDULED` como `CANCELLED (MANUAL_RESULT)`. **Reverter** a série pelo botão existente não mexe em `match_games` no MVP (histórico); o admin relança o resultado ou corrige um jogo com `recordGameResultAction`.

### 6.3 Server Actions do admin (`src/features/match/match-actions.ts`)

Todas com `requireAdmin()`, Zod, retorno `MatchMutationResult`, evento SSE + `revalidatePath`:

| Action                       | Entrada                                                                                                                                             | Regras                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scheduleMatchAction`        | `{ tournamentId, matchId, botEnabled, games: { gameNumber, mode: "AT_TIME" \| "AFTER_PREVIOUS", scheduledAtLocal: "YYYY-MM-DDTHH:mm" \| null }[] }` | Converte de São Paulo para UTC. Times definidos, série não `FINISHED`. Na primeira vez cria as linhas de **todos** os jogos possíveis (`bestOf`; Md2 = 2) — jogos omitidos no input = `AFTER_PREVIOUS`. Jogo 1 obrigatoriamente `AT_TIME` com data; grava também `matches.scheduled_at`. Nas vezes seguintes, aplica as mesmas regras de `scheduleMatchGameAction` a cada jogo alterado. Com bot: horário ≥ `now + leadMinutes` para jogos `AT_TIME` ainda não iniciados. Desligar bot: cancela jogos `SCHEDULED`; com sala ativa exige cancelar antes. Retorna `steamWarnings: { playerId, nickname, teamId }[]` (jogadores `STEAM_PENDING`) — **aviso ao salvar**; o bot recusa criar a sala enquanto houver pendência (D8). Grava wake no Redis. Sem bot, as linhas são criadas com `bot_enabled = false` (só exibição dos horários). |
| `scheduleMatchGameAction`    | `{ gameId, mode: "AT_TIME" \| "AFTER_PREVIOUS", scheduledAtLocal: "YYYY-MM-DDTHH:mm" \| null }`                                                     | Agenda/reagenda **qualquer jogo ainda não iniciado** da série, inclusive antes de o jogo anterior acontecer. Estados aceitos: `SCHEDULED` (não assumido pelo bot), `ERROR`, `CANCELLED` (exceto `NOT_NEEDED`); jogo com sala aberta exige "Cancelar sala" antes. Regras: jogo 1 só `AT_TIME`; `AT_TIME` exige data ≥ `now + leadMinutes` (ou wake) e **ordem cronológica** — data estritamente maior que a do último jogo anterior com data `AT_TIME` e menor que a do próximo jogo `AT_TIME` posterior; reagendar o jogo 1 atualiza `matches.scheduled_at`. Efeitos: grava modo/horário, limpa `lobby_requested_at` e campos de sala, volta a `SCHEDULED`. Se o modo for `AFTER_PREVIOUS` e o jogo anterior já estiver `FINISHED`, ativa na hora (`scheduled_at = now`, `lobby_requested_at = now`; exige bot online). Wake no Redis.   |
| `createLobbyNowAction`       | `{ gameId }`                                                                                                                                        | Jogo `SCHEDULED` (ou `ERROR`/`CANCELLED` = "Recriar sala": zera campos de lobby e volta a `SCHEDULED`). Grava `lobby_requested_at = now()` + wake. Exige bot online. Não altera `scheduled_at` (o prazo do W.O. continua respeitando o horário oficial, §8.1).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `sendBotCommandAction`       | `{ gameId, command: "CANCEL" \| "FORCE_START" \| "REINVITE" }`                                                                                      | Valida estado compatível; insere em `match_game_commands`. `FORCE_START` só em `WAITING_PLAYERS`/`WAITING_PDG` com confirmação explícita na UI (pula roster e PDG).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `setGameDotaMatchIdAction`   | `{ gameId, dotaMatchId }`                                                                                                                           | Fallback: valida numérico, grava `dota_match_id`, `status = RESULT_PENDING`, `stats_status = PENDING`, insere `FETCH_RESULT`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `recordGameResultAction`     | `{ gameId, winnerTeamId, isWalkover, killsTeamA, killsTeamB, durationSeconds?, confirmCascade }`                                                    | Lançamento manual por jogo (inclui **W.O. manual do jogo**, com kills 0 e duração null): `FINISHED`, `ADMIN_MANUAL`, enfileira `CANCEL` se houver sala; chama `applySeriesFromGames`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `revertGameWalkoverAction`   | `{ gameId, mode: "REPLAY" \| "VOID", confirmCascade }`                                                                                              | Desfaz o W.O. de um jogo (automático ou manual). Regras abaixo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `updateBotLobbyConfigAction` | `{ tournamentId, config: BotLobbyConfig }`                                                                                                          | Zod com os enums/limites de §3.2.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

**`revertGameWalkoverAction` — regras (uma transação):**

1. O jogo precisa estar `FINISHED` com `is_walkover = true`.
2. **Jogos posteriores** da série (`game_number > N`): se algum está `IN_PROGRESS`, `RESULT_PENDING` ou `FINISHED` → erro `LATER_GAMES_STARTED` ("desfaça ou corrija primeiro os jogos seguintes"). Os que estão com sala aberta sem launch são cancelados (`CANCEL` enfileirado; status `CANCELLED (SUPERSEDED)`) e reabertos depois, quando a série precisar deles (§6.2 passo 7). Os que estão `SCHEDULED` ficam como estão, com modo e horário preservados — o claim só os libera quando o jogo N terminar de novo.
3. **Série já `FINISHED`:** chama `revertMatchResultInTx` (mesmo fluxo do botão "Reverter"). Nos playoffs, se houver confrontos seguintes afetados e `confirmCascade = false`, retorna `CASCADE_CONFLICT` com `impactedBracketSlots` e a UI pede confirmação — exatamente como o "Reverter" atual.
4. Limpa o resultado do jogo: `is_walkover = false`, `winner_team_id`, kills, `ended_at`, `result_source` = null.
5. `mode = REPLAY` → `SCHEDULED` + `lobby_requested_at = now()` (sala recriada na hora, com novo prazo de W.O.); `mode = VOID` → `CANCELLED (WALKOVER_REVERTED)` (admin agenda depois ou lança manualmente).
6. `applySeriesFromGames` recalcula o placar parcial (série volta a `LIVE`, ou `READY` se não sobrar nenhum jogo finalizado); log `WO_REVERTED`; evento `match_game_updated` + `match_updated`; wake se `REPLAY`.

### 6.4 Queries (`src/features/match/match-queries.ts`)

- `getMatchSteamReadiness(matchId)` → por time, lista de jogadores com `botLobbyReady` (via `resolveEffectivePlayerSteamFields`), para o aviso de Steam faltando.
- `getMatchGamesAdmin(matchId)` → `MatchGameAdminDTO[]`.
- `getCaptainLobbyAccess(sessionUserId)` → `CaptainLobbyAccessDTO[]` dos jogos ativos em que o usuário é capitão de um dos times (senha da sala, D5).
- `getBotAccountsStatus()` → `BotAccountStatusDTO[]`.
- `getTournamentMatchesPublic` (snapshot) passa a incluir `scheduledAt`, `botEnabled`, `games` e `nextGame`.

---

## 7. Séries Md2/Md3/Md5 — Horário de Cada Jogo e Próximos Jogos (D3)

**Modelo:** ao agendar a série, o site cria **uma linha de `match_games` por jogo possível** (Md1 = 1, Md2 = 2, Md3 = 3, Md5 = 5). Cada jogo tem seu `schedule_mode`:

| Modo             | Uso                                                       | `scheduled_at`                                 | Quando o bot cria a sala                                                                |
| ---------------- | --------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------- |
| `AT_TIME`        | Jogo 1 (obrigatório) e jogos seguintes com data combinada | Data/hora informada pelo admin                 | `scheduled_at − leadMinutes`, **desde que os jogos anteriores estejam `FINISHED`**      |
| `AFTER_PREVIOUS` | Padrão dos jogos 2+ ("logo após o jogo anterior")         | null até o anterior terminar; então `ended_at` | Imediatamente após o fim do jogo anterior (`lobby_requested_at = now()` + `nextGameId`) |

Por que criar todas as linhas no agendamento (e não no fim de cada jogo): o admin precisa ver e editar o horário do jogo 2 ou 3 **antes** de o jogo 1 acontecer (ex.: Md3 com um jogo por dia), e o bot precisa de uma fonte única de verdade para o horário de cada jogo. O custo é ter linhas que podem não ser usadas — resolvido com `CANCELLED (NOT_NEEDED)`.

**Ao terminar o jogo N (disputado ou W.O.) sem série decidida** (`game-sync`):

- Jogo N+1 `AFTER_PREVIOUS` → `scheduled_at = ended_at` do jogo N, `lobby_requested_at = now()`; o bot assume na hora e convida os jogadores ainda no pós-jogo.
- Jogo N+1 `AT_TIME` com data **futura** → nada muda: fica `SCHEDULED` e segue o fluxo normal (sala `leadMinutes` antes, prazo de W.O. = `scheduled_at + 10 min`). O bot volta ao modo ocioso sem manter o Neon acordado (§5.2).
- Jogo N+1 `AT_TIME` com data **já vencida** (o jogo N atrasou além do horário do N+1) → tratado como imediato (`lobby_requested_at = now()`), `status_reason = SCHEDULE_PASSED`, alerta no painel do admin. Prazo de W.O. = `lobby_created_at + 10 min`.

**Série decidida antes do último jogo** (ex.: Md3 em 2–0, Md5 em 3–0/3–1): os jogos restantes não iniciados viram `CANCELLED (NOT_NEEDED)` e somem de "próximo jogo" nas telas. Se a série voltar a ficar indefinida (desfazer W.O., correção de resultado), essas linhas são reabertas para `SCHEDULED` com modo e horário preservados.

**Ordem dos jogos:** o claim exige que todos os jogos anteriores estejam `FINISHED`. Assim, um jogo 2 marcado para amanhã nunca começa antes de o jogo 1 terminar; se o horário dele chegar com o jogo 1 ainda pendente (ex.: jogo 1 cancelado e não reagendado), o painel mostra `PREVIOUS_GAME_PENDING` e o admin reagenda.

**Demais regras:**

- **Lados:** o time A fica sempre nos slots Radiant da sala (`team_a_lobby_side = RADIANT`); o lado real é escolhido pela moeda no jogo (`SelectionPriorityRules = AUTOMATIC`). Sem regra "perdedor escolhe".
- `SeriesType`, `RadiantSeriesWins`/`DireSeriesWins` refletem o placar parcial (jogos W.O. inclusos).
- Md2 (grupos): sempre 2 jogos (nenhum vira `NOT_NEEDED`).
- `matches.scheduled_at` continua sendo o horário do jogo 1; o bolão fecha no launch do jogo 1 (D9), mesmo que os jogos seguintes sejam em outros dias.

---

## 8. Casos de Erro e Recuperação

### 8.1 Não comparecimento e W.O. automático por jogo (D2)

**Prazo** (`walkover_deadline_at`, gravado na criação da sala):

- **Todos os jogos:** `max(scheduled_at, lobby_created_at) + noShowWalkoverMinutes` (padrão 10).
  - Sala criada no horário normal (`leadMinutes` antes de um jogo `AT_TIME`): prazo = `scheduled_at + 10 min`.
  - Jogo `AFTER_PREVIOUS`: `scheduled_at` = `ended_at` do anterior, logo o prazo vira `lobby_created_at + 10 min`.
  - Sala nascida **depois** do horário oficial (bot ocupado, recriação, GC instável, horário específico já vencido, jogo anterior atrasado): prazo = `lobby_created_at + 10 min` — sempre há 10 min de sala aberta antes de qualquer W.O.
  - "Criar sala agora" antes do horário de um jogo `AT_TIME` não antecipa o prazo: continua `scheduled_at + 10 min`.
- Recriar a sala (ou rejogar após desfazer W.O.) recalcula o prazo a partir da nova sala.

**Avaliação no prazo** (uma única vez, no instante do prazo; o bot está em loop de 2s):

| Situação no prazo                                                     | Ação do bot                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Observação **contínua** e **exatamente um** time presente             | **W.O. do jogo** para o time presente: `FINISHED`, `is_walkover = true`, `winner_team_id`, kills 0/0, `duration_seconds = null`, `ended_at = now`, `result_source = BOT_WALKOVER`, `stats_status = NONE`. Chat: `"W.O. para <TAG> — <TAG2> incompleto"`. `DestroyLobby`, libera a conta, `game-sync` (`reason = WALKOVER`). |
| Observação contínua e **nenhum** time presente                        | `DestroyLobby`, `CANCELLED`, `status_reason = NO_SHOW_BOTH`, alerta ao admin, que decide (reagendar, "Criar sala agora", W.O. manual, resultado manual).                                                                                                                                                                    |
| **Os dois** times presentes (sem `!pdg`, ou em contagem)              | Nenhum W.O. Em `WAITING_PDG` grava `no_show_alerted_at` (alerta "times completos aguardando !pdg"). A sala segue aberta.                                                                                                                                                                                                    |
| Observação **interrompida** (qualquer caso acima com um time ausente) | **Não** aplica W.O. nem cancela: `status_reason = WO_BLOCKED_<motivo>`, `no_show_alerted_at`, log `WO_BLOCKED`, chat `"prazo encerrado — o admin vai decidir"`. A sala segue aberta até o admin agir.                                                                                                                       |

Depois do prazo o bot não avalia W.O. de novo para aquela sala: o jogo segue o fluxo normal (`!pdg` ainda funciona) ou aguarda o admin.

**Observação contínua (D2-e):** `observation_continuous` nasce `true` na criação da sala e vira `false` (com `observation_broken_reason`) se, entre a criação e o prazo, ocorrer qualquer um destes eventos:

- desconexão da Steam (`STEAM_DISCONNECTED`) ou perda de sessão do GC (`GC_UNAVAILABLE`), mesmo que reconecte depois;
- reinício do processo / reanexação (`BOT_RESTARTED`);
- resposta de erro do GC a `InviteLobbyMember` para qualquer jogador do snapshot (`INVITE_FAILED`);
- a lobby sumir do cache / ser recriada (`LOBBY_LOST`) — uma sala recriada recomeça com observação nova.

**O admin sempre pode desfazer** um W.O. de jogo (`revertGameWalkoverAction`, §6.3), com efeito na série e na cascata dos playoffs; e pode aplicar W.O. manual de jogo (`recordGameResultAction` com `isWalkover`).

### 8.2 Bot cai ou reinicia (reanexação)

Na subida, após GC pronto, para cada jogo com `bot_account_id = eu` em estado ativo (em todos os casos, se ainda antes do prazo do W.O., `observation_continuous = false`, `BOT_RESTARTED`):

| Estado no banco                                                    | Cache da conta tem lobby? | Ação                                                                                                                                                                                 |
| ------------------------------------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CREATING_LOBBY` / `WAITING_PLAYERS` / `WAITING_PDG` / `COUNTDOWN` | sim, `LobbyId = lobby_id` | Reanexa: reentra no chat, recalcula membros; PDGs persistidos são mantidos, **exceto** `COUNTDOWN`, que volta a `WAITING_PDG` com mensagem "contagem reiniciada, deem !pdg de novo". |
| idem                                                               | não (ou outra lobby)      | Abandona a lobby estranha; volta para `SCHEDULED` com `lobby_requested_at = now()` e recria (nova tentativa, novo prazo e observação nova; máx. 3 → `ERROR`).                        |
| `IN_PROGRESS`                                                      | sim                       | Reanexa e aguarda `MatchOutcome`.                                                                                                                                                    |
| `IN_PROGRESS`                                                      | não                       | `RESULT_PENDING` (busca por `dota_match_id`; se nulo → `ERROR (MATCH_ID_UNKNOWN)`, admin informa o match id).                                                                        |
| `CANCELLED` com `lobby_id` e lobby ainda no cache                  | sim                       | `DestroyLobby`.                                                                                                                                                                      |

Notificações com `site_sync_pending = true` são reenviadas na subida.

### 8.3 Steam / GC fora do ar

- Reconexão com backoff exponencial (1s → 60s). `bot_accounts.state = GC_UNAVAILABLE`. Qualquer queda marca a observação do jogo ativo como interrompida (§8.1) — **nunca** há W.O. automático após instabilidade.
- Jogo em `SCHEDULED` cuja hora de criar passou e GC indisponível: segue tentando até `scheduled_at + noShowWalkoverMinutes`; depois `ERROR (GC_UNAVAILABLE)` + alerta. Fallback: os capitães criam a sala manualmente e o admin informa o match id (`setGameDotaMatchIdAction`) ou lança o resultado.
- Durante `IN_PROGRESS`, queda do GC não afeta o jogo (roda no servidor da Valve); ao voltar, reanexa (§8.2).

### 8.4 Resultado e dados indisponíveis

Ordem de fontes (configurável por `BOT_STATS_SOURCES`, padrão `opendota,gc,steamapi`). No MVP buscam-se apenas **vencedor (se ainda não conhecido), kills por time e duração** (D1):

1. **OpenDota** `GET https://api.opendota.com/api/matches/{id}` (com `OPENDOTA_API_KEY` se houver). Se 404/sem dados, `POST /api/request/{id}` uma vez para pedir o parse. `radiant_win`, `duration`, `radiant_score`/`dire_score` costumam vir antes do parse completo.
2. **GC `RequestMatchDetails(matchId)`** via go-dota2 (exige o bot online; limite de taxa do GC).
3. **Steam Web API** `IDOTA2Match_570/GetMatchDetails` (exige `STEAM_WEB_API_KEY`; disponibilidade para partidas de lobby privada a confirmar na Fase 0).

Backoff entre tentativas: 1, 2, 5, 10, 20, 30 min e depois a cada 60 min até 24h (`stats_next_attempt_at`). Kills por time (via `radiant_score`/`dire_score` mapeados pelo lado real) e duração são gravadas assim que **qualquer** fonte as trouxer. Após 24h: `stats_status = FAILED` (ou `ERROR (RESULT_UNAVAILABLE)` se nem o vencedor existir); admin lança manual. Jogos W.O. não passam por esta etapa.

### 8.5 Outros

| Caso                                                        | Tratamento                                                                                                                                                                                                                      |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Conta do bot já em outra lobby                              | §5.3 (abandona/destrói e recria).                                                                                                                                                                                               |
| Dois jogos no mesmo horário com 1 conta                     | O segundo espera; painel mostra "aguardando conta do bot". O prazo do W.O. só começa quando a sala dele é criada (`max(scheduled_at, lobby_created_at)`). Pool futuro resolve (`bot_accounts` N linhas, um processo por conta). |
| Horário do jogo seguinte chega antes de o anterior terminar | Claim bloqueado pela ordem dos jogos; alerta `PREVIOUS_GAME_PENDING`; sem W.O. (a sala nem é criada).                                                                                                                           |
| Jogador sem convite (offline no Dota)                       | Reconvite automático (§5.5) + botão "Reenviar convites". Fallback: entrar pela lista de salas com a senha, que os **capitães** veem no portal (D5).                                                                             |
| GC recusa um convite                                        | Log `INVITE_FAILED`, observação interrompida (W.O. automático bloqueado neste jogo), alerta ao admin.                                                                                                                           |
| Cascata de playoffs exigiria confirmação                    | `CASCADE_CONFLICT` (§6.1); admin resolve.                                                                                                                                                                                       |
| `!pdg` de capitão sem Steam                                 | Impossível: o claim exige os 10 `BOT_READY`.                                                                                                                                                                                    |
| Site fora do ar                                             | `site_sync_pending`, reenvio 5s → 5 min; dados ficam íntegros em `match_games`. Um W.O. já decidido pelo bot só aparece na série quando o sync passar.                                                                          |

---

## 9. Contratos de Tempo Real (SSE)

Novo membro em `TournamentLiveEvent` (`src/types/realtime.ts`):

```ts
| (BaseSSEEvent & {
    type: "match_game_updated";
    game: MatchGamePublicDTO;
    match: MatchDTO;              // série com scheduledAt, placar parcial e games
  })
```

- Emitido **somente pelo site** (no `game-sync` e nas actions do admin), via `recordTournamentEventInTx` + `publishTournamentEvent`. Mudança de placar da série continua emitindo `match_updated` (standings).
- `sync_snapshot` passa a trazer `scheduledAt`, `botEnabled`, `games` (com horário e modo de cada jogo) e `nextGame` em cada `MatchDTO`. Reagendar um jogo emite `match_game_updated`.
- Volume: debounce de 2s no bot para `MEMBERS_CHANGED`; estimativa de 20–60 eventos por jogo.
- Painel do admin: ao receber `match_game_updated`, o componente cliente busca `MatchGameAdminDTO` (senha, observação, logs, erros) por uma query admin — esses dados **não** trafegam no SSE público. O portal do capitão busca `CaptainLobbyAccessDTO` da mesma forma.
- Status online do bot: incluído no payload admin; sem evento próprio no MVP (o painel faz refresh a cada 30s enquanto houver jogo ativo).

---

## 10. Telas (UI/UX)

### 10.1 Administrador — `/admin/t/[slug]` › Partidas & Playoffs

- **Agendar** em cada série — formulário **por jogo**, com chave **"Usar bot de sala"** para a série:
  - **Jogo 1:** data/hora "(horário de Brasília)" obrigatória.
  - **Jogos 2..N** (aparecem conforme Md3/Md5; Md2 mostra o jogo 2): seletor **"Logo após o jogo anterior"** (padrão) ou **"Data/horário específico"** (abre o campo de data). Validação de ordem cronológica no cliente e no servidor.
  - Cada jogo ainda não iniciado tem botão **"Reagendar"** (inclusive antes de o jogo anterior acontecer); jogos `NOT_NEEDED` aparecem riscados como "não necessário".
  - Ao ligar o bot, bloco de aviso listando, por time, os jogadores **"Steam pendente"** com link para `/admin/players` (badge `BotLobbyReadyBadge` da Spec 05b). Texto: "o bot não criará a sala enquanto todos não estiverem Prontos para Lobby Bot".
- **Status ao vivo** por jogo: badge do estado (Agendada, Criando sala, Aguardando jogadores, Aguardando !pdg, Contagem, Em jogo, Aguardando resultado, Finalizada, Finalizada por W.O., Cancelada, Erro), nome e senha da sala, checklist dos 10 jogadores (OK / convidado / lado errado / fora), PDG de cada capitão, **cronômetro até o prazo do W.O.** com o time incompleto em destaque, indicador **"W.O. automático: ativo / bloqueado (motivo)"**, cronômetro da contagem, match id com links OpenDota/Dotabuff, alertas (ambos ausentes, times completos sem !pdg, W.O. bloqueado, horário específico vencido, jogo anterior pendente), erro legível.
- **Ações:** Criar sala agora, Cancelar sala, Recriar sala, Reenviar convites, Forçar início (confirmação dupla), Informar match id, Lançar resultado do jogo (vencedor + kills, ou W.O.), **Desfazer W.O.** (escolha "Rejogar agora" ou "Anular jogo"; confirmação de cascata quando necessária), Reprocessar resultado. O formulário atual de placar/W.O./Forçar vencedor da série continua.
- **Indicador do bot** no topo da aba: online/offline, conta ocupada com qual jogo, última batida.
- **Configurações & Fases:** card "Sala automática" com `BotLobbyConfig` (antecedência, prazo do W.O., aviso, região, pausas, espectadores, delay da DotaTV, senha, criação automática do próximo jogo).

### 10.2 Visitante / Jogador / Capitão

- Cards de partida (`/t/[slug]`, Grupos & Playoffs, Bolão): horário da série (jogo 1) e, enquanto a série não acabou, **"Próximo jogo: Jogo 2 — amanhã, 20:00 (horário de Brasília)"** ou **"Jogo 2 — logo após o jogo 1"**; detalhe expansível com o horário/estado de **cada jogo**; estado resumido ("Sala aberta", "Em jogo — Jogo 2", placar parcial, "Jogo 2: W.O. para TAG") e link do jogo no OpenDota após o fim.
- `/portal` (Meu Portal): em "Próximos confrontos", o **próximo jogo** de cada série com seu horário (ou "logo após o jogo anterior") e a lista dos jogos da série + aviso "Você receberá um convite do bot **<persona da conta do bot>** no Dota 2 ~10 min antes. Fique no lado **Radiant/Dire** do seu time. **Tolerância de 10 min: time incompleto leva W.O. do jogo.**" Se o jogador estiver `STEAM_PENDING`: alerta "Peça ao admin para cadastrar sua Steam; sem isso o bot não cria a sala".
- Capitão no `/portal`: vê **nome e senha da sala** enquanto ela existir (D5) e lembrete "digite `!pdg` no chat da sala quando seu time estiver pronto; `!cancelar` interrompe a contagem".

---

## 11. Hospedagem do Serviço

**Escolha (D12):** **Fase 0** roda no PC do usuário (WSL, `go run ./bot/cmd/poc` com `bot/.env` local e ignorado pelo git). **Produção** no **Railway**: um serviço criado a partir do repositório com _Root Directory_ `bot/`, build pelo `bot/Dockerfile`, variáveis de ambiente no painel do Railway, política de reinício automático, 1 réplica.

Requisitos (valem para o Railway e para qualquer troca futura de host):

- **Processo sempre ligado** (sem scale-to-zero/"sleep", sem limite de duração de request); **1 instância por conta de bot**. Deploy "para a antiga, sobe a nova" (o lease cobre sobreposições curtas). Evitar deploy durante jogo (interrompe a observação contínua, §8.1).
- **Rede de saída:** TCP para os servidores CM da Steam (faixa 27015–27050 e/ou WebSocket 443, conforme o transporte do go-steam), HTTPS para `api.opendota.com`, `api.steampowered.com`, o domínio do site, Neon e Upstash. Nenhuma porta de entrada pública obrigatória (só o health check).
- **Recursos:** ~0,1 vCPU, 64–128 MB RAM, disco efêmero (sem estado local; tudo no banco). Se a Fase 0 concluir que o login exige um token persistente renovado pelo próprio bot, avaliar um volume do Railway só para esse arquivo (nunca no banco).
- **Reinício automático** em crash (Railway: restart policy `ALWAYS` ou `ON_FAILURE` com retentativas) e health check em `/readyz` no deploy.
- **Logs** estruturados JSON em stdout (`level`, `gameId`, `lobbyId`, `state`, `event`), visíveis no painel do Railway, sem senha, shared secret, token, PassKey ou `BOT_INTERNAL_TOKEN`.
- **Imagem:** `bot/Dockerfile` multi-stage → binário estático em distroless (~20 MB).
- **Fuso:** irrelevante (tudo UTC).
- **Não rodar** o PoC do PC e o serviço do Railway ao mesmo tempo com a mesma conta (o lease bloqueia o serviço; o PoC da Fase 0 não usa o banco, então a Steam derrubaria um dos dois).

### 11.1 Variáveis de ambiente do bot

| Variável                                                                                                          | Obrig.          | Descrição                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                                                    | sim             | Neon **unpooled**; idealmente com a role `tsurus_bot`.                                                                       |
| `BOT_ACCOUNT_KEY`                                                                                                 | sim             | `bot_accounts.id` (ex.: `main`).                                                                                             |
| `STEAM_BOT_USERNAME` / `STEAM_BOT_PASSWORD`                                                                       | sim             | Credenciais da conta do bot. **Nunca no banco.**                                                                             |
| `STEAM_BOT_SHARED_SECRET`                                                                                         | depende         | Base64 do Steam Guard móvel (gera o TOTP). Usado se a Fase 0 escolher login por senha + TOTP.                                |
| `STEAM_BOT_REFRESH_TOKEN`                                                                                         | depende         | Token de login reutilizável. Usado se a Fase 0 escolher essa estratégia (ex.: shared secret indisponível no app do celular). |
| `SITE_BASE_URL`                                                                                                   | sim             | Ex.: `https://<site>`.                                                                                                       |
| `BOT_INTERNAL_TOKEN`                                                                                              | sim             | Mesmo valor configurado na Vercel.                                                                                           |
| `VERCEL_AUTOMATION_BYPASS_SECRET`                                                                                 | não             | Para previews protegidos.                                                                                                    |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`                                                             | sim em produção | Wake-up rápido e heartbeat ocioso (§5.2); é o que permite o Neon dormir entre jogos. Opcional só em dev/Fase 0.              |
| `REDIS_ENV_PREFIX`                                                                                                | não             | Prefixo igual ao `VERCEL_ENV` do site (padrão `production`).                                                                 |
| `OPENDOTA_API_KEY` / `STEAM_WEB_API_KEY`                                                                          | não             | Fontes de resultado.                                                                                                         |
| `BOT_STATS_SOURCES`                                                                                               | não             | Padrão `opendota,gc,steamapi`.                                                                                               |
| `BOT_DEFAULT_SERVER_REGION`                                                                                       | não             | Padrão Brasil (valor numérico do enum confirmado na Fase 0).                                                                 |
| `BOT_LEAD_MINUTES`, `BOT_NO_SHOW_WALKOVER_MINUTES`, `BOT_NO_SHOW_WARNING_MINUTES`, `BOT_WRONG_SIDE_GRACE_SECONDS` | não             | Defaults 10/10/5/20 (os três primeiros sobrescritos por `bot_lobby_config` do campeonato).                                   |
| `BOT_IDLE_POLL_MINUTES`                                                                                           | não             | Consulta de segurança no modo ocioso: padrão 360 com Redis, 10 sem Redis.                                                    |
| `HEALTH_PORT`                                                                                                     | não             | Padrão 8080 (no Railway, usar a `PORT` injetada se definida).                                                                |
| `LOG_LEVEL`                                                                                                       | não             | Padrão `info`.                                                                                                               |

Na Vercel: adicionar `BOT_INTERNAL_TOKEN` (Production e Preview).

---

## 12. Plano de Execução

### T0 — Configuração do repositório (Orquestrador)

`.vercelignore`, `globalIgnores` do ESLint, `.prettierignore`, `.gitignore` (`bot/.env*`), fronteira de agente para `bot/**` no hook, `BOT_INTERNAL_TOKEN` na Vercel.

### Fase 0 — Prova de conceito do bot Go isolado (`bot/cmd/poc`, no PC do usuário/WSL, sem banco nem site)

Escopo: `bot/.env` com credenciais + `POC_INVITE_STEAM_IDS` (2 IDs) → login → GC hello → `CreateLobby` (CM, senha, região Brasil, pausas ilimitadas, DotaTV 2 min) → `JoinLobbyTeam` pool → entrar no chat → convidar os 2 → logar mudanças de membros/lado → aceitar `!pdg` de cada convidado (simulando 2 capitães, 1v1) → contagem 10s → `LaunchLobby` → logar `MatchId` → aguardar `MatchOutcome` → `LeaveLobby`. Depois, buscar o match id em OpenDota, GC e Steam Web API.

Checklist a responder (registrar os resultados numa seção "Resultados da Fase 0" desta spec, pelo arquiteto, antes de B/G):

1. **Estratégia de login automático (D11):** o Steam Guard está no app do celular. Dá para obter o `shared_secret` (e com que ferramenta) ou é melhor usar um **token de login reutilizável**? O login usuário+senha+TOTP do go-steam ainda é aceito pela Steam (novo fluxo de autenticação de 2023)? Quanto dura o token e como renovar sem intervenção?
2. O bot no pool continua recebendo `CSODOTALobby` (`GameState`, `MatchId`, `MatchOutcome`) durante e no fim da partida?
3. Após a prioridade automática, os membros da lobby refletem o **lado real**? `MatchId` aparece em que momento?
4. Nome/tipo do canal de chat da lobby e limite de mensagens (contagem 10/5/3/2/1 e avisos de W.O. passam?).
5. Partida de lobby privada aparece na OpenDota? Em quanto tempo? E no `GetMatchDetails` da Steam e no `RequestMatchDetails` do GC? Os dados trazem `radiant_score`/`dire_score` e duração?
6. `LaunchLobby` com times incompletos funciona (para `FORCE_START`)?
7. Como o GC sinaliza falha de convite (resposta/erro observável) — necessário para `INVITE_FAILED`.
8. Valor numérico de `ServerRegion` para Brasil no go-dota2.
9. Consumo real de RAM/CPU e comportamento de reconexão (derrubar a rede por 30s): os eventos de desconexão são detectáveis de forma confiável (base da observação contínua)?

**Aceite:** log completo de uma partida 1v1 do convite ao match id, respostas 1–9 documentadas.

### Backend (`backend-engineer`)

- **B1 — Schema e migrations:** colunas de §3.2, enums e tabelas de §3.3 (incluindo `is_walkover`, prazo e observação em `match_games`, e `match_game_player_stats` sem uso no MVP), view `bot_player_steam`, seed da linha `bot_accounts('main')`, script SQL documentado da role `tsurus_bot`. Tipos `BotLobbyConfig`, `RosterSnapshot`, `LobbyMemberStatus`, DTOs de §3.5. Helpers `parseSaoPauloLocalToUtc` / `formatSaoPaulo` + testes.
- **B2 — Core de resultado:** `match-result-core.ts` (extração sem mudança de comportamento de `applyMatchResultInTx`, `revertMatchResultInTx`, `setMatchLiveInTx` + `applySeriesFromGames`). Testes unitários:
  - Md1 disputado; Md1 W.O. → série `1–0`, `is_walkover = true`, kills 0;
  - Md2 `1–1` disputado; Md2 W.O. + W.O. para lados opostos → `1–1`, `is_walkover = false`;
  - Md3 `2–0` disputado → jogo 3 `CANCELLED (NOT_NEEDED)`; Md3 `2–1`; Md3 W.O. no jogo 2 → `1–1` ao vivo e jogo 3 ativado conforme o modo; Md3 W.O. nos jogos 1 e 2 para o mesmo time → `2–0`, `is_walkover = true`; Md3 W.O. + jogo disputado → `is_walkover = false`, kills = soma dos disputados;
  - Md5 `3–2`;
  - kills tardias sem cascata; `CASCADE_CONFLICT`;
  - desfazer W.O. que reabre a série → jogo 3 `NOT_NEEDED` volta a `SCHEDULED` com modo/horário preservados;
  - `revertGameWalkoverAction`: série em andamento; série de grupos finalizada; playoffs com e sem `confirmCascade`; `LATER_GAMES_STARTED`; modos `REPLAY` e `VOID`;
  - standings: `totalKills` ignora jogos W.O.; testes atuais de standings/bracket continuam verdes.
- **B3 — Actions e queries do admin:** §6.3 e §6.4 (inclui `createLobbyNowAction`, `recordGameResultAction` com W.O., `revertGameWalkoverAction`, `getCaptainLobbyAccess`, `nextGame`), wake no Redis, aviso de Steam faltando. Testes de agenda:
  - `scheduleMatchAction` cria 1/2/3/5 linhas conforme `bestOf`; jogo 1 sem data ou `AFTER_PREVIOUS` → erro;
  - **Md3 com um jogo por dia** (jogos 1, 2 e 3 `AT_TIME` em dias seguidos);
  - **reagendar o jogo 2 antes de o jogo 1 acontecer**; jogo 2 com data anterior/igual à do jogo 1 → erro de ordem; reagendar o jogo 1 para depois do jogo 2 `AT_TIME` → erro;
  - reagendar jogo com sala aberta → erro; reagendar jogo `CANCELLED (NO_SHOW_BOTH)` → volta a `SCHEDULED`;
  - trocar para `AFTER_PREVIOUS` com o anterior já `FINISHED` → ativa na hora.
- **B4 — Endpoint `game-sync` e tempo real:** rota interna, auth, idempotência, ativação do jogo N+1 por modo (`AFTER_PREVIOUS` imediato; `AT_TIME` futuro sem mudança; **`AT_TIME` já vencido → imediato + `SCHEDULE_PASSED`**), `NOT_NEEDED`, `reason = WALKOVER | NO_SHOW`, evento `match_game_updated`, snapshot com `games` e `nextGame`.

Dependências: B1 → (B2, B3) → B4.

### Bot Go (`bot/`, agente definido no T0) — depende da Fase 0 e do B1

- **G1 —** `config`, `steamclient` (login conforme Fase 0, reconexão, GC, **emissão de eventos de desconexão**), `health`, Dockerfile, serviço no Railway.
- **G2 —** `store` (SQL do contrato §3.4, lock otimista, lease, claim com `lobby_requested_at` e **bloqueio por jogo anterior não finalizado**), `scheduler` (sono calculado até o próximo instante útil, wake Redis, heartbeat no Redis quando ocioso, claim imediato por `nextGameId`, comandos). Testes: jogo 2 `AT_TIME` não é assumido com o jogo 1 pendente; ocioso por 24h faz no máximo as consultas de segurança.
- **G3 —** `lobby`: máquina de estados §4, criação §5.3, presença e lados §5.5, comandos §5.6, launch/outcome §5.7, **prazo e W.O. §8.1**, reanexação §8.2. Testes com um fake do cliente go-dota2: um time presente → W.O.; nenhum → `NO_SHOW_BOTH`; ambos sem `!pdg` → só alerta; queda/reconexão antes do prazo → W.O. bloqueado; reinício → bloqueado; falha de convite → bloqueado; sala criada após o horário (qualquer jogo) → prazo pelo `max`; jogo `AFTER_PREVIOUS` → prazo = criação da sala + 10 min; "Criar sala agora" antes do horário → prazo = horário + 10 min; `!pdg` não conta como presença; `!cancelar` de qualquer capitão.
- **G4 —** `stats` (§8.4: vencedor, kills, duração; backoff; mapeamento por lado real) e `sitesync` (retry, `site_sync_pending`). Fase 2: `match_game_player_stats` e §5.8.

### Frontend (`frontend-engineer`) — depende de B3/B4

- **F1 —** Formulário de agendamento por jogo (modo "logo após" / "data específica", validação de ordem, reagendar jogo individual) + chave do bot + aviso de Steam pendente (§10.1).
- **F2 —** Painel de status ao vivo do jogo (cronômetro do W.O., indicador de W.O. ativo/bloqueado) + ações (incl. Criar sala agora e Desfazer W.O. com confirmação de cascata) + indicador do bot.
- **F3 —** Card "Sala automática" em Configurações & Fases.
- **F4 —** Horário de cada jogo e "próximo jogo" da série, estado/placar parcial/W.O. por jogo nos cards públicos; `/portal` (convite, lado, tolerância de 10 min, senha para capitão, alerta de Steam pendente). Todos os horários via `formatSaoPaulo`.

### QA (`qa-reviewer`)

Lint/build/test; jornada com o bot real num ambiente de preview (1v1 da Fase 0 contra o fluxo completo), incluindo: reinício do container durante `WAITING_PDG` e durante `IN_PROGRESS`, `!pdg` de não-capitão, jogador no lado errado, Md3 com jogo 2 "logo após" (sala imediata), Md3 com jogo 2 em data específica futura (sala só no horário, sem W.O. precoce), jogo 2 com data já vencida (sala imediata + alerta), Md3 decidida em 2–0 (jogo 3 cancelado como não necessário), **W.O. automático com um time ausente**, **W.O. bloqueado após derrubar a rede**, **desfazer W.O.** (série em andamento e série encerrada nos playoffs), match id manual, resultado manual.

---

## 13. Impacto no Guia de Uso

**Perfis:**

- **Visitante:** passa a ver data/hora (horário de Brasília) das partidas e **de cada jogo da série** (com o "próximo jogo" em destaque), estado ao vivo da sala/jogo, placar parcial da série, jogos decididos por W.O. e link do jogo após o fim.
- **Jogador:** Steam cadastrada passa a ser **obrigatória** para jogar com o bot; ganha o fluxo "receber o convite, entrar no lado certo"; precisa saber da **tolerância de 10 min** (time incompleto leva W.O. do jogo); vê horário e lado no portal.
- **Capitão:** ganha `!pdg`, `!cancelar` e `!status` no chat da sala e vê **nome e senha da sala** no portal.
- **Administrador:** ganha agendamento **por jogo** (jogo 1 com data; seguintes "logo após o anterior" ou em data específica, inclusive em outro dia; reagendar qualquer jogo não iniciado), chave "Usar bot de sala", aviso de Steam pendente, painel ao vivo, ações (criar sala agora, cancelar/recriar sala, reenviar convites, forçar início, informar match id, lançar resultado ou W.O. por jogo, **desfazer W.O.**), configurações da sala. Nenhuma ação existente é removida.

**Seções de `docs/guia/guia-de-uso.md` que mudam:**

- **3. Palavras que você vai ver por aqui:** novos termos (abaixo) e **W.O.** atualizado: "vitória sem jogo quando um time não completa a sala no prazo. Pode valer para um jogo da série (automático, pelo bot) ou para a série inteira; as kills ficam zeradas".
- **4. Como funciona um campeonato:** passo de agendamento e sala automática entre "confrontos definidos" e "lançar resultados".
- **5. Visitante › Grupos & Playoffs** e **Bolão & Ranking:** horário, estado ao vivo, W.O. por jogo; o bolão fecha quando o jogo 1 começa.
- **6. Jogador › Meu Portal** e **Vincular sua conta Steam:** Steam obrigatória para o bot; nova subseção **"Dia do jogo: entrar na sala do bot"** (aceitar convite no Dota 2, lado certo, tolerância de 10 min e W.O., o que fazer se o convite não chegar — pedir a senha ao capitão).
- **7. Capitão:** nova subseção **"Dia do jogo: o !pdg"** (senha da sala no portal, `!pdg`, `!cancelar`, `!status`, contagem de 10s, depois tudo é feito no jogo; o `!pdg` não substitui ter os 5 na sala).
- **8.4 Steam dos jogadores:** "Steam pendente" impede o bot de criar a sala.
- **8.6 Lançar resultados:** resultado automático pelo bot, placar parcial da série, W.O. por jogo vs. W.O. da série, quando lançar manualmente.
- **Nova 8.7 Agendar partidas e sala automática (bot):** agendar a série jogo a jogo (modos "logo após o anterior" e "data específica", exemplo de Md3 com um jogo por dia, o que acontece se o jogo anterior atrasar, jogos não necessários), reagendar, aviso de Steam, criar sala agora, painel ao vivo, W.O. automático (quando acontece e quando o bot **não** aplica), desfazer W.O., ambos ausentes, configurações da sala.
- **9. Checklist do dia do evento:** conferir Steam de todos, bot online, horários; não fazer deploy do bot durante os jogos.
- **10. Perguntas frequentes:** "não recebi o convite", "o bot me tirou do time", "o bot não iniciou", "levamos W.O. mas estávamos na sala" (admin desfaz), "o resultado não apareceu".

**Glossário (novos termos):** Sala (lobby), Bot da sala, `!pdg`, Captains Mode, Jogo da série, Próximo jogo, "Logo após o jogo anterior", Match ID, Horário de Brasília, Tolerância/prazo de W.O., Pronto para Lobby Bot / Steam pendente (já existentes, agora com consequência).

**Prints:**

- **Criar:** `24-admin-agendar-partida.png` (formulário por jogo de uma Md3, com um jogo em data específica, + aviso de Steam pendente), `25-admin-sala-ao-vivo.png` (painel do jogo com checklist, PDGs e cronômetro do W.O.), `26-portal-proximo-jogo.png` (portal com horário, lado, tolerância e senha para capitão). Opcional, manual: foto do chat da sala no Dota com a mensagem "times prontos…".
- **Atualizar:** `17-admin-partidas-playoffs.png` (novos campos), `07-portal-jogador.png`, `04-grupos-playoffs.png` e `22-playoffs-chaveamento.png` (horário e W.O. por jogo nos cards), `12-admin-painel-campeonato.png` (card Sala automática).
- **Remover:** nenhum.

---

## 14. Decisões Tomadas

- **D1 — Estatísticas no MVP:** só **vencedor, kills por time e duração**. Estatísticas por jogador ficam para a fase 2; a tabela `match_game_player_stats` já é criada.
- **D2 — Não comparecimento: W.O. automático por jogo, tolerância de 10 min.**
  - Prazo único para todos os jogos: `max(scheduled_at, lobby_created_at) + 10 min` (no horário normal = horário + 10 min; jogo "logo após o anterior" ou sala atrasada = criação da sala + 10 min). Configurável (`noShowWalkoverMinutes`), com aviso no chat 5 min antes (`noShowWarningMinutes`).
  - Time presente = os 5 cadastrados na sala, no lado certo; `!pdg` não conta.
  - Um time presente → W.O. do **jogo** para ele (kills 0, duração nula), sala destruída e sincronizada. Nenhum presente → `CANCELLED (NO_SHOW_BOTH)` + alerta; o admin decide. Ambos presentes sem `!pdg` → só alerta.
  - W.O. vale só para o jogo; a série continua. `matches.is_walkover = true` só quando todos os jogos finalizados da série foram W.O. e o placar é `winsNeeded–0` (§6.2).
  - Proteção: só com observação contínua (sem queda de Steam/GC, reinício ou falha de convite); senão só alerta. O admin sempre pode desfazer (`revertGameWalkoverAction`).
- **D3 — Horário de cada jogo e próximos jogos:** cada jogo da série tem horário próprio. Ao agendar, o admin informa o horário do jogo 1 e escolhe, para cada jogo seguinte, **"logo após o jogo anterior"** (padrão — sala criada imediatamente após o fim do anterior) ou **"data/horário específico"** (ex.: Md3 com um jogo por dia). Qualquer jogo não iniciado pode ser reagendado, inclusive antes do jogo anterior, respeitando a ordem cronológica. Data específica já vencida quando o anterior termina → sala imediata + alerta ao admin. Jogos não necessários (série decidida antes) → `CANCELLED (NOT_NEEDED)`. `matches.scheduled_at` = horário do jogo 1. Lado decidido pela moeda no jogo (`SelectionPriorityRules` automática); sem alternância e sem "perdedor escolhe".
- **D4 — Região:** Brasil.
- **D5 — Sala:** pausas ilimitadas; espectadores liberados; DotaTV com 2 min de atraso; sala com senha; os capitães veem a senha no portal.
- **D6 — `!cancelar`:** qualquer capitão (cancela a contagem / retira o PDG do próprio time; não destrói a sala). Cancelar a sala é ação do admin no site.
- **D7 — Antecedência:** 10 min, configurável por campeonato (`leadMinutes`), mais o botão "Criar sala agora" para o admin.
- **D8 — Steam faltando:** o bot não cria a sala se algum dos 10 estiver "Steam pendente"; o admin vê o aviso ao agendar.
- **D9 — Bolão:** fecha quando o jogo 1 é iniciado (launch). Se o jogo 1 terminar em W.O., fecha quando o W.O. é aplicado (a série passa a `LIVE` ou `FINISHED`).
- **D10 — Substitutos:** não no MVP; o admin troca o jogador no time antes do jogo, se precisar (e usa "Recriar sala" se a sala já existir).
- **D11 — Conta do bot:** não é limitada (já gastou US$ 5) e já abriu o Dota. Steam Guard provavelmente no app do celular; a estratégia de login automático (shared secret vs. token de login reutilizável) é validada na Fase 0.
- **D12 — Hospedagem:** Fase 0 no PC do usuário (WSL); produção no **Railway** (container Docker a partir de `bot/`, env vars no Railway, reinício automático).
- **D13 — Série sem bot com resultado manual:** quando o admin lança o resultado da série inteira manualmente e os jogos não jogados viram `CANCELLED (MANUAL_RESULT)`, as telas escondem a lista de jogos daquela série e mostram só o placar da série.
- **D14 — Deploy do bot com sala aberta:** mantém-se o bloqueio do W.O. automático daquele jogo (o admin decide). Regra operacional: não fazer deploy do bot durante partidas; entre jogos o bot fica ocioso e o deploy não afeta nada.
