# Spec 05b — Vinculação e Sincronização Steam por Jogador e Administrador (Preparação Bot Worker)

## 1. Objetivo

Estender a Spec 05 (que adicionou campos Steam apenas na tabela `users`) para permitir a vinculação, resolução canônica e sincronização de perfis Steam diretamente na entidade **`players`** e de forma bidirecional com **`users`**, tanto pelo **próprio Jogador autenticado** quanto pelo **Administrador** (em qualquer registro de `players`, com ou sem conta de usuário vinculada).

Esta especificação consolida a camada de identidade canônica do Dota 2 (`steamId64` e `steamAccountId32`) exigida para matching de payloads GSI e envio de convites automáticos pelo futuro **Bot Worker de Lobby Automatizado (Spec 09)**.

---

## 2. Modelagem de Entidades, Estados e Banco de Dados

### 2.1. Alterações em `src/server/db/schema.ts`

#### Tabela `users` (evolução compatível da Spec 05)

Manter os campos existentes e adequar/adicionar os identificadores canônicos:

- `steamId64`: `varchar("steam_id64", { length: 20 }).unique()` (nullable — migração de `text` para `varchar(20)` mantendo unicidade global `users_steam_id64_unique`, pois 1 conta de login pertence a no máximo 1 conta Steam).
- `steamAccountId32`: `bigint("steam_account_id32", { mode: "number" })` (nullable — novo campo calculado como `BigInt(steamId64) - 76561197960265728n`).
- `steamProfileUrl`: `text("steam_profile_url")` (nullable — novo campo com URL canônica `https://steamcommunity.com/profiles/<steamId64>` ou URL retornada pela Steam Web API).
- `steamPersonaName`: `text("steam_persona_name")` (nullable — já existente).
- `steamAvatarUrl`: `text("steam_avatar_url")` (nullable — já existente).
- `dotaRankTier`: `integer("dota_rank_tier")` (nullable — já existente).
- `steamSyncedAt`: `timestamp("steam_synced_at", { mode: "date" })` (nullable — já existente).

#### Tabela `players` (novos campos)

Cada linha de `players` representa a participação de um jogador em um campeonato específico (`tournamentId`). Como um mesmo jogador pode disputar múltiplos campeonatos:

- `steamId64`: `varchar("steam_id64", { length: 20 })` (nullable).
- `steamAccountId32`: `bigint("steam_account_id32", { mode: "number" })` (nullable).
- `steamProfileUrl`: `text("steam_profile_url")` (nullable).
- `steamPersonaName`: `text("steam_persona_name")` (nullable).
- `steamAvatarUrl`: `text("steam_avatar_url")` (nullable).
- `dotaRankTier`: `integer("dota_rank_tier")` (nullable).
- `steamSyncedAt`: `timestamp("steam_synced_at", { mode: "date" })` (nullable).

> **Decisão sobre `bigint` para `steamAccountId32`:** O `AccountID32` do Steam varia de `1` a `4294967295` (`2^32 - 1`), que excede o limite máximo de `integer` signed 32-bit no PostgreSQL (`2147483647`). O uso de `bigint(..., { mode: "number" })` evita overflow no banco e preserva precisão exata em `number` no TypeScript (`<= Number.MAX_SAFE_INTEGER`).

> **Decisão sobre Unicidade de `steamId64` em `players`:**
>
> - Em `users`, `steamId64` é **globalmente único**.
> - Em `players`, a unicidade **NÃO** pode ser global, pois um mesmo jogador/usuário pode participar de vários campeonatos (`tournamentId` distintos).
> - Portanto, `players` possui índice único composto por torneio:
>   - `uniqueIndex("uq_players_tournament_steam_id64").on(table.tournamentId, table.steamId64)` (permite múltiplos `NULL` no PostgreSQL e impede dois registros no mesmo campeonato com a mesma conta Steam).
>   - `index("idx_players_steam_id64").on(table.steamId64)` para consultas rápidas de vinculação cruzada e lookup do Bot Worker.

### 2.2. Estratégia de Migration (Compatível com Dados Existentes)

Gerar migration Drizzle (`npx drizzle-kit generate` / `npm run db:generate`) executando:

1. `ALTER TABLE "users" ALTER COLUMN "steam_id64" TYPE varchar(20);`
2. `ALTER TABLE "users" ADD COLUMN "steam_account_id32" bigint;` e `ADD COLUMN "steam_profile_url" text;`.
3. `ALTER TABLE "players" ADD COLUMN ...` para os 7 campos Steam acima.
4. Criação de `uq_players_tournament_steam_id64` e `idx_players_steam_id64`.
5. **Backfill SQL idempotente:**
   - Atualizar `users.steam_account_id32` (`(steam_id64::bigint - 76561197960265728)`) e `users.steam_profile_url` (`'https://steamcommunity.com/profiles/' || steam_id64`) onde `users.steam_id64 ~ '^[0-9]{17}$'` e os novos campos estejam `NULL`.
   - Copiar os campos Steam de `users` para `players` onde `players.user_id = users.id` e `players.steam_id64 IS NULL` e `users.steam_id64 IS NOT NULL` (respeitando ausência de conflito no mesmo torneio).

### 2.3. Estados de Prontidão Steam do Jogador (Domínio & DTOs)

Estados lógicos derivados para UI e futuro Bot Worker (sem alterar `playerStatusEnum` `AVAILABLE | DRAFTED` nem `tournamentStatusEnum`):

- **`STEAM_PENDING` ("Steam pendente"):** `isPlayerReadyForBotLobby(player) === false` (`steamId64` ausente ou inválido).
- **`BOT_READY` ("Pronto para Lobby Bot"):** `isPlayerReadyForBotLobby(player) === true` (`steamId64` válido de 17 dígitos e `steamAccountId32` consistente, apto a receber convite de lobby Dota 2 e ter stats pareados por GSI).

#### Atualização de DTOs (`src/types/domain.ts`, `src/features/auth/auth-queries.ts`, `src/server/auth/session.ts`)

- `PlayerDTO` (`src/types/domain.ts`): incluir `steamId64`, `steamAccountId32`, `steamProfileUrl`, `steamPersonaName`, `steamAvatarUrl`, `dotaRankTier`, `steamSyncedAt`, `botLobbyReady`.
- `AuthSession` (`src/server/auth/session.ts`) e `MemberPortalDTO["user"]` (`src/features/auth/auth-queries.ts`): adicionar `steamAccountId32: number | null` e `steamProfileUrl: string | null`.
- `getTournamentPlayersPublic` (`src/server/realtime/snapshot-builder.ts`) e `getMemberPortalData` (`src/features/auth/auth-queries.ts`): selecionar `players.*` com `leftJoin(users, eq(players.userId, users.id))` usando `COALESCE(players.col, users.col)` (prioridade para `players`, fallback transparente para `users`), calculando `botLobbyReady = isPlayerReadyForBotLobby(...)`.

---

## 3. Regras de Negócio & Sincronização

### 3.1. Resolução Universal de Input (`src/features/steam/steam-utils.ts` e `steam-resolver.ts`)

Aceita qualquer um dos seguintes formatos (com trim e suporte opcional a URL sem esquema `https://`, normalizando antes do regex):

1. `https://steamcommunity.com/profiles/<steamId64>` (ou sem esquema / com query params / barra final).
2. `https://steamcommunity.com/id/<vanity>` (ou sem esquema / com query params / barra final).
3. `SteamID64` puro (17 dígitos, convertível em `AccountID32` dentro de `[1, 4294967295]`).
4. `AccountID32` puro (inteiro positivo entre `1` e `4294967295`), convertido para `SteamID64 = BigInt(accountId) + 76561197960265728n`.

Constante oficial: `STEAM_ID64_OFFSET = 76561197960265728n`.

### 3.2. Fallback Resiliente (Steam Web API -> Steam Community XML -> OpenDota API)

> **Atualização — correção de resolução de vanity URL:** o `GET /api/search` da OpenDota busca por _nome de exibição_ (`personaname`), não por vanity URL; sem `STEAM_WEB_API_KEY`, URLs `/id/<vanity>` falhavam com HTTP 400 (ex.: `/id/dizzysch`). A cadeia passou a incluir o endpoint XML público da Steam Community (sem key) antes da OpenDota, e um `VANITY_NOT_FOUND` vindo da Steam passou a ser definitivo. Implementação: `resolveVanity` e `resolveVanityViaSteamCommunityXml` em `src/features/steam/steam-resolver.ts`.

1. **Resolução de Vanity URL (`/id/<vanity>`)** — cadeia em `resolveVanity`; cada passo só avança para o próximo quando falha com `UPSTREAM_UNAVAILABLE` (timeout 5s por chamada):
   - **Com `STEAM_WEB_API_KEY`:** `ISteamUser/ResolveVanityURL/v1` -> Steam Community XML -> OpenDota `/search`.
   - **Sem `STEAM_WEB_API_KEY`:** Steam Community XML -> OpenDota `/search`.
   - **Steam Community XML (`resolveVanityViaSteamCommunityXml`):** `GET https://steamcommunity.com/id/<vanity>/?xml=1` (público, sem key; casa pela própria vanity URL):
     - `<steamID64>` presente e válido -> retorna `{ steamId64, accountId }`.
     - `<error>` contendo "could not be found" -> `VANITY_NOT_FOUND`.
     - Falha de rede, HTTP não-2xx, SteamID64 inválido ou corpo não reconhecido (ex.: página HTML de rate limit) -> `UPSTREAM_UNAVAILABLE` (avança para a OpenDota).
   - **`VANITY_NOT_FOUND` da Steam (API ou XML) é definitivo:** não cai para a OpenDota `/search`, pois essa busca casa por `personaname` e poderia vincular outro jogador que usa a vanity como apelido.
   - **Último recurso — OpenDota:** somente quando a(s) etapa(s) Steam anteriores falharam por indisponibilidade, consulta `GET https://api.opendota.com/api/search?q=<vanity>`:
     - Busca correspondência inequívoca (match exato case-insensitive em `personaname` com resultado único ou único resultado retornado pela busca).
     - Se não houver resultados ou houver ambiguidade irreconciliável, lança `SteamServiceError` (`VANITY_NOT_FOUND` ou `VANITY_AMBIGUOUS` com instrução clara para informar `SteamID64`, `AccountID32` ou URL `/profiles/...`).
2. **Coleta de Perfil e Medalha:**
   - Executa em paralelo (timeout 5s):
     - `OpenDota`: `GET https://api.opendota.com/api/players/{steamAccountId32}` (retorna `rank_tier`, `profile.personaname`, `profile.avatarfull`, `profile.profileurl`).
     - `Steam Web API` (quando `STEAM_WEB_API_KEY` existir): `ISteamUser/GetPlayerSummaries/v2?steamids={steamId64}` (retorna `personaname`, `avatarfull`, `profileurl`).
   - Prioridade de campos: `steamPersonaName`, `steamAvatarUrl` e `steamProfileUrl` priorizam Steam Web API quando disponível e fazem fallback automático para OpenDota (`steamProfileUrl` sempre preenchido com fallback canônico `https://steamcommunity.com/profiles/${steamId64}`); `dotaRankTier` vem do OpenDota.
   - `SteamProfileResult` inclui:
     ```ts
     export interface SteamProfileResult {
       steamId64: string;
       steamAccountId32: number;
       accountId: number;
       steamProfileUrl: string;
       steamPersonaName: string | null;
       steamAvatarUrl: string | null;
       dotaRankTier: number | null;
     }
     ```

#### Impacto no Guia de Uso (correção de vanity URL)

Nenhum ajuste de texto necessário: `docs/guia/guia-de-uso.md` já orienta colar `steamcommunity.com/id/seunick`, que agora funciona também sem `STEAM_WEB_API_KEY`.

### 3.3. Vinculação Cruzada Bidirecional (`users` <-> `players`)

Implementar módulo servidor dedicado `src/server/steam/player-steam-sync.ts`:

1. **Quando o Jogador logado salva/atualiza sua Steam (`syncSteamForAuthenticatedUser`):**
   - Verifica unicidade global em `users` (`users.steamId64 = profile.steamId64` e `users.id != session.userId` -> `409 Conflict`).
   - Dentro de `db.transaction`:
     - Atualiza os 7 campos Steam em `users`.
     - Busca todos os `players` onde `players.userId = session.userId`. Para cada um, verifica se outro `player` no mesmo torneio já possui `steamId64 = profile.steamId64` (se houver conflito, retorna `409 Conflict`). Atualiza os 7 campos Steam nesses `players`.
     - Busca também `players` onde `players.steamId64 = profile.steamId64` e `players.userId IS NULL`: para cada torneio em que o usuário **ainda não possui** outro `player` vinculado (`uq_players_tournament_user`), associa automaticamente `players.userId = session.userId` e atualiza os metadados Steam.
   - Após commit: publica evento SSE `roster_updated` em cada `tournamentId` afetado e executa `revalidatePath`.

2. **Quando o Jogador logado desvincula sua Steam (`unlinkSteamForAuthenticatedUser`):**
   - Limpa os 7 campos Steam em `users` e nos `players` vinculados ao seu `userId` (sem remover `players.userId`), publicando `roster_updated` nos torneios afetados.

3. **Quando o Admin vincula/atualiza Steam em um `player` (`syncSteamForAdminPlayer`):**
   - Dentro de `db.transaction`:
     - Verifica se o `player` existe (`404` se não existir).
     - Verifica se outro `player` do mesmo `tournamentId` já utiliza `profile.steamId64` (`409 Conflict`).
     - Verifica se existe um `user` com `users.steamId64 = profile.steamId64`:
       - Se existir `matchedUser`:
         - Se `player.userId === null` e nenhum outro `player` do mesmo `tournamentId` tiver `userId = matchedUser.id`, associa automaticamente `players.userId = matchedUser.id`.
         - Atualiza campos Steam de `matchedUser` com os dados frescos.
         - Se `player.userId !== null && player.userId !== matchedUser.id`, retorna `409 Conflict` informando que essa conta Steam já pertence a outro usuário cadastrado.
       - Se não existir `matchedUser` com esse `steamId64`, mas `player.userId` já estiver preenchido:
         - Atualiza também os campos Steam do `user` vinculado (`player.userId`).
     - Grava os 7 campos Steam no `player`.
   - Após commit: publica evento SSE `roster_updated` para `player.tournamentId` e revalida caminhos.

4. **Quando o Admin vincula `user` <-> `player` manualmente em `/admin/users` (`linkUserToPlayerInDb`):**
   - Propaga dados Steam entre `user` e `player` quando um deles possui e o outro não; se ambos possuírem `steamId64` diferentes, retorna erro de validação (`409`/`VALIDATION_ERROR`).

### 3.4. Prontidão para Bot Worker (`isPlayerReadyForBotLobby`)

Função pura exportada em `src/features/steam/steam-utils.ts`:

```ts
export function isPlayerReadyForBotLobby(player: {
  steamId64?: string | null;
  steamAccountId32?: number | null;
}): boolean;
```

Regras:

- Retorna `false` se `steamId64` for nulo, vazio ou não tiver 17 dígitos numéricos válidos convertíveis em `AccountID32` no intervalo `[1, 4294967295]`.
- Se `steamAccountId32` estiver definido (`!== null && !== undefined`), exige que seja inteiro válido e exatamente igual a `steamId64ToAccountId(steamId64)`.
- Quando válido, retorna `true`.

---

## 4. Contratos de Dados, Endpoints & Eventos em Tempo Real

### 4.1. Endpoints REST & RBAC

| Método & Rota                                | Auth / RBAC                                   | Entrada (JSON)                                                                                                                                             | Resposta / Códigos                                                                                               |
| -------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `POST /api/profile/steam`                    | `requireAuth()` (401 se anônimo)              | `{ identifier?: string; forceRefresh?: boolean }`                                                                                                          | `200 { ok: true, cached: boolean, profile: SteamSyncProfileDTO, syncedPlayerIds: string[] }` • `400/401/409/502` |
| `DELETE /api/profile/steam`                  | `requireAuth()` (401 se anônimo)              | —                                                                                                                                                          | `200 { ok: true }` • `401`                                                                                       |
| `POST /api/admin/players/[playerId]/steam`   | `requireAdmin()` (401 anônimo, 403 não-admin) | `{ identifier?: string; forceRefresh?: boolean }`                                                                                                          | `200 { ok: true, cached: boolean, player: AdminPlayerDTO }` • `400/401/403/404/409/502`                          |
| `DELETE /api/admin/players/[playerId]/steam` | `requireAdmin()` (401/403)                    | —                                                                                                                                                          | `200 { ok: true, player: AdminPlayerDTO }` • `401/403/404`                                                       |
| `PATCH /api/admin/players/[playerId]`        | `requireAdmin()` (401/403)                    | `{ nickname?: string; mmr?: number \| null; rankLabel?: string \| null; roles?: PlayerRole[]; steamIdentifier?: string \| null; userId?: string \| null }` | `200 { ok: true, player: AdminPlayerDTO }` • `400/401/403/404/409/502`                                           |

### 4.2. Integração com Server Actions de Roster (`src/features/roster/roster-actions.ts`)

- `createPlayerSchema` e `updatePlayerSchema` aceitam `steamIdentifier?: string | null` (e `clearSteam?: boolean` no update).
- `createPlayerAction` e `updatePlayerAction` resolvem o identificador Steam e sincronizam `players` + associação automática de `userId`, emitindo `roster_updated`.

### 4.3. Eventos em Tempo Real (SSE)

Reutiliza o evento `roster_updated` de `src/types/realtime.ts`, propagando os novos campos de `PlayerDTO` para `/t/[slug]/draft`, `/t/[slug]` e `/admin/t/[slug]`.

---

## 5. UI/UX — Fluxos Visíveis para Jogador e Administrador

### 5.1. UI do Jogador (Header, Perfil e Participação em Torneios)

- **`SiteHeader` (`src/components/site-header.tsx`):**
  - Quando `session` está autenticado e `!session.steamId64`: exibir link/badge de ação rápida `"Vincular Steam"` apontando para `/portal#steam-link`.
  - Quando `session.steamId64` está presente: link no card de usuário apontando para `/portal#steam-link`.
- **`SteamLinkCard` (`src/features/steam/components/steam-link-card.tsx`) no `/portal`:**
  - Âncora `id="steam-link"` na `<section>`.
  - Exibir `SteamID64`, `AccountID32` (`steamAccountId32`), link `"Abrir na Steam"` usando `steamProfileUrl` e badge `"Pronto para Lobby Bot"` / `"Steam pendente"`.
- **Seção `"Seu Perfil no Campeonato"` em `MemberPortalView` (`src/features/auth/components/member-portal-view.tsx`):**
  - Exibir badge `"Pronto para Lobby Bot"` / `"Steam pendente"` ao lado do status de inscrição no campeonato e atalho `"Atualizar / Vincular Steam"` para `#steam-link`.

### 5.2. UI do Administrador

- **Nova Página Global `/admin/players` (`src/app/admin/players/page.tsx`):**
  - RSC síncrono (`FeatureErrorBoundary` + `<Suspense>` -> `AdminPlayersManager` -> `AdminPlayersManagerClient`).
  - Acessível pelo `SiteHeader` (link `"Jogadores"` para `ADMIN`), pelo `AdminTournamentIndex` (`/admin`) e pelo `AdminTournamentPanelClient`.
  - Filtros (torneio, busca por nome/SteamID64/AccountID32/username, prontidão Bot Lobby), visualização de badge `"Pronto para Lobby Bot"` / `"Steam pendente"`, formulário inline rápido para vincular/atualizar/desvincular Steam e editar metadados do jogador via APIs `/api/admin/players/[playerId]/steam` e `PATCH /api/admin/players/[playerId]`.
- **Integração no `RosterManagerClient` (`/admin/t/[slug]`, aba `Elenco & Times`):**
  - Campo opcional `"Steam (ID64, AccountID32 ou URL)"` no cadastro e edição de jogadores, e badge `"Pronto para Lobby Bot"` / `"Steam pendente"` + `AccountID32` na tabela.

---

## 6. Plano de Execução (`SPEC05B-01` e `SPEC05B-02`)

- **SPEC05B-01 (Backend & Banco):** Schema `users` + `players`, migration Drizzle + backfill SQL, utilitários e cadeia de resolução de vanity (Steam `ResolveVanityURL` -> Steam Community XML -> OpenDota `/search`, ver 3.2), `isPlayerReadyForBotLobby`, serviço transacional `player-steam-sync.ts`, `POST`/`DELETE /api/profile/steam`, `POST`/`DELETE /api/admin/players/[playerId]/steam`, `PATCH /api/admin/players/[playerId]`, integração em `roster-actions.ts` e `user-admin-service.ts`, DTOs e queries SSE/públicas.
- **SPEC05B-02 (Frontend & Testes):** `SiteHeader`, `BotLobbyReadyBadge`, `SteamLinkCard`, `MemberPortalView`, rota global `/admin/players` (`AdminPlayersManager`), integração no `RosterManagerClient`, testes unitários (conversão `SteamID64 <-> AccountID32`, parsing `/id/` e `/profiles/`, `isPlayerReadyForBotLobby`, vinculação cruzada `user <-> player` e bloqueio RBAC 403/401).
