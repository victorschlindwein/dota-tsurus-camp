# Spec 02 — Múltiplas Posições por Jogador (`POS_1` a `POS_5`)

- **Projeto:** `dota-tsurus-camp` (Comunidade Dota 2 — Tsurus Brusque)
- **Tipo:** Especificação Técnica Incremental (sobre a [Spec 01](file:///workspaces/dota-tsurus-camp/docs/specs/01-arquitetura-campeonato.md))
- **Status:** Em execução (aprovada pelo usuário no ciclo incremental)
- **Escopo:** Substituição do modelo legado de 2 campos (`preferred_role` + `secondary_role`) por um conjunto flexível de **1 até todas as 5 posições** (`POS_1`..`POS_5`) em que o jogador está apto a atuar, cobrindo persistência SQLite/Drizzle + migração idempotente no boot, DTOs, schemas Zod, eventos SSE, seed e UI (Admin, Planilha Pública, Overview e Sala de Capitães).

---

## 1. Modelagem de Domínio e Normalização Canônica

### 1.1 Regra de Negócio

- Cada jogador (`Player`) declara obrigatoriamente **entre 1 e 5 posições distintas** dentre `POS_1`, `POS_2`, `POS_3`, `POS_4` e `POS_5`.
- Não existe distinção hierárquica entre "principal" e "secundária": todas as posições listadas representam funções em que o jogador está apto a jogar (incluindo o caso **Flex / Todas**, quando as 5 posições estão marcadas).

### 1.2 Normalização Canônica

Para garantir determinismo em persistência (`roles_json`), comparações, exibição de badges e payloads SSE:

- **Ordem Canônica Fixa:** `PLAYER_ROLE_ORDER = ["POS_1", "POS_2", "POS_3", "POS_4", "POS_5"] as const`.
- **Função pura `normalizePlayerRoles(roles: ReadonlyArray<PlayerRole>): PlayerRole[]`** (em `src/lib/utils.ts` ou `src/types/domain.ts`, sem dependências de Node/React):
  1. Deduplica os valores recebidos via `Set<PlayerRole>`.
  2. Filtra e ordena segundo `PLAYER_ROLE_ORDER` (`POS_1` → `POS_2` → `POS_3` → `POS_4` → `POS_5`).
  3. Garante invariante: array único sem duplicatas, com `1 <= length <= 5`, sempre em ordem canônica (ex.: `["POS_5", "POS_1", "POS_5"]` normaliza para `["POS_1", "POS_5"]`).
- **Leitura defensiva (`parseRolesJson(raw: string): PlayerRole[]`):**
  1. Executa `JSON.parse(raw)`.
  2. Filtra apenas itens pertencentes a `PLAYER_ROLE_ORDER` e aplica `normalizePlayerRoles`.
  3. Se o array resultante estiver vazio (proteção defensiva para dados corrompidos), retorna `["POS_1"]` como fallback seguro sem quebrar a renderização.

### 1.3 Entidades e Estados Atualizados (`src/types/domain.ts`)

| Entidade                                                 | Alteração                                                        | Contrato Atualizado                                                              |
| -------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **Campeonato (`TournamentSummaryDTO`)**                  | Sem alteração estrutural                                         | `status`: `DRAFT_PENDING \| DRAFT_ACTIVE \| GROUP_STAGE \| PLAYOFFS \| FINISHED` |
| **Time (`TeamDTO`)**                                     | Reflete `PlayerDTO[]` atualizado em `roster`                     | `roster: PlayerDTO[]` ordenado por `draftSlot ASC` (`1..5`)                      |
| **Jogador (`PlayerDTO`)**                                | Remove `preferredRole` e `secondaryRole`; adiciona `roles`       | `roles: PlayerRole[]` (1 a 5 posições únicas, ordem canônica `POS_1..POS_5`)     |
| **Partida (`MatchDTO`)**                                 | Sem alteração                                                    | `stage`, `status`, `bestOf`, placar/kills e DAG de playoffs preservados          |
| **Sessão de Draft (`DraftSessionDTO` / `DraftPickDTO`)** | `DraftPickDTO` substitui `playerPreferredRole` por `playerRoles` | `playerRoles: PlayerRole[]` (1 a 5 posições únicas)                              |

```ts
// src/types/domain.ts
export type PlayerRole = "POS_1" | "POS_2" | "POS_3" | "POS_4" | "POS_5";

export const PLAYER_ROLE_ORDER: readonly PlayerRole[] = [
  "POS_1",
  "POS_2",
  "POS_3",
  "POS_4",
  "POS_5",
] as const;

export interface PlayerDTO {
  id: string;
  tournamentId: string;
  nickname: string;
  mmr: number | null;
  rankLabel: string | null;
  roles: PlayerRole[]; // 1..5 posições únicas em ordem canônica
  status: PlayerStatus;
  teamId: string | null;
  isCaptain: boolean;
  draftSlot: number | null;
}
```

---

## 2. Persistência SQLite, Schema Drizzle e Migração Idempotente

### 2.1 Tabela `players` (`src/server/db/schema.ts` e `SCHEMA_SQL` em `src/server/db/client.ts`)

- **Remoção de colunas legadas:** remover `preferred_role` (`preferredRole`) e `secondary_role` (`secondaryRole`), bem como os checks `chk_players_preferred_role` e `chk_players_secondary_role`.
- **Nova coluna:** `roles_json TEXT NOT NULL` (`rolesJson: text("roles_json").notNull()`).
- **Nova constraint CHECK:**
  ```sql
  CHECK(json_valid(roles_json) AND json_array_length(roles_json) BETWEEN 1 AND 5)
  ```
  Em Drizzle (`src/server/db/schema.ts`):
  ```ts
  check(
    "chk_players_roles_json",
    sql`json_valid(${table.rolesJson}) AND json_array_length(${table.rolesJson}) BETWEEN 1 AND 5`,
  );
  ```
- **Índice de Pool (`idx_players_pool`):**
  - Substituir `index("idx_players_pool").on(table.tournamentId, table.status, table.preferredRole)` por:
    ```ts
    index("idx_players_pool").on(table.tournamentId, table.status);
    ```
    (Em SQL: `CREATE INDEX IF NOT EXISTS idx_players_pool ON players(tournament_id, status);`).
  - Justificativa: a filtragem por posição ocorre sobre o array JSON do pool do torneio (dezenas de registros em memória nos componentes/queries, ou `json_each` se necessário no futuro), não havendo coluna escalar única para indexação B-Tree.
- **Colunas preservadas:** `id`, `tournament_id`, `nickname`, `mmr`, `rank_label`, `status`, `team_id`, `is_captain`, `draft_slot`, `username`, `password_hash`, `role`, `created_at` e índices `uq_players_tournament_nickname`, `uq_players_team_slot`, `username` (`UNIQUE`).

### 2.2 Estratégia de Migração Idempotente no Boot (`src/server/db/client.ts`)

Bancos SQLite locais já existentes (`data/tsurus-camp.db`) criados sob a Spec 01 possuem `preferred_role` e `secondary_role` e **não** possuem `roles_json`. Como `CREATE TABLE IF NOT EXISTS players` não altera tabelas preexistentes, `createSqliteInstance()` deve executar `migratePlayersRolesSchema(sqlite)` no boot.

**Fluxo exato e idempotente:**

1. Executar `sqlite.exec(SCHEMA_SQL)` (com `idx_players_pool` sobre `(tournament_id, status)` criado após a migração ou compatível com ambos).
2. Inspecionar colunas atuais via `PRAGMA table_info(players)`:
   ```ts
   const columns = sqlite.pragma("table_info(players)") as Array<{
     name: string;
   }>;
   const hasRolesJson = columns.some((c) => c.name === "roles_json");
   const hasPreferredRole = columns.some((c) => c.name === "preferred_role");
   ```
3. **Condição de saída rápida (idempotência):**
   - Se `hasRolesJson && !hasPreferredRole`: tabela já está no schema novo → retornar sem modificações.
4. **Condição de migração (`!hasRolesJson && hasPreferredRole`):**
   - Desabilitar temporariamente `PRAGMA foreign_keys = OFF;` (exigência oficial do SQLite para `DROP TABLE` / `RENAME TABLE` quando há FKs apontando para `players`, como `draft_picks.player_id` e `teams.captain_player_id`).
   - Executar dentro de `sqlite.transaction(() => { ... }).immediate()`:
     1. Criar tabela `players_new` com o DDL atualizado (incluindo `roles_json TEXT NOT NULL CHECK(json_valid(roles_json) AND json_array_length(roles_json) BETWEEN 1 AND 5)` e todas as FKs/CHECKs originais).
     2. Ler todas as linhas de `players` existentes (`SELECT * FROM players`).
     3. Para cada linha, converter `(preferred_role, secondary_role)` usando `normalizePlayerRoles([row.preferred_role, row.secondary_role].filter(isValidPlayerRole))` (fallback `["POS_1"]` se ambos inválidos) e inserir em `players_new` com `roles_json = JSON.stringify(roles)`, preservando integralmente `id`, `tournament_id`, `nickname`, `mmr`, `rank_label`, `status`, `team_id`, `is_captain`, `draft_slot`, `username`, `password_hash`, `role` e `created_at`.
     4. `DROP TABLE players;`
     5. `ALTER TABLE players_new RENAME TO players;`
     6. Recriar os índices da tabela `players`:
        - `CREATE UNIQUE INDEX IF NOT EXISTS uq_players_tournament_nickname ON players(tournament_id, nickname);`
        - `CREATE UNIQUE INDEX IF NOT EXISTS uq_players_team_slot ON players(team_id, draft_slot);`
        - `CREATE INDEX IF NOT EXISTS idx_players_pool ON players(tournament_id, status);`
   - Reabilitar `PRAGMA foreign_keys = ON;`.
   - Executar `PRAGMA foreign_key_check;` e lançar erro se retornar qualquer inconsistência.

> **Observação de Drizzle Kit:** `src/server/db/schema.ts` deve estar 100% espelhado com `SCHEMA_SQL` para que comandos `drizzle-kit` em desenvolvimento não gerem diffs divergentes.

---

## 3. Contratos de Dados, Validação Zod e Payloads em Tempo Real (SSE)

### 3.1 Validação Zod (`src/features/roster/roster-schemas.ts`)

Substituir `optionalRoleSchema`, `preferredRole` e `secondaryRole` por `playerRolesSchema`:

```ts
export const playerRoleSchema = z.enum([
  "POS_1",
  "POS_2",
  "POS_3",
  "POS_4",
  "POS_5",
]);

export const playerRolesSchema = z
  .array(playerRoleSchema)
  .min(1, "Selecione pelo menos uma posição.")
  .max(5, "Selecione no máximo 5 posições.")
  .transform((roles) => normalizePlayerRoles(roles))
  .refine((roles) => roles.length >= 1 && roles.length <= 5, {
    message: "Selecione entre 1 e 5 posições válidas.",
  });

export const createPlayerSchema = z.object({
  tournamentId: z.string().min(1),
  nickname: z.string().trim().min(1, "Nickname obrigatório.").max(40),
  mmr: optionalMmrSchema.default(null),
  rankLabel: optionalTextSchema.default(null),
  roles: playerRolesSchema,
});

export const updatePlayerSchema = z.object({
  tournamentId: z.string().min(1),
  playerId: z.string().min(1),
  nickname: z.string().trim().min(1).max(40).optional(),
  mmr: optionalMmrSchema.optional(),
  rankLabel: optionalTextSchema.optional(),
  roles: playerRolesSchema.optional(),
});
```

- **Regra de deduplicação + normalização:** Caso um caller envie `["POS_3", "POS_1", "POS_3"]`, o `.transform(normalizePlayerRoles)` deduplica e ordena canonicamente para `["POS_1", "POS_3"]`. O `.max(5)` antes do `.transform` garante o teto de 5 itens no payload.

### 3.2 Server Actions & Queries (`roster-actions.ts` e `roster-queries.ts`)

- `createPlayerAction` (`src/features/roster/roster-actions.ts`): grava `rolesJson: JSON.stringify(parsed.data.roles)` na tabela `players`.
- `updatePlayerAction` (`src/features/roster/roster-actions.ts`): atualiza `rolesJson: JSON.stringify(parsed.data.roles)` quando `parsed.data.roles !== undefined`.
- `getTournamentRosterData` (`src/features/roster/roster-queries.ts`): consome `getTournamentPlayersPublic` e `getTournamentTeamsPublic`, passando a expor `PlayerDTO.roles`.

### 3.3 Contratos SSE (`src/types/realtime.ts`, `snapshot-builder.ts`, `draft-commit.ts`, `use-tournament-stream.ts`)

#### `DraftPickDTO` (`src/types/realtime.ts`)

```ts
export interface DraftPickDTO {
  id: string;
  pickIndex: number;
  roundNumber: number;
  pickInRound: number;
  teamId: string;
  playerId: string;
  playerNickname: string;
  playerRoles: PlayerRole[]; // substitui playerPreferredRole
  playerMmr: number | null;
  playerRankLabel: string | null;
  pickSource: PickSource;
  pickedAt: number;
}
```

#### Payloads SSE Impactados (`TournamentLiveEvent`)

| Evento SSE                                            | Campos Atualizados no Payload                                                                       | Origem / Impacto                                                                               |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `sync_snapshot`                                       | `snapshot.teams[].roster[].roles`, `snapshot.availablePool[].roles`, `snapshot.picks[].playerRoles` | `buildTournamentSnapshotById` / `buildTournamentSnapshotBySlug`                                |
| `draft_pick_committed`                                | `pick.playerRoles: PlayerRole[]`                                                                    | `executeAtomicDraftPick` (`src/server/realtime/draft-commit.ts`)                               |
| `draft_corrected`                                     | `picks[].playerRoles`, `availablePool[].roles`, `teams[].roster[].roles`                            | `adminRevertLastPickAction` e `adminReplacePickAction` (`src/features/draft/draft-actions.ts`) |
| `roster_updated`                                      | `teams[].roster[].roles`, `availablePool[].roles`                                                   | `buildRosterUpdatedEvent` (`src/features/roster/roster-actions.ts`)                            |
| `tournament_phase_changed`                            | `teams[].roster[].roles`                                                                            | Transição para `PLAYOFFS` / reversão para `GROUP_STAGE`                                        |
| `draft_state_changed` / `match_updated` / `heartbeat` | Sem campos de jogador                                                                               | Inalterados                                                                                    |

#### Ajustes nos Builders e Hook de Stream

1. **`src/server/realtime/snapshot-builder.ts`:**
   - `getTournamentPlayersPublic`: selecionar `rolesJson: players.rolesJson` (removendo `preferredRole` e `secondaryRole`) e mapear `roles: parseRolesJson(r.rolesJson)`.
   - `getTournamentDraftPicksPublic`: selecionar `playerRolesJson: players.rolesJson` (removendo `playerPreferredRole`) e mapear `playerRoles: parseRolesJson(r.playerRolesJson)`.
2. **`src/server/realtime/draft-commit.ts`:**
   - Selecionar `rolesJson: players.rolesJson` nas queries de `AUTO_TIMEOUT` e `CAPTAIN`/`ADMIN_OVERRIDE`.
   - Construir `DraftPickDTO` com `playerRoles: parseRolesJson(selectedPlayerRow.rolesJson)`.
3. **`src/features/draft/hooks/use-tournament-stream.ts`:**
   - Em `applyCommittedPickToTeams`, quando `poolPlayer` não existir em `availablePool` (branch de fallback), construir o `PlayerDTO` com `roles: pick.playerRoles` em vez de `preferredRole` / `secondaryRole`.

> **Nota de compatibilidade de eventos históricos (`tournament_events`):** Caso existam eventos legados gravados na tabela `tournament_events` antes da migração, na execução da migração `players` no boot pode-se limpar eventos antigos ou descartar payloads incompatíveis para garantir `sync_snapshot` limpo aos clientes conectados.

---

## 4. Seed de Exemplo (`src/server/db/seed.ts`)

Atualizar `DEFAULT_TEAM_TEMPLATES` e `POOL_PLAYER_SEED` para usar `roles: PlayerRole[]` e gravar `rolesJson: JSON.stringify(normalizePlayerRoles(roles))`:

1. **Capitães (`DEFAULT_TEAM_TEMPLATES`):**
   - Incluir diversidade realista: capitães especialistas (1 posição, ex.: `["POS_1"]`), capitães duplos (2 posições, ex.: `["POS_2", "POS_4"]`), versáteis (3 posições, ex.: `["POS_3", "POS_4", "POS_5"]`) e ao menos 1 capitão **Flex / Todas** (`["POS_1", "POS_2", "POS_3", "POS_4", "POS_5"]`).
2. **Pool de Jogadores (`POOL_PLAYER_SEED`):**
   - Garantir exemplos explícitos em todas as faixas de multiplicidade:
     - **1 posição** (ex.: `["POS_1"]`, `["POS_5"]`).
     - **2 posições** (ex.: `["POS_1", "POS_2"]`, `["POS_4", "POS_5"]`).
     - **3 posições** (ex.: `["POS_2", "POS_3", "POS_4"]`, `["POS_1", "POS_3", "POS_5"]`).
     - **4 posições** (ex.: `["POS_1", "POS_2", "POS_3", "POS_4"]`).
     - **Todas as 5 posições ("Flex / Todas")** (ao menos 2–3 jogadores com `["POS_1", "POS_2", "POS_3", "POS_4", "POS_5"]`).
   - Fallback para `desiredPoolCount > POOL_PLAYER_SEED.length`: gerar combinações válidas derivadas de `ROLES[i % ROLES.length]`, incluindo casos multi-role.

---

## 5. Especificação de UI

### 5.1 Badges e Helpers de Exibição (`src/features/draft/components/role-badge.tsx` e `src/lib/utils.ts`)

1. **`src/lib/utils.ts`:**
   - Manter `PLAYER_ROLE_LABELS` (`"Pos 1 (HC)"`, `"Pos 2 (Mid)"`, `"Pos 3 (Off)"`, `"Pos 4 (Sup 4)"`, `"Pos 5 (Hard Sup)"`).
   - Adicionar `PLAYER_ROLE_SHORT_LABELS`: `{ POS_1: "P1", POS_2: "P2", POS_3: "P3", POS_4: "P4", POS_5: "P5" }`.
   - Adicionar `formatPlayerRolesText(roles: ReadonlyArray<PlayerRole>): string`:
     - Se `roles.length === 5`: retorna `"Todas (P1–P5)"`.
     - Caso contrário: retorna `roles.map((r) => PLAYER_ROLE_SHORT_LABELS[r]).join(", ")` (ex.: `"P1, P3, P5"`).
     - Uso principal: texto legível em `<option>` de `<select>` (capitão no Admin, God Mode "Forçar Pick" e "Substituir Pick") e atributos `title`/`aria-label`.

2. **`src/features/draft/components/role-badge.tsx`:**
   - Criar `PlayerRolesBadges({ roles, compact = false }: { roles: PlayerRole[]; compact?: boolean })` (mantendo `PlayerRoleBadge` como primitivo unitário de uma role):
     - **Caso `roles.length === 5` (Flex / Todas):**
       - Renderiza uma badge especial diferenciada (ex.: `"Flex (Todas)"` em modo padrão ou `"Todas (P1–P5)"` em `compact`), com `title="Apto em todas as posições: Pos 1, Pos 2, Pos 3, Pos 4, Pos 5"` e `aria-label="Apto em todas as 5 posições"`.
     - **Caso `1 <= roles.length <= 4`:**
       - Renderiza todas as posições declaradas em ordem canônica dentro de um wrapper `<div className="flex flex-wrap items-center gap-1">` usando `<PlayerRoleBadge key={role} role={role} compact={compact} />`.

### 5.2 Admin — Cadastro, Edição e Seletores (`roster-manager-client.tsx` e `admin-tournament-panel-client.tsx`)

1. **Cadastro de Novo Jogador (`roster-manager-client.tsx`):**
   - Substituir os dois `<select>` (`Posição Principal` e `Posição Secundária`) por um grupo acessível (`<fieldset>` + `<legend>` `"Posições Aptas (1 a 5)"`):
     - 5 botões/checkboxes acessíveis (`POS_1` a `POS_5`), com rótulo claro (`Pos 1 (HC)` .. `Pos 5 (Hard Sup)`).
     - **Botão rápido `"Todas as posições"`** no cabeçalho do grupo:
       - Se nem todas as 5 posições estiverem marcadas: marca todas `["POS_1", "POS_2", "POS_3", "POS_4", "POS_5"]`.
       - Se todas as 5 já estiverem marcadas: alterna de volta para `["POS_1"]`.
     - Indicador de contagem no cabeçalho: ex. `1/5 selecionada(s)` ou `Todas (5/5)`.
     - Validação inline no cliente: se o admin desmarcar todas (`0` selecionadas), exibir mensagem inline `"Selecione pelo menos 1 posição."` e desabilitar o botão de submit.
     - Ao concluir criação com sucesso, resetar `roles` para o padrão `["POS_1"]`.

2. **Edição Inline na Tabela de Jogadores (`roster-manager-client.tsx`):**
   - `startEditPlayer(p)` inicializa `editRoles` com `p.roles`.
   - Na célula da coluna `Posição` em modo edição (`isEditing`): exibir toggles compactos `P1`..`P5` + botão rápido `"Todas"` na mesma linha/wrap.
   - Em modo leitura: exibir `<PlayerRolesBadges roles={player.roles} compact />`.

3. **Seletores `<select>` no Admin (`roster-manager-client.tsx` e `admin-tournament-panel-client.tsx`):**
   - Dropdowns `Capitão Inicial (opcional)`, `Selecionar capitão para ...`, `Forçar Pick` e `Substituir Pick`: atualizar exibição da opção para `${p.nickname} (${formatPlayerRolesText(p.roles)})`.

### 5.3 Planilha Pública (`live-draft-board-client.tsx`), Sala de Capitães (`captain-draft-room-client.tsx`) e Overview (`tournament-overview.tsx`)

1. **Filtro por Posição (Planilha Pública e Sala de Capitães):**
   - Manter os botões de filtro `ALL` ("Todas") e `POS_1`..`POS_5`.
   - **Regra de filtragem:**
     ```ts
     if (roleFilter !== "ALL" && !player.roles.includes(roleFilter)) {
       return false;
     }
     ```
   - Um jogador com `roles = ["POS_1", "POS_3", "POS_5"]` aparece ao filtrar `ALL`, `POS_1`, `POS_3` ou `POS_5`; um jogador com todas as 5 posições aparece em **todos** os filtros de posição.

2. **Exibição de Badges:**
   - **`live-draft-board-client.tsx`:**
     - Banner `Última Escolha`: `<PlayerRolesBadges roles={lastCommittedPick.playerRoles} />`.
     - Célula do Capitão e Células de Picks (Slots 2..5): `<PlayerRolesBadges roles={player.roles} compact />`.
     - Pool Disponível: `<PlayerRolesBadges roles={player.roles} compact />` e remoção do texto legado `Sec: ...`.
   - **`captain-draft-room-client.tsx`:**
     - Painel lateral `Seu Elenco`: `<PlayerRolesBadges roles={member.roles} compact />`.
     - Pool Disponível: `<PlayerRolesBadges roles={player.roles} compact />` e remoção do texto legado `Sec: ...`.
   - **`tournament-overview.tsx`:**
     - Exibir `<PlayerRolesBadges roles={captain.roles} compact />` e `<PlayerRolesBadges roles={player.roles} compact />`.

---

## 6. Plano de Execução e Critérios de Aceite

### 6.1 Tarefas de Backend (`backend-engineer`)

- **Task BE-1 — Domínio, Persistência, Migração e Seed:**
  - `src/types/domain.ts`, `src/lib/utils.ts`
  - `src/server/db/schema.ts`, `src/server/db/client.ts`, `src/server/db/seed.ts`
- **Task BE-2 — Zod, Actions, Realtime SSE e Testes:**
  - `src/types/realtime.ts`
  - `src/features/roster/roster-schemas.ts`, `src/features/roster/roster-actions.ts`
  - `src/server/realtime/snapshot-builder.ts`, `src/server/realtime/draft-commit.ts`
  - Testes unitários `node --test` cobrindo normalização, Zod e migração idempotente SQLite.

### 6.2 Tarefas de Frontend (`frontend-engineer`)

- **Task FE-1 — Stream Hook & Badges de Posição:**
  - `src/features/draft/hooks/use-tournament-stream.ts`
  - `src/features/draft/components/role-badge.tsx`
- **Task FE-2 — Painel Administrativo:**
  - `src/features/roster/components/roster-manager-client.tsx`
  - `src/features/tournament/components/admin-tournament-panel-client.tsx`
- **Task FE-3 — Planilha Pública, Sala de Capitães e Overview:**
  - `src/features/draft/components/live-draft-board-client.tsx`
  - `src/features/draft/components/captain-draft-room-client.tsx`
  - `src/features/tournament/components/tournament-overview.tsx`

### 6.3 Critérios de Aceite (`qa-reviewer`)

- [ ] `npm run lint` sem erros ou warnings bloqueantes.
- [ ] `npm run build` concluído com sucesso (`tsc` estrito sem referências residuais a `preferredRole` / `secondaryRole` / `playerPreferredRole`).
- [ ] `node --test` passando 100%.
- [ ] Validação no navegador via MCP `chrome-devtools` do cadastro de um jogador com todas as 5 posições e da filtragem dele na tela pública e sala de capitães.
