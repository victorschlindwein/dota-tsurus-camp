# Spec 03 — Portal Autenticado, Persistência Neon Postgres e Tempo Real Stateless na Vercel

## 1. Visão Geral e Motivação

O sistema `dota-tsurus-camp` atualmente opera com persistência local em SQLite (`better-sqlite3` em `src/server/db/client.ts`), barramento de eventos em memória (`tournamentEventBus` em `src/server/realtime/event-bus.ts`), watchdog de timeout baseado em `setTimeout` em memória (`draftWatchdog` em `src/server/realtime/draft-watchdog.ts`) e autenticação dividida entre cookie HMAC de administrador (`TSURUS_ADMIN_KEY`) e token opaco de capitão na URL (`/t/[slug]/captain/[token]`).

Para viabilizar o deploy em produção na **Vercel (Serverless/Edge)** com múltiplas instâncias concorrentes, esta especificação define a arquitetura-alvo em quatro pilares:

1. **Banco de Dados (SQLite → Neon Postgres):** Migração completa do Drizzle ORM para `@neondatabase/serverless` + `drizzle-orm/neon-http` (`drizzle-orm/pg-core`), com suporte nativo a `N >= 4` times dinâmicos, integridade referencial estrita, `jsonb` tipado e estratégia de migrations/seed idempotente.
2. **Tempo Real e Timeout Stateless:** Substituição do `EventBus` e `DraftWatchdog` em memória por **Upstash Redis** (propagação de eventos entre instâncias e coordenação SSE) e **Upstash QStash** (agendamento de webhooks assinados para `turnEndsAt` com _auto-pick_ idempotente e controle de concorrência otimista no Postgres).
3. **Login Individual e Controle de Acesso (`ADMIN | CAPTAIN | MEMBER`):** Modelo unificado de usuários/sessões, tela `/login`, gestão de contas/senhas pelo `ADMIN`, área autenticada para `MEMBER`, substituição do token avulso de capitão pela sessão autenticada vinculada ao time, mantendo `/t/[slug]/draft` e `/t/[slug]/bracket` públicos.
4. **Checklist Vercel & Plano de Execução:** Variáveis de ambiente exatas, ondas isoladas de execução (`backend-engineer`, `frontend-engineer`, `qa-reviewer`) e registro da **Spec 04 (Simulador e Bolão de Draft)** no roadmap.

---

## 2. Pilar 1 — Banco de Dados: SQLite → Neon Postgres

### 2.1. Stack de Persistência e Driver

- **Driver:** `@neondatabase/serverless` (`neon()` HTTP client).
- **ORM:** `drizzle-orm/neon-http` com schema definido em `drizzle-orm/pg-core`.
- **Nota sobre Transações:** O driver `neon-http` suporta transações via `db.transaction(async (tx) => ...)` (batch/transaction HTTP) ou `Pool` (`@neondatabase/serverless` + `drizzle-orm/neon-serverless`) quando houver necessidade de transações interativas multi-statement com `SELECT ... FOR UPDATE` / isolamento `SERIALIZABLE` ou `READ COMMITTED` com lock pessimista/otimista.
  - **Decisão Arquitetural:** Utilizar `drizzle-orm/neon-serverless` (`Pool` WebSocket/serverless) em `src/server/db/client.ts` para rotas/actions transacionais críticas (`executeAtomicDraftPick`, criação de usuários/times, geração de bracket), ou `neon-http` para leituras simples, garantindo suporte nativo a `await db.transaction(async (tx) => ...)` com `FOR UPDATE` e `UPDATE ... WHERE` condicional.
- **`drizzle.config.ts`:** Atualizar `dialect` de `"sqlite"` para `"postgresql"` e `dbCredentials.url` para `process.env.DATABASE_URL!`.

### 2.2. Modelagem de Entidades e Schema Postgres (`src/server/db/schema.ts`)

Todas as datas/timestamps continuam armazenadas como `bigint({ mode: "number" })` (epoch em milissegundos) ou `timestamp with time zone` — recomenda-se **`bigint("...", { mode: "number" })`** para manter compatibilidade direta com os DTOs existentes (`createdAt: number`, `turnStartedAt: number | null`, `turnEndsAt: number | null`, `pickedAt: number`).

#### Enums Postgres (`pgEnum`)

- `tournament_status`: `'DRAFT_PENDING' | 'DRAFT_ACTIVE' | 'GROUP_STAGE' | 'PLAYOFFS' | 'FINISHED'`
- `tournament_structure`: `'ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM'`
- `player_status`: `'AVAILABLE' | 'DRAFTED'`
- `user_role`: `'ADMIN' | 'CAPTAIN' | 'MEMBER'`
- `draft_session_state`: `'PENDING' | 'ACTIVE' | 'PAUSED' | 'COMPLETED'`
- `pick_source`: `'CAPTAIN' | 'AUTO_TIMEOUT' | 'ADMIN_OVERRIDE'`
- `match_stage`: `'GROUP_STAGE' | 'UPPER_BRACKET' | 'LOWER_BRACKET' | 'GRAND_FINAL'`
- `match_status`: `'PENDING' | 'READY' | 'LIVE' | 'FINISHED'`
- `bracket_slot_side`: `'A' | 'B'`

#### Tabelas

1. **`users`** _(Nova — desacoplada de `players` para permitir ADMIN global e vínculo multi-torneio futuro)_
   - `id`: `text("id").primaryKey()` (UUID)
   - `username`: `text("username").notNull().unique()` (normalizado em lowercase)
   - `passwordHash`: `text("password_hash").notNull()` (formato `scrypt$<salt>$<hash>` ou Argon2id/scrypt nativo de `node:crypto`)
   - `role`: `userRoleEnum("role").notNull().default("MEMBER")`
   - `displayName`: `text("display_name").notNull()`
   - `isActive`: `boolean("is_active").notNull().default(true)`
   - `mustChangePassword`: `boolean("must_change_password").notNull().default(false)`
   - `createdAt`: `bigint("created_at", { mode: "number" }).notNull()`
   - `updatedAt`: `bigint("updated_at", { mode: "number" }).notNull()`

2. **`sessions`** _(Tabela de sessões revogáveis)_
   - `id`: `text("id").primaryKey()`
   - `userId`: `text("user_id").notNull().references(() => users.id, { onDelete: "cascade" })`
   - `tokenHash`: `text("token_hash").notNull().unique()`
   - `expiresAt`: `bigint("expires_at", { mode: "number" }).notNull()`
   - `createdAt`: `bigint("created_at", { mode: "number" }).notNull()`
   - Índice: `idx_sessions_user_id (user_id)`, `idx_sessions_expires_at (expires_at)`.

3. **`tournaments`**
   - `id`: `text("id").primaryKey()`
   - `slug`: `text("slug").notNull().unique()`
   - `name`: `text("name").notNull()`
   - `status`: `tournamentStatusEnum("status").notNull().default("DRAFT_PENDING")`
   - `structure`: `tournamentStructureEnum("structure").notNull().default("ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM")`
   - `draftPickSeconds`: `integer("draft_pick_seconds").notNull().default(60)`
   - `groupBestOf`: `integer("group_best_of").notNull().default(1)`
   - `playoffBestOf`: `integer("playoff_best_of").notNull().default(3)`
   - `grandFinalBestOf`: `integer("grand_final_best_of").notNull().default(3)`
   - `version`: `integer("version").notNull().default(1)`
   - `createdAt`: `bigint("created_at", { mode: "number" }).notNull()`
   - `updatedAt`: `bigint("updated_at", { mode: "number" }).notNull()`
   - Checks: `draft_pick_seconds >= 5`, `group_best_of IN (1, 2, 3)`, `playoff_best_of IN (1, 3, 5)`, `grand_final_best_of IN (1, 3, 5)`.

4. **`teams`** _(Suporte dinâmico a `N >= 4` times)_
   - `id`: `text("id").primaryKey()`
   - `tournamentId`: `text("tournament_id").notNull().references(() => tournaments.id, { onDelete: "cascade" })`
   - `name`: `text("name").notNull()`
   - `tag`: `text("tag").notNull()`
   - `draftOrder`: `integer("draft_order")` _(1..N dinâmico)_
   - `captainPlayerId`: `text("captain_player_id")`
   - `captainUserId`: `text("captain_user_id").references(() => users.id, { onDelete: "set null" })` _(Novo vínculo autenticado do capitão ao time)_
   - `seed`: `integer("seed")`
   - `createdAt`: `bigint("created_at", { mode: "number" }).notNull()`
   - Índices únicos: `(tournament_id, name)`, `(tournament_id, tag)`, `(tournament_id, draft_order)`, `(tournament_id, captain_player_id)`, `(tournament_id, captain_user_id)`.
   - **Remoção de legado:** `captainTokenHash` deixa de ser obrigatório (`nullable` na transição ou removido após migração para sessão autenticada).

5. **`players`**
   - `id`: `text("id").primaryKey()`
   - `tournamentId`: `text("tournament_id").notNull().references(() => tournaments.id, { onDelete: "cascade" })`
   - `userId`: `text("user_id").references(() => users.id, { onDelete: "set null" })` _(Vínculo opcional ao usuário autenticado)_
   - `nickname`: `text("nickname").notNull()`
   - `mmr`: `integer("mmr")`
   - `rankLabel`: `text("rank_label")`
   - `roles`: `jsonb("roles").$type<PlayerRole[]>().notNull()` _(Substitui `roles_json` texto por `jsonb` tipado no Postgres)_
   - `status`: `playerStatusEnum("status").notNull().default("AVAILABLE")`
   - `teamId`: `text("team_id").references(() => teams.id, { onDelete: "set null" })`
   - `isCaptain`: `boolean("is_captain").notNull().default(false)`
   - `draftSlot`: `integer("draft_slot")` _(1..5)_
   - `createdAt`: `bigint("created_at", { mode: "number" }).notNull()`
   - Índices: `uq_players_tournament_nickname (tournament_id, nickname)`, `uq_players_team_slot (team_id, draft_slot)`, `uq_players_tournament_user (tournament_id, user_id)`, `idx_players_pool (tournament_id, status)`.
   - Checks: `mmr IS NULL OR mmr >= 0`, `jsonb_typeof(roles) = 'array' AND jsonb_array_length(roles) BETWEEN 1 AND 5`, `draft_slot IS NULL OR (draft_slot BETWEEN 1 AND 5)`.

6. **`draft_sessions`**
   - `id`: `text("id").primaryKey()`
   - `tournamentId`: `text("tournament_id").notNull().unique().references(() => tournaments.id, { onDelete: "cascade" })`
   - `state`: `draftSessionStateEnum("state").notNull().default("PENDING")`
   - `totalTeams`: `integer("total_teams").notNull()` _(Check: `total_teams >= 4`)_
   - `totalRounds`: `integer("total_rounds").notNull().default(4)`
   - `currentPickIndex`: `integer("current_pick_index").notNull().default(0)`
   - `currentRound`: `integer("current_round").notNull().default(1)`
   - `currentTeamId`: `text("current_team_id").references(() => teams.id, { onDelete: "set null" })`
   - `turnStartedAt`: `bigint("turn_started_at", { mode: "number" })`
   - `turnEndsAt`: `bigint("turn_ends_at", { mode: "number" })`
   - `pausedRemainingMs`: `integer("paused_remaining_ms")`
   - `eventSeq`: `integer("event_seq").notNull().default(0)`
   - `qstashScheduleMessageId`: `text("qstash_schedule_message_id")` _(Para cancelar/rastrear o último agendamento QStash quando o capitão escolhe antes ou o admin pausa)_
   - `version`: `integer("version").notNull().default(1)` _(Lock otimista para `executeAtomicDraftPick`)_
   - `updatedAt`: `bigint("updated_at", { mode: "number" }).notNull()`

7. **`draft_picks`**
   - Mantém estrutura atual com `id`, `draftSessionId` (`onDelete: "cascade"`), `tournamentId` (`onDelete: "cascade"`), `pickIndex`, `roundNumber` (1..4), `pickInRound`, `teamId` (`onDelete: "restrict"`), `playerId` (`onDelete: "restrict"`), `pickSource`, `pickedAt` (`bigint`).
   - Índices únicos: `(draft_session_id, pick_index)`, `(tournament_id, player_id)`.

8. **`matches`**
   - Mantém estrutura atual com `isWalkover: boolean`, `finishedAt: bigint`, `createdAt: bigint`, `teamAId`/`teamBId`/`winnerTeamId`/`loserTeamId` (`references teams.id, onDelete: "set null"`), `nextWinnerMatchId`/`nextLoserMatchId` (self-reference opcional ou `text`).
   - Índices: `uq_matches_tournament_slot (tournament_id, bracket_slot)`, `idx_matches_tournament_stage (tournament_id, stage, round_number, match_order)`.

9. **`tournament_events`**
   - `id`: `serial("id").primaryKey()`
   - `tournamentId`: `text("tournament_id").notNull().references(() => tournaments.id, { onDelete: "cascade" })`
   - `seq`: `integer("seq").notNull()`
   - `eventType`: `text("event_type").notNull()`
   - `payload`: `jsonb("payload").$type<TournamentLiveEvent>().notNull()`
   - `createdAt`: `bigint("created_at", { mode: "number" }).notNull()`
   - Índice único: `uq_tournament_events_seq (tournament_id, seq)`.

### 2.3. Estratégia de Migrations e Seed Idempotente

- **Migrations (`drizzle-kit`):**
  - `npm run db:generate`: `drizzle-kit generate` gera SQL versionado em `drizzle/`.
  - `npm run db:migrate`: `drizzle-kit migrate` aplica migrations pendentes no Neon Postgres (usado no pipeline de build/release ou manualmente antes do deploy).
  - `npm run db:push`: mantido para ambientes locais/preview efêmeros.
- **Seed Idempotente (`src/server/db/seed.ts`):**
  - Deve usar `onConflictDoNothing()` / verificação transacional por `slug` (`tsurus-cup-01`) e `username` (`admin` inicial via `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` ou fallback seguro apenas em dev).
  - Cria:
    - 1 usuário `ADMIN` (se não existir).
    - 1 campeonato com `N >= 4` times dinâmicos (padrão `6`, configurável via `--teams=N`), criando um usuário `CAPTAIN` para cada time (`captain_<tag>`) vinculado a `teams.captainUserId` e `players.userId`, além de usuários `MEMBER` de exemplo para o pool.

---

## 3. Pilar 2 — Tempo Real e Timeout Stateless na Vercel

### 3.1. Por que `EventBus` e `setTimeout` falham na Vercel

Na Vercel, cada invocação de Route Handler ou Server Action pode executar em uma instância serverless isolada e efêmera:

- `globalThis.__tsurusEventBus` não compartilha eventos entre a instância que executou a Server Action (ex.: `commitPick`) e a instância que mantém a conexão SSE aberta.
- `setTimeout` em `draftWatchdog` é congelado/descartado assim que a resposta HTTP termina.

### 3.2. Upstash Redis — Propagação de Eventos e SSE Stateless

#### Arquitetura de Transporte

1. **Publicação (`publishTournamentEvent`):**
   - Toda mutação (`draft_pick_committed`, `draft_state_changed`, `draft_corrected`, `match_updated`, `tournament_phase_changed`, `roster_updated`) persiste o evento em `tournament_events` com `seq` incremental dentro da transação Postgres.
   - Após o `COMMIT` da transação, o servidor publica o evento no **Upstash Redis** (`@upstash/redis`):
     - Canal/Chave de notificação: `tournament:{tournamentId}:latest_seq` (atualizado via `SET` com TTL de 24h) + **Stream ou Lista/PubSub** `tournament:{tournamentId}:events`.
   - **Padrão Recomendado para Vercel Serverless (`GET /api/tournaments/[slug]/events`):**
     - O endpoint SSE tem `maxDuration` limitado na Vercel (ex.: `60s` no Hobby/Pro, ou `300s` com Fluid Compute).
     - Ao conectar, o endpoint:
       1. Verifica `Last-Event-ID` (ou `?lastEventId=`).
       2. Faz resync inicial via Postgres (`tournament_events` com `seq > lastSeq`, ou `sync_snapshot` completo se houver gap).
       3. Entra em loop de **short-polling coordenado no Upstash Redis** (verifica `GET tournament:{tournamentId}:latest_seq` a cada `500ms`–`1000ms`, emitindo `heartbeat` a cada `15s`) **com encerramento gracioso antes do timeout da Vercel** (ex.: fecha o stream aos `50s` enviando evento `retry: 1000` para o `EventSource` nativo do navegador reconectar automaticamente com `Last-Event-ID` sem perder nenhum evento).
     - _Vantagem:_ Zero conexões TCP persistentes extras, 100% compatível com `@upstash/redis` via REST/HTTP e com o `EventSource` já utilizado no cliente.

### 3.3. Upstash QStash — Timeout de Turno, Preview URLs e Auto-Pick Idempotente

#### Resolução de URL de Callback e Protection Bypass

Para evitar que deploys de **Preview** na Vercel agendem timeouts apontando para o domínio de produção (`NEXT_PUBLIC_APP_URL`) ou sejam bloqueados pelo _Deployment Protection_:

1. **`normalizeBaseUrl(raw)`:** Normaliza URLs completas (`https://...` / `http://...`) ou hostnames nus da Vercel (`VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`), removendo barras finais.
2. **`resolveQstashTimeoutUrl(env)`:**
   - `VERCEL_ENV === "preview"`: prioriza `VERCEL_URL` → `VERCEL_BRANCH_URL` → `NEXT_PUBLIC_APP_URL`.
   - `VERCEL_ENV === "production"`: prioriza `NEXT_PUBLIC_APP_URL` → `VERCEL_PROJECT_PRODUCTION_URL` → `VERCEL_URL`.
   - Local (`!VERCEL_ENV` ou `development` / `test`): usa `NEXT_PUBLIC_APP_URL` se configurada; caso contrário retorna `null`.
   - Compõe `${baseUrl}/api/internal/draft/timeout`.
3. **`resolveQstashPublishHeaders(env)`:** Quando `VERCEL_AUTOMATION_BYPASS_SECRET` está definido, envia `{ "x-vercel-protection-bypass": secret }` no `client.publishJSON(...)` para atravessar o Vercel Deployment Protection em Preview.
4. **Verificação multi-URL (`resolveQstashCandidateUrls` + `verifyQstashSignature`):** Extrai URLs candidatas deduplicadas a partir de `x-forwarded-proto` / `x-forwarded-host` / `host`, `request.url` e `resolveQstashTimeoutUrl(env)`, validando a assinatura `Upstash-Signature` contra cada URL candidata única.

#### Fluxo de Agendamento

1. Quando o draft inicia (`startDraft`), retoma (`resumeDraft`) ou avança para o próximo turno (`executeAtomicDraftPick` com `completed === false`):
   - Calcula-se `turnEndsAt = now + draftPickSeconds * 1000` e `delaySeconds = Math.ceil((turnEndsAt - Date.now()) / 1000)`.
   - Se já houver um `qstashScheduleMessageId` anterior na sessão, opcionalmente chama `qstash.messages.delete(messageId)` (best-effort; a idempotência no banco garante segurança mesmo se falhar).
   - Publica mensagem agendada via `@upstash/qstash` (`Client.publishJSON`):
     - `url`: `resolveQstashTimeoutUrl()` (`${baseUrl}/api/internal/draft/timeout`)
     - `headers`: `resolveQstashPublishHeaders()` (inclui `x-vercel-protection-bypass` quando configurado)
     - `delay`: `delaySeconds`
     - `body`: `{ tournamentId, expectedPickIndex, expectedVersion }`
     - `retries`: `2`
   - Salva o `messageId` retornado em `draft_sessions.qstash_schedule_message_id`.

2. **Serviço Central de Reconciliação (`reconcileExpiredDraftTurn`):**
   - Lê `draft_sessions` (`state`, `currentPickIndex`, `turnEndsAt`, `version`) e valida se o draft está `ACTIVE`, se os parâmetros opcionais (`expectedPickIndex`, `expectedVersion`) ainda coincidem e se `now >= turnEndsAt - allowEarlyGraceMs` (retornando `NOT_EXPIRED` sem abrir lock/transação de escrita caso contrário).
   - Quando expirado, executa `executeAtomicDraftPick({ source: "AUTO_TIMEOUT", tournamentId, expectedPickIndex, expectedVersion, allowEarlyGraceMs })` com `SELECT ... FOR UPDATE` no Postgres.
   - Se `executed === true`, publica o evento no Upstash Redis (`publishTournamentEvent`), atualiza/agenda o próximo timeout (`applyDraftScheduleTransition`) e revalida os paths Next.js em modo _best-effort_.

3. **Endpoint Receptor QStash (`POST /api/internal/draft/timeout`):**
   - **Autenticação obrigatória:** Verifica assinatura `Upstash-Signature` usando `@upstash/qstash` `Receiver` (`QSTASH_CURRENT_SIGNING_KEY` e `QSTASH_NEXT_SIGNING_KEY`) contra `candidateUrls: resolveQstashCandidateUrls(request)`. Requisições sem assinatura válida retornam `401 Unauthorized`.
   - Delega a execução para `reconcileExpiredDraftTurn(tournamentId, { expectedPickIndex, expectedVersion, allowEarlyGraceMs: 500 })`.
   - Se `!reconciled`, retorna `200 OK { executed: false, reason }` (evitando retentativas inúteis do QStash e garantindo zero _double-pick_).

4. **Fallback e Reconciliação Contínua (SSE + Endpoint Sob Demanda):**
   - **SSE (`GET /api/tournaments/[slug]/events`):** Rastreia `activeTurnEndsAt` durante toda a conexão (inicializado pelo snapshot, pelos eventos incrementais ou por consulta direta a `draft_sessions` na reconexão) e, após o resync inicial e a cada ciclo de polling (`POLL_INTERVAL_MS`), aciona `reconcileExpiredDraftTurn(tournament.id, { allowEarlyGraceMs: 0 })` sempre que `Date.now() >= activeTurnEndsAt`.
   - **Endpoint Sob Demanda (`POST /api/tournaments/[slug]/draft/reconcile`):** Aceita body JSON opcional (`{ expectedPickIndex?, expectedVersion? }`), localiza o torneio por `slug` e executa `reconcileExpiredDraftTurn(tournament.id, { expectedPickIndex, expectedVersion, allowEarlyGraceMs: 0 })`, retornando `200 OK` com `Cache-Control: no-store`. Garante que nenhum draft trave em `00s` mesmo sem QStash configurado (desenvolvimento local) ou em caso de atraso/bloqueio de webhook.

---

## 4. Pilar 3 — Login Individual e Controle de Acesso (`ADMIN | CAPTAIN | MEMBER`)

### 4.1. Papéis e Permissões

| Papel                   | Rotas / Ações Permitidas                                                                                                                                                                                                               | Restrições                                                                                       |
| :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- |
| **Público (sem login)** | `/`, `/t/[slug]`, `/t/[slug]/draft`, `/t/[slug]/bracket`, `GET /api/tournaments/[slug]/events`                                                                                                                                         | Somente leitura; nunca recebe `passwordHash`, `username`, `captainTokenHash` ou dados sensíveis. |
| **`MEMBER`**            | Tudo do público + `/login`, `/portal` (visão dedicada do integrante: seus dados de perfil/roles, time onde foi draftado, histórico de picks e próximos jogos do seu time).                                                             | Não pode realizar picks no draft nem acessar `/admin`.                                           |
| **`CAPTAIN`**           | Tudo do `MEMBER` + sala de draft do seu time (`/t/[slug]/captain` ou painel integrado no draft/portal) e ação `commitCaptainPick` **exclusivamente para o time vinculado ao seu `userId`** (`teams.captainUserId === session.userId`). | Não pode escolher em turno de outro time nem acessar `/admin`.                                   |
| **`ADMIN`**             | Controle irrestrito ("God Mode"): `/admin`, `/admin/t/[slug]`, `/admin/users` (criar usuários, definir papel `ADMIN                                                                                                                    | CAPTAIN                                                                                          | MEMBER`, vincular a jogador/time, resetar senha). | —   |

### 4.2. Sessão e Autenticação

- **Login (`POST /api/auth/login` ou Server Action `loginAction`):**
  - Recebe `{ username, password }`.
  - Normaliza `username` (`trim().toLowerCase()`).
  - Verifica `passwordHash` com `crypto.scryptSync` + `crypto.timingSafeEqual`.
  - Emite cookie de sessão `tsurus_session` com flags:
    - `httpOnly: true`
    - `secure: process.env.NODE_ENV === "production"`
    - `sameSite: "lax"`
    - `path: "/"`
    - `maxAge: 60 * 60 * 12` (12 horas)
  - Token opaco armazenado em `sessions` (hash SHA-256 no banco) permitindo revogação imediata quando o `ADMIN` reseta a senha ou desativa o usuário.
- **Helper Server-Side (`src/server/auth/session.ts`):**
  - `getCurrentSession()`: lê cookie `tsurus_session`, valida no banco e retorna `{ userId, username, displayName, role, isActive } | null`.
  - `requireAuth(allowedRoles?)`: lança/retorna `UNAUTHORIZED` ou `FORBIDDEN`.
  - `requireCaptainForTeam(tournamentId, teamId)`: valida `role === "CAPTAIN"` (ou `"ADMIN"`) e `teams.captainUserId === session.userId`.
- **Substituição do Token Avulso de Capitão:**
  - A rota legada `/t/[slug]/captain/[token]` pode ser removida ou convertida em redirect para `/login?redirect=/t/[slug]/draft` (ou `/t/[slug]/captain`), passando a sala de capitão a ler a sessão autenticada do usuário (`CAPTAIN`).
- **Gestão pelo ADMIN (`/admin/users`):**
  - Criar usuário (`username`, `displayName`, `password` inicial, `role`).
  - Resetar senha de qualquer usuário (invalidando sessões antigas do usuário).
  - Vincular/desvincular usuário a um jogador (`players.userId`) ou capitão de time (`teams.captainUserId`).

### 4.3. Tela `/login` e Visão do Integrante (`/portal`)

- **`/login`:** Formulário limpo com `username`, `password`, feedback de erro genérico (`"Usuário ou senha inválidos."`), redirecionamento pós-login por papel (`ADMIN` → `/admin`, `CAPTAIN`/`MEMBER` → `/portal` ou `callbackUrl`).
- **`/portal` (Visão do Integrante / Capitão):**
  - Exibe perfil do usuário logado, campeonatos ativos, seu status (`AVAILABLE` / `DRAFTED`), time atual (se draftado), colegas de roster, próximos confrontos do time e atalho direto para a sala de draft (para `CAPTAIN` quando for seu turno ou draft ativo).

---

## 5. Pilar 4 — Checklist Vercel, Plano de Execução e Roadmap

### 5.1. Variáveis de Ambiente Obrigatórias (Vercel)

| Variável                          | Descrição                                                                                                                                        | Obrigatória |
| :-------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- | :---------- |
| `DATABASE_URL`                    | Connection string do Neon Postgres (`postgresql://...?sslmode=require`)                                                                          | Sim         |
| `SESSION_SECRET`                  | Segredo aleatório (>= 32 bytes) para assinar cookies/sessões                                                                                     | Sim         |
| `UPSTASH_REDIS_REST_URL`          | URL REST do Upstash Redis                                                                                                                        | Sim         |
| `UPSTASH_REDIS_REST_TOKEN`        | Token REST do Upstash Redis                                                                                                                      | Sim         |
| `QSTASH_URL`                      | Endpoint do QStash (padrão `https://qstash.upstash.io`)                                                                                          | Sim         |
| `QSTASH_TOKEN`                    | Token de publicação do Upstash QStash                                                                                                            | Sim         |
| `QSTASH_CURRENT_SIGNING_KEY`      | Chave atual de verificação de assinatura `Upstash-Signature`                                                                                     | Sim         |
| `QSTASH_NEXT_SIGNING_KEY`         | Chave secundária (rotação) do QStash                                                                                                             | Sim         |
| `NEXT_PUBLIC_APP_URL`             | URL pública da aplicação na Vercel (ex.: `https://tsurus-camp.vercel.app`) para compor o callback do QStash                                      | Sim         |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Segredo de _Protection Bypass for Automation_ da Vercel enviado no header `x-vercel-protection-bypass` das chamadas QStash em Preview protegidos | Opcional    |
| `SEED_ADMIN_USERNAME`             | Username do admin inicial criado pelo seed (opcional; padrão `admin` em dev)                                                                     | Opcional    |
| `SEED_ADMIN_PASSWORD`             | Senha do admin inicial criado pelo seed                                                                                                          | Opcional    |

### 5.2. Plano de Execução em Ondas (Tarefas Isoladas por Camada)

#### Onda 1 — Persistência Neon Postgres e Auth Core (`backend-engineer`)

1. Atualizar `package.json`: remover `better-sqlite3`/`@types/better-sqlite3`; adicionar `@neondatabase/serverless`, `@upstash/redis`, `@upstash/qstash`.
2. Migrar `src/server/db/schema.ts` para `pg-core` (incluindo `users`, `sessions`, `roles` `jsonb`, `captainUserId`, `qstashScheduleMessageId`, `version`).
3. Migrar `src/server/db/client.ts` e `drizzle.config.ts` para Neon Postgres (`drizzle-orm/neon-serverless`) e gerar migration inicial em `drizzle/`.
4. Atualizar `src/server/db/seed.ts` para ser idempotente em Postgres (criando `ADMIN`, `CAPTAIN`s para `N >= 4` times e `MEMBER`s).
5. Implementar `src/server/auth/password.ts` (scrypt) e `src/server/auth/session.ts` (cookie `tsurus_session` + `getCurrentSession`, `requireAdmin`, `requireCaptainForTournament`).

#### Onda 2 — Tempo Real Stateless e QStash Watchdog (`backend-engineer`)

1. Criar `src/server/realtime/redis-pubsub.ts` usando `@upstash/redis` (`publishTournamentEvent`, `getLatestTournamentSeq`).
2. Refatorar `src/app/api/tournaments/[slug]/events/route.ts` para SSE stateless compatível com Vercel (resync Postgres + polling Redis + encerramento gracioso antes de `maxDuration` com `retry: 1000`).
3. Criar `src/server/realtime/qstash-scheduler.ts` (`scheduleDraftTimeout`, `cancelDraftTimeout`) usando `@upstash/qstash`.
4. Criar `POST /api/internal/draft/timeout` verificando `Upstash-Signature` e chamando `executeAtomicDraftPick({ source: "AUTO_TIMEOUT", ... })` transacional e idempotente no Postgres.
5. Remover `src/server/realtime/event-bus.ts` e `src/server/realtime/draft-watchdog.ts` baseados em memória.

#### Onda 3 — Actions e Endpoints de Autenticação/Portal (`backend-engineer`)

1. Criar rotas/Server Actions de login/logout (`POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`).
2. Criar Server Actions administrativas de usuários (`createUserAction`, `resetUserPasswordAction`, `linkUserToPlayerAction`) protegidas por `requireAdmin()`.
3. Atualizar `commitCaptainPick` para autenticar via sessão `CAPTAIN` vinculada ao time (`teams.captainUserId`), removendo dependência de `captainTokenHash`.
4. Criar queries de leitura para o portal do integrante (`getMemberPortalData`).

#### Onda 4 — Frontend: `/login`, `/portal`, `/admin/users` e Sala do Capitão (`frontend-engineer`)

1. Criar página `/login` (`src/app/login/page.tsx`) seguindo App Router síncrono e componentes client apenas nas folhas.
2. Criar página `/portal` (`src/app/portal/page.tsx`) com visão do integrante (`MEMBER` e `CAPTAIN`) + `<Suspense>` e skeletons.
3. Criar página `/admin/users` (`src/app/admin/users/page.tsx`) para o `ADMIN` criar usuários, atribuir papéis (`ADMIN | CAPTAIN | MEMBER`), vincular a times/jogadores e resetar senhas.
4. Atualizar barra de navegação/header para exibir status de sessão, link para `/login` ou `/portal` / `/admin`, mantendo `/t/[slug]/draft` e `/t/[slug]/bracket` públicos sem login.
5. Atualizar interface da sala do capitão para operar via sessão autenticada.

#### Onda 5 — Auditoria, Build, Lint e Validação E2E (`qa-reviewer`)

1. Executar `npm run typecheck`, `npm run lint` e `npm run build` sem erros.
2. Validar fluxos críticos no navegador via `chrome-devtools` MCP:
   - Acesso público sem login em `/t/[slug]/draft` e `/t/[slug]/bracket`.
   - Login como `ADMIN` → criação de usuário + reset de senha + início de draft.
   - Login como `CAPTAIN` → pick ao vivo + verificação de SSE e timer.
   - Login como `MEMBER` → visualização do `/portal` e bloqueio de acesso a `/admin`.
   - Ausência de erros de console e vazamento de dados sensíveis (`passwordHash`, etc.) nos DTOs públicos.

### 5.3. Roadmap Futuro

- **Spec 04 — Simulador e Bolão de Draft:**
  - Modo simulador offline/sandbox para espectadores e participantes testarem cenários de _Snake Draft_ com os jogadores inscritos antes do início oficial.
  - Sistema de **Bolão / Palpites de Draft e Bracket** para usuários autenticados (`MEMBER` e `CAPTAIN`), com pontuação por acertos de picks e vencedores de séries, além de ranking público do campeonato.
