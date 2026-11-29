# Spec 01 — Arquitetura Completa do Sistema de Campeonatos e Draft ao Vivo (`dota-tsurus-camp`)

- **Projeto:** `dota-tsurus-camp` (Comunidade Dota 2 — Tsurus Brusque)
- **Status:** Especificação atualizada (`cacheComponents: false`, Md1/Md3, God Mode com cascata DAG, `N >= 4` times dinâmico) — Aguardando aprovação final para Fase 2 (Implementação)
- **Stack Alvo:** Next.js `16.2.12` (App Router em `src/app/`), React `19`, TypeScript estrito, Tailwind CSS v4, SQLite (`better-sqlite3` + Drizzle ORM), Server-Sent Events (SSE), Zod.

---

## 1. Contexto, Visão Geral e Princípios Arquiteturais

### 1.1 Objetivo

Fornecer uma plataforma web local/self-hosted para organizar campeonatos de Dota 2 do **Tsurus Brusque**, cobrindo:

1. Gestão de campeonatos, pool de jogadores (com posição preferencial e MMR/Rank opcional) e montagem de times com vinculação de capitães.
2. **Snake Draft ao vivo** com sala exclusiva para capitães, cronômetro autoritativo no servidor e _auto-pick_ aleatório automático no estouro do tempo.
3. **Planilha Pública ao Vivo** (somente leitura, sem login) sincronizada em tempo real para espectadores e jogadores acompanharem o draft, a classificação da fase de grupos e o chaveamento dos playoffs.
4. **Motor de Competição Híbrido** (`SINGLE_ROUND_ROBIN` seguido de `ASYMMETRIC_DOUBLE_ELIMINATION`).

### 1.2 Atores do Sistema

| Ator                    | Autenticação (MVP)                                                        | Responsabilidades e Permissões                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Admin / Organizador** | Chave secreta (`TSURUS_ADMIN_KEY`) -> cookie `HttpOnly` assinado via HMAC | **God Mode completo:** criar/configurar campeonatos (`N >= 4` times e formatos `bestOf`); cadastrar jogadores e times/capitães; iniciar/pausar/retomar o draft, forçar/editar/reverter picks e estado do draft; iniciar/jogar qualquer partida com dois times definidos fora de ordem; editar placares/kills/W.O., forçar vencedor e reverter partidas finalizadas (com cascata controlada); resolver empate absoluto manual e avançar/reverter fases. |
| **Capitão (`Captain`)** | Link/token único opaco por time (`captainToken`)                          | Acessar a Sala de Capitães do seu time; visualizar pool disponível com filtros; executar `pick` exclusivamente durante o turno ativo do seu time.                                                                                                                                                                                                                                                                                                      |
| **Espectador Público**  | Nenhuma (acesso aberto somente leitura)                                   | Acompanhar a Planilha Pública do draft ao vivo, tabela da fase de grupos e chaveamento dos playoffs em tempo real.                                                                                                                                                                                                                                                                                                                                     |

### 1.3 Princípios Arquiteturais

Alinhado a `AGENTS.md` e à skill `nextjs-app-architecture`:

1. **Pages compõem, nunca buscam dados (Renderização Dinâmica com `cacheComponents: false`):** `src/app/**/page.tsx` e `layout.tsx` permanecem síncronos (`params.then()` / `searchParams.then()`), rendem o shell estático imediatamente e posicionam `<Suspense>` e `<ErrorBoundary>` ao redor dos componentes de feature. No MVP, `cacheComponents` permanece `false`, priorizando leitura dinâmica direta no servidor + SSE + `revalidatePath()`/`refresh()`, sem `'use cache'`, `cacheTag`, `updateTag` ou arquivos `<domain>-cache.ts`.
2. **Feature-Sliced RSC:** Domínios vivem em `src/features/<domain>/` com `<domain>-queries.ts` (`import 'server-only'`), `<domain>-actions.ts` (`'use server'`), `<domain>-schemas.ts` (Zod) e `components/` com `*Skeleton` co-localizado ao final do arquivo do componente.
3. **Desacoplamento Transporte / Regra / UI:**
   - Regras de negócio (Snake Draft, desempate Round Robin, geração e progressão da chave Asymmetric Double Elimination) são funções TypeScript puras e determinísticas, sem dependência de React, HTTP ou banco.
   - Transporte em tempo real (SSE + `EventSource`) vive em hooks/módulos isolados; componentes visuais apenas consomem snapshots e ações tipadas.
4. **Simplicidade de Validação nas Actions:** Embora `.agents/skills/next-action-handler/` documente uma stack baseada em `better-auth` + `next-safe-action` + `pino`, o MVP não utiliza contas de usuário (`better-auth`). Adotamos diretamente o padrão enxuto da skill `nextjs-app-architecture`: Server Actions com `'use server'`, validação Zod, checagem explícita de auth no servidor (`requireAdmin` / `requireCaptain`) e retorno em união discriminada (`{ ok: true, ... } | { ok: false, code, error }`).
5. **Governança God Mode com Integridade Referencial:** Intervenções manuais do Admin executam dentro de transações SQLite `BEGIN IMMEDIATE` que preservam invariantes do Snake Draft e do grafo acíclico direcionado (DAG) de playoffs mediante propagação e reversão em cascata determinística.

---

## 2. Migração `pages/` -> `src/app/`, TypeScript Estrito e Tailwind CSS

### 2.1 Diagnóstico do Estado Atual do Repositório

- `package.json`: Next.js `16.2.12`, React `^19.0.0`, React DOM `^19.0.0`, ESLint `^9.39.5`, `eslint-config-next` `^16.2.12`, Prettier `^3.10.1`, Husky `^9.1.7`.
- Estrutura atual: apenas `pages/index.js` (placeholder `ROVARIS`), sem `src/`, sem `tsconfig.json` e sem Tailwind CSS instalado.
- `eslint.config.mjs`: flat config v9 com `eslint-config-next/core-web-vitals` e `eslint-config-prettier/flat`.

### 2.2 Plano de Migração Estrutural

1. **Instalação de dependências de plataforma e estilização:**
   - Produção: `drizzle-orm`, `better-sqlite3`, `zod`, `lucide-react` (opcional para ícones UI) e `clsx` / `tailwind-merge`.
   - Desenvolvimento: `typescript`, `@types/node`, `@types/react`, `@types/react-dom`, `@types/better-sqlite3`, `drizzle-kit`, `tailwindcss`, `@tailwindcss/postcss`, `postcss`.
2. **Remoção de `pages/`:**
   - Criar `src/app/layout.tsx`, `src/app/page.tsx` e `src/app/globals.css`.
   - Remover `pages/index.js` e o diretório `pages/` na mesma entrega inicial para evitar conflito de rotas com o App Router.
3. **Configuração de TypeScript Estrito (`tsconfig.json`):**
   - `"strict": true`
   - `"noUncheckedIndexedAccess": true`
   - `"noImplicitOverride": true`
   - `"noFallthroughCasesInSwitch": true`
   - `"forceConsistentCasingInFileNames": true`
   - `"module": "esnext"`, `"moduleResolution": "bundler"`, `"jsx": "react-jsx"`, `"incremental": true`
   - `"paths": { "@/*": ["./src/*"] }`
   - `"include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts", ".next/dev/types/**/*.ts"]`
   - Uso obrigatório dos helpers globais gerados pelo Next.js 16 (`PageProps<'/rota'>`, `LayoutProps<'/rota'>`, `RouteContext<'/api/...'>`) sem redigitar `{ params: Promise<...> }`.
4. **Configuração do Next.js (`next.config.ts`):**
   - `serverExternalPackages: ['better-sqlite3']` para impedir empacotamento nativo incorreto pelo bundler.
   - `cacheComponents: false` explícito no MVP: dado o alto volume de mutações em tempo real (`DraftWatchdog` em background e intervenções manuais do Admin God Mode), o projeto prioriza renderização dinâmica simples com stream SSE autoritativo e revalidação direta (`revalidatePath()` / `refresh()`), evitando complexidade de `'use cache'`, `cacheTag` e `updateTag`. Todas as invariantes estruturais de `nextjs-app-architecture` (`params.then()`, `<Suspense>`, `*Skeleton` co-localizado, `import 'server-only'` em `*-queries.ts` e `'use server'` em `*-actions.ts`) são mantidas integralmente.
5. **Configuração de Tailwind CSS v4 e Lint:**
   - `postcss.config.mjs` configurando `@tailwindcss/postcss`.
   - `src/app/globals.css` com `@import "tailwindcss";` e `@theme` definindo tokens semânticos de alto contraste (tema escuro estilo broadcast/Dota 2 para Planilha Pública, Sala de Capitães e Chaveamento, com `tabular-nums` para cronômetros e estatísticas).
   - `eslint.config.mjs`: adicionar `eslint-config-next/typescript` junto a `core-web-vitals` e `prettier`, ignorando `data/**` e `drizzle/**` quando aplicável.
   - `.gitignore`: adicionar `data/`, `*.db`, `*.db-wal`, `*.db-shm`, `.env.local`.

### 2.3 Estrutura Alvo de Pastas (`src/`)

```text
src/
  instrumentation.ts                # Hook nativo Next.js: recupera DraftWatchdog no boot do servidor
  app/
    layout.tsx                      # RootLayout síncrono (fontes, header shell, toaster)
    globals.css                     # Tailwind CSS v4 + design tokens
    page.tsx                        # Home pública (lista campeonatos)
    error.tsx                       # Error boundary global de segmento
    not-found.tsx                   # 404 amigável
    t/[slug]/
      layout.tsx                    # Shell do campeonato (tabs: Draft | Grupos & Playoffs)
      page.tsx                      # Redireciona ou compõe visão ativa do campeonato
      draft/page.tsx                # Planilha Pública ao Vivo
      bracket/page.tsx              # Classificação Round Robin + Chaveamento Playoffs ao Vivo
      captain/[token]/page.tsx      # Sala de Capitães (token único)
    admin/
      login/page.tsx                # Autenticação admin
      page.tsx                      # Lista e criação de campeonatos
      t/[slug]/page.tsx             # Painel de gestão do campeonato
    api/
      health/route.ts               # Healthcheck DB + serverTime
      tournaments/[slug]/events/route.ts # Stream SSE autoritativo
  features/
    tournament/
      tournament-queries.ts         # import 'server-only'
      tournament-actions.ts         # 'use server' (CRUD torneio, resolveTiebreak, advanceToPlayoffs, adminRevertToGroupStage)
      tournament-schemas.ts         # Schemas Zod
      standings-engine.ts           # Função pura: Berger N>=4, cálculo de pontos (Md1/Md2/Md3) + desempate
      bracket-engine.ts             # Função pura: geração dinâmica N>=4, propagação e cascata DAG
      components/                   # TournamentList, StandingsBoard, PlayoffBracket, AdminPanels + *Skeleton
    roster/
      roster-queries.ts             # import 'server-only'
      roster-actions.ts             # 'use server' (CRUD jogadores/times, vínculo de capitão)
      roster-schemas.ts
      components/                   # PlayerPoolManager, TeamRosterGrid + *Skeleton
    draft/
      draft-queries.ts              # import 'server-only'
      draft-actions.ts              # 'use server' (start/pause/resume/pick/adminOverridePick/adminRevertLastPick/adminReplacePick/adminSetDraftState)
      draft-schemas.ts
      draft-engine.ts               # Função pura: ordem Snake Draft, slot, cálculo de turno
      hooks/
        use-tournament-stream.ts    # Hook cliente SSE com reconexão e resync
        use-server-countdown.ts     # Hook cliente de cronômetro com clockOffsetMs
      components/                   # LiveDraftBoard, CaptainDraftRoom + *Skeleton + leaves *-client.tsx
    match/
      match-queries.ts              # import 'server-only'
      match-actions.ts              # 'use server' (setMatchLive, recordMatchResult, adminForceMatchWinner, adminRevertMatch)
      match-schemas.ts
      components/                   # MatchScheduleList, MatchResultFormClient + *Skeleton
  components/
    site-header.tsx                 # Header único do shell
    ui/                             # Primitivos: button, badge, skeleton, confirm-dialog, error-boundary (unstable_catchError)
  server/
    db/
      client.ts                     # Singleton better-sqlite3 + PRAGMAs + Drizzle instance
      schema.ts                     # Schema relacional Drizzle
      seed.ts                       # Seed local idempotente (default 6 times / 30+ jogadores; parametrizável para N>=4)
    realtime/
      event-bus.ts                  # Pub/Sub in-process em globalThis
      draft-watchdog.ts             # Scheduler autoritativo de timeout em globalThis
      snapshot-builder.ts           # Monta TournamentSnapshot completo a partir do DB
    auth/
      admin.ts                      # Cookie HMAC + verificação TSURUS_ADMIN_KEY
      captain.ts                    # Hash SHA-256 + resolução segura de capitão por token
  types/
    domain.ts                       # DTOs puros compartilhados entre queries, engines e UI
    realtime.ts                     # União discriminada dos eventos SSE
  lib/
    utils.ts                        # Helpers genéricos (cn, formatação segura)
```

---

## 3. Persistência Local para o MVP

### 3.1 Escolha Tecnológica: SQLite (`better-sqlite3` + Drizzle ORM)

- **Justificativa:**
  1. **Zero dependência externa:** Persistência em arquivo único (`data/tsurus-camp.db`), trivial para rodar localmente em eventos presenciais, fazer backup (`sqlite3 .backup` ou cópia com checkpoint) e resetar via seed.
  2. **Transações síncronas `BEGIN IMMEDIATE`:** `better-sqlite3` adquire lock de escrita imediato dentro de `db.transaction(...).immediate()`, garantindo serialização estrita entre `submitDraftPick` (capitão) e `executeAutoPickTimeout` (watchdog) sem necessidade de locks distribuídos.
  3. **Concorrência segura com WAL:** Na inicialização de `src/server/db/client.ts`:
     - `PRAGMA journal_mode = WAL;` (leituras concorrentes em SSE/RSC não bloqueiam escritas).
     - `PRAGMA synchronous = NORMAL;`
     - `PRAGMA foreign_keys = ON;`
     - `PRAGMA busy_timeout = 5000;`
  4. **Segurança de tipos:** Drizzle ORM + migrations SQL geradas por `drizzle-kit` garantem alinhamento entre o banco e os tipos TypeScript.

### 3.2 Esquema Relacional Completo

#### Tabela `tournaments`

| Coluna                | Tipo SQLite | Constraints / Default                                        | Descrição                                                                        |
| --------------------- | ----------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `id`                  | `TEXT`      | `PRIMARY KEY`                                                | UUID / ID único                                                                  |
| `slug`                | `TEXT`      | `NOT NULL UNIQUE`                                            | Identificador amigável na URL (`tsurus-cup-01`)                                  |
| `name`                | `TEXT`      | `NOT NULL`                                                   | Nome do campeonato                                                               |
| `status`              | `TEXT`      | `NOT NULL DEFAULT 'DRAFT_PENDING'`                           | `'DRAFT_PENDING' \| 'DRAFT_ACTIVE' \| 'GROUP_STAGE' \| 'PLAYOFFS' \| 'FINISHED'` |
| `structure`           | `TEXT`      | `NOT NULL DEFAULT 'ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM'`   | Estrutura competitiva                                                            |
| `draft_pick_seconds`  | `INTEGER`   | `NOT NULL DEFAULT 60 CHECK(draft_pick_seconds >= 5)`         | Tempo limite por escolha                                                         |
| `group_best_of`       | `INTEGER`   | `NOT NULL DEFAULT 1 CHECK(group_best_of IN (1, 2, 3))`       | Formato padrão da fase de grupos (default Md1)                                   |
| `playoff_best_of`     | `INTEGER`   | `NOT NULL DEFAULT 3 CHECK(playoff_best_of IN (1, 3, 5))`     | Formato padrão de Upper e Lower Bracket (default Md3)                            |
| `grand_final_best_of` | `INTEGER`   | `NOT NULL DEFAULT 3 CHECK(grand_final_best_of IN (1, 3, 5))` | Formato da Grand Final (default Md3)                                             |
| `version`             | `INTEGER`   | `NOT NULL DEFAULT 1`                                         | Versão monotônica de estado                                                      |
| `created_at`          | `INTEGER`   | `NOT NULL`                                                   | Epoch ms                                                                         |
| `updated_at`          | `INTEGER`   | `NOT NULL`                                                   | Epoch ms                                                                         |

#### Tabela `teams`

| Coluna               | Tipo SQLite | Constraints / Default                                   | Descrição                                           |
| -------------------- | ----------- | ------------------------------------------------------- | --------------------------------------------------- |
| `id`                 | `TEXT`      | `PRIMARY KEY`                                           | UUID                                                |
| `tournament_id`      | `TEXT`      | `NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE` | Campeonato dono                                     |
| `name`               | `TEXT`      | `NOT NULL`                                              | Nome do time                                        |
| `tag`                | `TEXT`      | `NOT NULL`                                              | Tag curta (ex.: `TSR`)                              |
| `draft_order`        | `INTEGER`   | `NULL`                                                  | Ordem `1..N` no Snake Draft                         |
| `captain_player_id`  | `TEXT`      | `NULL`                                                  | ID do jogador capitão (validado na mesma transação) |
| `captain_token_hash` | `TEXT`      | `NOT NULL UNIQUE`                                       | Hash SHA-256 do token do capitão                    |
| `seed`               | `INTEGER`   | `NULL`                                                  | Seed `1..N` pós-fase de grupos                      |
| `created_at`         | `INTEGER`   | `NOT NULL`                                              | Epoch ms                                            |

- **Índices/Constraints adicionais em `teams`:**
  - `UNIQUE(tournament_id, name)`
  - `UNIQUE(tournament_id, tag)`
  - `UNIQUE(tournament_id, draft_order)` (SQLite permite múltiplos `NULL`, garantindo unicidade quando preenchido)
  - `UNIQUE(tournament_id, captain_player_id)`

#### Tabela `players`

| Coluna           | Tipo SQLite | Constraints / Default                                                                               | Descrição                                                                   |
| ---------------- | ----------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `id`             | `TEXT`      | `PRIMARY KEY`                                                                                       | UUID                                                                        |
| `tournament_id`  | `TEXT`      | `NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE`                                             | Campeonato dono                                                             |
| `nickname`       | `TEXT`      | `NOT NULL`                                                                                          | Nickname no Dota 2                                                          |
| `mmr`            | `INTEGER`   | `NULL CHECK(mmr IS NULL OR mmr >= 0)`                                                               | MMR numérico **opcional**                                                   |
| `rank_label`     | `TEXT`      | `NULL`                                                                                              | Medalha/Rank ou Tier estimado **opcional** (ex.: `'Divine II'`, `'Tier A'`) |
| `preferred_role` | `TEXT`      | `NOT NULL CHECK(preferred_role IN ('POS_1','POS_2','POS_3','POS_4','POS_5'))`                       | Posição principal                                                           |
| `secondary_role` | `TEXT`      | `NULL CHECK(secondary_role IS NULL OR secondary_role IN ('POS_1','POS_2','POS_3','POS_4','POS_5'))` | Posição secundária opcional                                                 |
| `status`         | `TEXT`      | `NOT NULL DEFAULT 'AVAILABLE' CHECK(status IN ('AVAILABLE','DRAFTED'))`                             | Status no campeonato                                                        |
| `team_id`        | `TEXT`      | `NULL REFERENCES teams(id) ON DELETE SET NULL`                                                      | Time ao qual pertence após draft ou como capitão                            |
| `is_captain`     | `INTEGER`   | `NOT NULL DEFAULT 0 CHECK(is_captain IN (0, 1))`                                                    | `1` se for capitão (ocupa `draft_slot = 1`)                                 |
| `draft_slot`     | `INTEGER`   | `NULL CHECK(draft_slot IS NULL OR draft_slot BETWEEN 1 AND 5)`                                      | Posição no elenco (`1` = capitão, `2..5` = picks)                           |
| `username`       | `TEXT`      | `NULL UNIQUE`                                                                                       | Login individual opcional (preparação para portal autenticado da Spec 02)   |
| `password_hash`  | `TEXT`      | `NULL`                                                                                              | Hash da senha individual (opcional no MVP; **nunca** exposto em DTOs/SSE)   |
| `role`           | `TEXT`      | `NOT NULL DEFAULT 'MEMBER' CHECK(role IN ('ADMIN','CAPTAIN','MEMBER'))`                             | Papel de acesso preparado para Spec 02 (`'ADMIN' \| 'CAPTAIN' \| 'MEMBER'`) |
| `created_at`     | `INTEGER`   | `NOT NULL`                                                                                          | Epoch ms                                                                    |

- **Índices/Constraints adicionais em `players`:**
  - `UNIQUE(tournament_id, nickname)`
  - `UNIQUE(team_id, draft_slot)` (garante no máximo 1 jogador por slot `1..5` em cada time)
  - `INDEX idx_players_pool (tournament_id, status, preferred_role)`
  - _(Nota MVP: `username`, `password_hash` e `role` ficam preparados em schema para a Spec 02; no MVP permanecem inativos no fluxo de auth e nunca são retornados em queries públicas, `PlayerDTO`, `TeamDTO` ou SSE.)_

#### Tabela `draft_sessions`

| Coluna                | Tipo SQLite | Constraints / Default                                                                  | Descrição                                             |
| --------------------- | ----------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `id`                  | `TEXT`      | `PRIMARY KEY`                                                                          | UUID                                                  |
| `tournament_id`       | `TEXT`      | `NOT NULL UNIQUE REFERENCES tournaments(id) ON DELETE CASCADE`                         | 1 sessão por campeonato                               |
| `state`               | `TEXT`      | `NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','ACTIVE','PAUSED','COMPLETED'))` | Estado granular do draft                              |
| `total_teams`         | `INTEGER`   | `NOT NULL CHECK(total_teams >= 4)`                                                     | Quantidade dinâmica de times participantes (`N >= 4`) |
| `total_rounds`        | `INTEGER`   | `NOT NULL DEFAULT 4`                                                                   | Fixo em `4` rodadas de picks                          |
| `current_pick_index`  | `INTEGER`   | `NOT NULL DEFAULT 0`                                                                   | Índice `0`-based (`0` a `total_teams * 4 - 1`)        |
| `current_round`       | `INTEGER`   | `NOT NULL DEFAULT 1`                                                                   | Rodada atual (`1..4`)                                 |
| `current_team_id`     | `TEXT`      | `NULL REFERENCES teams(id)`                                                            | Time da vez (`NULL` quando `PENDING` ou `COMPLETED`)  |
| `turn_started_at`     | `INTEGER`   | `NULL`                                                                                 | Epoch ms do início do turno                           |
| `turn_ends_at`        | `INTEGER`   | `NULL`                                                                                 | Epoch ms autoritativo de expiração (`expiresAt`)      |
| `paused_remaining_ms` | `INTEGER`   | `NULL`                                                                                 | Saldo em ms congelado durante `PAUSED`                |
| `event_seq`           | `INTEGER`   | `NOT NULL DEFAULT 0`                                                                   | Último número de sequência emitido                    |
| `updated_at`          | `INTEGER`   | `NOT NULL`                                                                             | Epoch ms                                              |

#### Tabela `draft_picks`

| Coluna             | Tipo SQLite | Constraints / Default                                                        | Descrição                       |
| ------------------ | ----------- | ---------------------------------------------------------------------------- | ------------------------------- |
| `id`               | `TEXT`      | `PRIMARY KEY`                                                                | UUID                            |
| `draft_session_id` | `TEXT`      | `NOT NULL REFERENCES draft_sessions(id) ON DELETE CASCADE`                   | Sessão                          |
| `tournament_id`    | `TEXT`      | `NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE`                      | Campeonato                      |
| `pick_index`       | `INTEGER`   | `NOT NULL`                                                                   | Ordem global `0..N*4-1`         |
| `round_number`     | `INTEGER`   | `NOT NULL CHECK(round_number BETWEEN 1 AND 4)`                               | Rodada `1..4`                   |
| `pick_in_round`    | `INTEGER`   | `NOT NULL`                                                                   | Posição dentro da rodada `1..N` |
| `team_id`          | `TEXT`      | `NOT NULL REFERENCES teams(id)`                                              | Time que escolheu               |
| `player_id`        | `TEXT`      | `NOT NULL REFERENCES players(id)`                                            | Jogador escolhido               |
| `pick_source`      | `TEXT`      | `NOT NULL CHECK(pick_source IN ('CAPTAIN','AUTO_TIMEOUT','ADMIN_OVERRIDE'))` | Origem do pick                  |
| `picked_at`        | `INTEGER`   | `NOT NULL`                                                                   | Epoch ms autoritativo           |

- **Constraints em `draft_picks`:**
  - `UNIQUE(draft_session_id, pick_index)` — garante exatamente 1 escolha por turno.
  - `UNIQUE(tournament_id, player_id)` — impede escolha duplicada do mesmo jogador no campeonato.

#### Tabela `matches`

| Coluna                 | Tipo SQLite | Constraints / Default                                                                    | Descrição                                                                                                          |
| ---------------------- | ----------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `id`                   | `TEXT`      | `PRIMARY KEY`                                                                            | UUID                                                                                                               |
| `tournament_id`        | `TEXT`      | `NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE`                                  | Campeonato                                                                                                         |
| `stage`                | `TEXT`      | `NOT NULL CHECK(stage IN ('GROUP_STAGE','UPPER_BRACKET','LOWER_BRACKET','GRAND_FINAL'))` | Etapa                                                                                                              |
| `bracket_slot`         | `TEXT`      | `NULL`                                                                                   | Ex.: `'RR_R1_M1'`, `'UB_R1_M1'`, `'UB_R1_M2'`, `'UB_FINAL'`, `'LB_R1'`/`'LB_R1_M1'`, `'LB_FINAL'`, `'GRAND_FINAL'` |
| `round_number`         | `INTEGER`   | `NOT NULL`                                                                               | Rodada dentro da etapa                                                                                             |
| `match_order`          | `INTEGER`   | `NOT NULL`                                                                               | Ordem de exibição                                                                                                  |
| `best_of`              | `INTEGER`   | `NOT NULL DEFAULT 1 CHECK(best_of IN (1, 2, 3, 5))`                                      | Formato da série (Md1, Md2, Md3 ou Md5)                                                                            |
| `team_a_id`            | `TEXT`      | `NULL REFERENCES teams(id)`                                                              | Time A (Radiant/Seed superior)                                                                                     |
| `team_b_id`            | `TEXT`      | `NULL REFERENCES teams(id)`                                                              | Time B (Dire/Seed inferior)                                                                                        |
| `score_team_a`         | `INTEGER`   | `NOT NULL DEFAULT 0`                                                                     | Mapas vencidos pelo Time A                                                                                         |
| `score_team_b`         | `INTEGER`   | `NOT NULL DEFAULT 0`                                                                     | Mapas vencidos pelo Time B                                                                                         |
| `kills_team_a`         | `INTEGER`   | `NOT NULL DEFAULT 0`                                                                     | Soma de kills do Time A na série                                                                                   |
| `kills_team_b`         | `INTEGER`   | `NOT NULL DEFAULT 0`                                                                     | Soma de kills do Time B na série                                                                                   |
| `is_walkover`          | `INTEGER`   | `NOT NULL DEFAULT 0 CHECK(is_walkover IN (0, 1))`                                        | `1` se W.O.                                                                                                        |
| `winner_team_id`       | `TEXT`      | `NULL REFERENCES teams(id)`                                                              | Vencedor (`NULL` em empate Md2 ou pendente)                                                                        |
| `loser_team_id`        | `TEXT`      | `NULL REFERENCES teams(id)`                                                              | Perdedor                                                                                                           |
| `status`               | `TEXT`      | `NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','READY','LIVE','FINISHED'))`      | Estado da partida                                                                                                  |
| `next_winner_match_id` | `TEXT`      | `NULL`                                                                                   | Próxima partida do vencedor (playoffs)                                                                             |
| `next_winner_slot`     | `TEXT`      | `NULL CHECK(next_winner_slot IS NULL OR next_winner_slot IN ('A','B'))`                  | Slot destino do vencedor                                                                                           |
| `next_loser_match_id`  | `TEXT`      | `NULL`                                                                                   | Próxima partida do perdedor (Upper -> Lower)                                                                       |
| `next_loser_slot`      | `TEXT`      | `NULL CHECK(next_loser_slot IS NULL OR next_loser_slot IN ('A','B'))`                    | Slot destino do perdedor                                                                                           |
| `finished_at`          | `INTEGER`   | `NULL`                                                                                   | Epoch ms                                                                                                           |
| `created_at`           | `INTEGER`   | `NOT NULL`                                                                               | Epoch ms                                                                                                           |

- **Constraints em `matches`:**
  - `UNIQUE(tournament_id, bracket_slot)`
  - `CHECK(team_a_id IS NULL OR team_b_id IS NULL OR team_a_id != team_b_id)`
  - `CHECK(is_walkover = 0 OR (kills_team_a = 0 AND kills_team_b = 0))`
  - `INDEX idx_matches_tournament_stage (tournament_id, stage, round_number, match_order)`

#### Tabela `tournament_events` (Cursor de Resync SSE)

| Coluna          | Tipo SQLite | Constraints / Default                                   | Descrição                     |
| --------------- | ----------- | ------------------------------------------------------- | ----------------------------- |
| `id`            | `INTEGER`   | `PRIMARY KEY AUTOINCREMENT`                             | PK sequencial                 |
| `tournament_id` | `TEXT`      | `NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE` | Campeonato                    |
| `seq`           | `INTEGER`   | `NOT NULL`                                              | Número monotônico por torneio |
| `event_type`    | `TEXT`      | `NOT NULL`                                              | Tipo do evento SSE            |
| `payload_json`  | `TEXT`      | `NOT NULL`                                              | JSON serializado do evento    |
| `created_at`    | `INTEGER`   | `NOT NULL`                                              | Epoch ms                      |

- `UNIQUE(tournament_id, seq)`

---

## 4. Modelagem de Entidades, Máquinas de Estados e Snake Draft

### 4.1 Tipos de Domínio (`src/types/domain.ts`)

```ts
export type TournamentStatus =
  "DRAFT_PENDING" | "DRAFT_ACTIVE" | "GROUP_STAGE" | "PLAYOFFS" | "FINISHED";

export type PlayerRole = "POS_1" | "POS_2" | "POS_3" | "POS_4" | "POS_5";
export type PlayerStatus = "AVAILABLE" | "DRAFTED";

export type DraftSessionState = "PENDING" | "ACTIVE" | "PAUSED" | "COMPLETED";
export type PickSource = "CAPTAIN" | "AUTO_TIMEOUT" | "ADMIN_OVERRIDE";

export type MatchStage =
  "GROUP_STAGE" | "UPPER_BRACKET" | "LOWER_BRACKET" | "GRAND_FINAL";

export type MatchStatus = "PENDING" | "READY" | "LIVE" | "FINISHED";

export type GroupSeriesBestOf = 1 | 2 | 3;
export type PlayoffSeriesBestOf = 1 | 3 | 5;
export type MatchBestOf = 1 | 2 | 3 | 5;

export interface PlayerDTO {
  id: string;
  tournamentId: string;
  nickname: string;
  mmr: number | null; // Opcional
  rankLabel: string | null; // Opcional (ex.: "Divine III" / "Tier A")
  preferredRole: PlayerRole;
  secondaryRole: PlayerRole | null;
  status: PlayerStatus;
  teamId: string | null;
  isCaptain: boolean;
  draftSlot: number | null; // 1 (capitão) | 2..5 (picks)
}

export interface TeamDTO {
  id: string;
  tournamentId: string;
  name: string;
  tag: string;
  draftOrder: number | null;
  captainPlayerId: string | null;
  seed: number | null;
  roster: PlayerDTO[]; // Ordenado por draftSlot ASC (1..5)
}
```

> **Segurança:** `password_hash` (bem como `username` e `role` internos da tabela `players` no MVP) e `captainTokenHash` **nunca** integram `PlayerDTO` ou `TeamDTO` nem são serializados em queries públicas ou eventos SSE — queries públicas devem selecionar explicitamente apenas os campos do DTO.

### 4.2 Máquinas de Estados Explícitas

```mermaid
stateDiagram-v2
    [*] --> DRAFT_PENDING
    DRAFT_PENDING --> DRAFT_ACTIVE: "Admin inicia draft (N >= 4 times, capitães, ordem 1..N e >= 4*N disponíveis)"
    DRAFT_ACTIVE --> GROUP_STAGE: "4*N-ésimo pick confirmado -> gera N*(N-1)/2 jogos Round Robin"
    GROUP_STAGE --> DRAFT_ACTIVE: "God Mode: Admin reverte último pick (apenas sem jogos iniciados)"
    GROUP_STAGE --> PLAYOFFS: "Todos os jogos FINISHED + seeds sem empate absoluto -> gera N+2 jogos"
    PLAYOFFS --> GROUP_STAGE: "God Mode: Admin reseta Playoffs para corrigir grupos/desempate"
    PLAYOFFS --> FINISHED: "GRAND_FINAL FINISHED -> consagra campeão"
    FINISHED --> PLAYOFFS: "God Mode: Admin reverte/edita vencedor da GRAND_FINAL"
```

1. **Campeonato (`Tournament`):**
   - `DRAFT_PENDING -> DRAFT_ACTIVE`: pré-condições obrigatórias: `N >= 4` times cadastrados, todos os `N` com `captainPlayerId` válido (`draft_slot = 1`), `draftOrder` único e contíguo de `1..N`, e pelo menos `4 * N` jogadores `AVAILABLE` não-capitães (`is_captain = 0`). Durante `DRAFT_PENDING`, o Admin pode adicionar/remover times livremente; após `DRAFT_ACTIVE`, `totalTeams = N` é congelado.
   - `DRAFT_ACTIVE -> GROUP_STAGE`: automática e atômica quando `currentPickIndex` atinge o último pick (`4 * N - 1`, totalizando `4 * N` picks). Gera imediatamente as `N * (N - 1) / 2` partidas de `GROUP_STAGE`.
   - `GROUP_STAGE -> PLAYOFFS`: disparada pelo Admin quando todas as partidas de `GROUP_STAGE` estão `FINISHED` e sem empate absoluto insolúvel (ou após confirmação manual de desempate pelo Admin).
   - `PLAYOFFS -> FINISHED`: automática quando a partida `GRAND_FINAL` passa para `FINISHED`.
   - **Reversões God Mode:** `GROUP_STAGE -> DRAFT_ACTIVE` (reabertura via `adminRevertLastPickAction`, bloqueada se já houver jogo `GROUP_STAGE` em `LIVE`/`FINISHED`); `PLAYOFFS | FINISHED -> GROUP_STAGE` (via `adminRevertToGroupStageAction`, mediante confirmação se houver jogos de playoff `LIVE`/`FINISHED`, removendo apenas as partidas de playoff e limpando `teams.seed`).

2. **Sessão de Draft (`DraftSession`):**
   - `PENDING -> ACTIVE`: define `totalTeams = N`, `currentPickIndex = 0`, `currentRound = 1`, `currentTeamId = team(draftOrder=1)`, `turnStartedAt = now`, `turnEndsAt = now + draftPickSeconds * 1000`.
   - `ACTIVE -> PAUSED`: calcula `pausedRemainingMs = Math.max(1000, turnEndsAt - now)`, limpa `turnStartedAt` e `turnEndsAt`, cancela timer no `DraftWatchdog`.
   - `PAUSED -> ACTIVE`: define `turnStartedAt = now`, `turnEndsAt = now + pausedRemainingMs`, limpa `pausedRemainingMs`, reagenda `DraftWatchdog`.
   - `ACTIVE -> COMPLETED`: ao registrar o `4 * N`-ésimo pick (`pickIndex = 4 * N - 1`), limpa `currentTeamId`, `turnStartedAt`, `turnEndsAt`.
   - **God Mode no Draft (`ACTIVE` / `PAUSED` / `COMPLETED`):**
     - **Forçar pick (`adminOverridePickAction`):** escolhe jogador `AVAILABLE` para o turno atual e avança o turno (mantendo `PAUSED` ou iniciando novo timer se `ACTIVE`).
     - **Reverter último pick (`adminRevertLastPickAction`):** remove `draft_picks` em `currentPickIndex - 1`, devolve jogador a `AVAILABLE` (`teamId = null`, `draftSlot = null`), retrocede `currentPickIndex` / `currentRound` / `currentTeamId` e coloca a sessão em `PAUSED` (`pausedRemainingMs = draftPickSeconds * 1000`) para evitar auto-pick imediato. Se estava `COMPLETED` (e nenhum jogo `GROUP_STAGE` foi iniciado), apaga as partidas de grupo geradas e retorna o torneio a `DRAFT_ACTIVE`.
     - **Substituir pick (`adminReplacePickAction`):** troca o jogador de um `pickIndex` já realizado por outro jogador `AVAILABLE` (devolvendo o antigo a `AVAILABLE`), mantendo integridade do `draft_slot`.
     - **Alterar timer/estado (`adminSetDraftStateAction`):** ajusta tempo restante do turno atual ou pausa/retoma manualmente.

3. **Partida (`Match`) — Execução Fora de Ordem & God Mode:**
   - `PENDING`: falta definir `teamAId` ou `teamBId` (jogos futuros de playoffs).
   - `READY`: `teamAId !== null && teamBId !== null`.
   - `LIVE`: partida em andamento (marcada pelo Admin para destaque na tela pública).
   - `FINISHED`: resultado gravado (`winnerTeamId`, placar, `kills`, `isWalkover`).
   - **Regra de Execução Fora de Ordem:** O Admin pode marcar como `LIVE`, registrar placar, forçar vencedor ou finalizar **qualquer partida que possua `teamAId !== null && teamBId !== null`** (`READY` ou `LIVE`), independentemente de outras partidas paralelas da mesma rodada ou de outra chave ainda não terem terminado.
   - **Edição e Reversão (`FINISHED -> READY`):** Detalhadas na Seção 6.3 (invariante de integridade em cascata no DAG).

### 4.3 Regras do Snake Draft e Algoritmo Atômico de Auto-Pick

#### Ordem Serpentina (`src/features/draft/draft-engine.ts`)

Para `N` times ordenados por `draftOrder` (`1..N`), `TOTAL_ROUNDS = 4` e `pickIndex` (`0` a `4*N - 1`):

```ts
export function resolveSnakeTurn(
  pickIndex: number,
  totalTeams: number,
): {
  roundNumber: number; // 1..4
  pickInRound: number; // 1..totalTeams
  targetDraftOrder: number; // 1..totalTeams
  targetRosterSlot: number; // 2..5 (1 é o capitão)
} {
  const roundNumber = Math.floor(pickIndex / totalTeams) + 1;
  const offset = pickIndex % totalTeams;
  const isOddRound = roundNumber % 2 === 1;
  const targetDraftOrder = isOddRound ? offset + 1 : totalTeams - offset;

  return {
    roundNumber,
    pickInRound: offset + 1,
    targetDraftOrder,
    targetRosterSlot: roundNumber + 1,
  };
}
```

Exemplos dinâmicos (`TOTAL_ROUNDS = 4`, `4 * N` picks no total):

- Com `N = 4` (`draftOrder` 1..4 -> 16 picks): `R1: 1->2->3->4`, `R2: 4->3->2->1`, `R3: 1->2->3->4`, `R4: 4->3->2->1`.
- Com `N = 6` (`draftOrder` 1..6 -> 24 picks): `R1: 1..6`, `R2: 6..1`, `R3: 1..6`, `R4: 6..1`.

#### Elegibilidade de Jogadores

Um jogador só pode ser escolhido no draft se pertencer ao mesmo `tournamentId`, possuir `status === 'AVAILABLE'`, `isCaptain === 0` e `teamId === null`.

#### Algoritmo Atômico de Pick & Auto-Pick (Prevenção de Corrida)

Tanto o pick manual (`submitCaptainPick`) quanto o timeout (`executeAutoPickTimeout`) executam dentro de `sqlite.transaction(...).immediate()`:

1. **Leitura sob lock exclusivo de escrita (`IMMEDIATE`):** lê `draft_sessions` para o `tournamentId`.
2. **Validação estrita do turno:**
   - Exige `session.state === 'ACTIVE'`.
   - No caso de `AUTO_TIMEOUT`: exige `session.currentPickIndex === expectedPickIndex` e `now >= session.turnEndsAt`. Se um capitão já concluiu aquele turno milissegundos antes, a função retorna `{ executed: false, reason: 'ALREADY_ADVANCED' }` sem efeitos colaterais.
   - No caso de `CAPTAIN`: exige `session.currentTeamId === captainTeamId` e `now <= session.turnEndsAt` (sem janela paralela após vencido o prazo: se `now > session.turnEndsAt`, rejeita o pick manual com `'TURN_EXPIRED'` e o cliente garante o recebimento do auto-pick via SSE — ou dispara a checagem imediata do timeout vencido).
3. **Seleção do jogador:**
   - `CAPTAIN` / `ADMIN_OVERRIDE`: `UPDATE players SET status = 'DRAFTED', team_id = ?, draft_slot = ? WHERE id = ? AND tournament_id = ? AND status = 'AVAILABLE' AND is_captain = 0`. Verifica `changes === 1`; se `0`, aborta transação com `'PLAYER_UNAVAILABLE'`.
   - `AUTO_TIMEOUT`: busca todos os `id`s em `players` com `tournament_id = ? AND status = 'AVAILABLE' AND is_captain = 0` ordenados deterministicamente, seleciona um índice via `crypto.randomInt(0, pool.length)` e executa o mesmo `UPDATE` atômico com `changes === 1`.
4. **Registro e Avanço:**
   - Insere em `draft_picks` (`UNIQUE(draft_session_id, pick_index)` protege duplamente).
   - Se `pickIndex + 1 === totalTeams * 4`:
     - Atualiza `draft_sessions` para `state = 'COMPLETED'`, `currentPickIndex = pickIndex + 1`, `currentTeamId = null`, `turnStartedAt = null`, `turnEndsAt = null`.
     - Atualiza `tournaments.status = 'GROUP_STAGE'`.
     - Invoca `generateRoundRobinMatches()` inserindo as `N * (N - 1) / 2` partidas de grupo na mesma transação.
   - Caso contrário:
     - Calcula próximo turno via `resolveSnakeTurn(pickIndex + 1, totalTeams)`.
     - Atualiza `draft_sessions` com `currentPickIndex = pickIndex + 1`, `currentRound`, `currentTeamId`, `turnStartedAt = now`, `turnEndsAt = now + draftPickSeconds * 1000`.
   - Incrementa `event_seq`, `tournaments.version` e grava linha em `tournament_events`.
5. **Pós-commit:**
   - Publica o evento no `EventBus` (SSE broadcast).
   - Se o draft continuou, agenda o novo `setTimeout` no `DraftWatchdog`; se concluiu, remove o timer.

---

## 5. Arquitetura de Tempo Real e Cronômetro Autoritativo

### 5.1 Escolha: Server-Sent Events (SSE) vs. WebSockets

- **Decisão:** **Server-Sent Events (SSE)** sobre HTTP nativo no Route Handler `GET /api/tournaments/[slug]/events` (`runtime = 'nodejs'`, `dynamic = 'force-dynamic'`), combinado com **Server Actions** para comandos (`pick`, `pause`, `recordResult`).
- **Justificativa para Next.js 16 App Router:**
  1. **Compatibilidade nativa sem custom server:** Next.js 16 App Router suporta `ReadableStream` nativo em Route Handlers sem exigir servidor HTTP customizado (`server.ts`) nem processo WebSocket externo, mantendo compatibilidade total com `next dev`, `next build` e `next start`.
  2. **Padrão assimétrico de tráfego:** O fluxo ao vivo é 99% _server-to-clients_ (Planilha Pública + `N` capitães). Ações de escrita ocorrem em média 1 vez por minuto e passam por validação Auth + Zod + SQLite via Server Actions.
  3. **Reconexão e Resync integrados:** `EventSource` reconecta automaticamente com `Last-Event-ID`. O servidor consulta `tournament_events` onde `seq > lastEventId`; se houver continuidade no log, envia os eventos perdidos em sequência; se não houver ou `lastEventId` for nulo, emite imediatamente um evento `sync_snapshot` contendo o estado integral + `serverTime`.
  4. **Keep-alive:** Envia comentário SSE `: keepalive\n\n` + evento `heartbeat` a cada `15.000 ms` para evitar timeout de proxies e detectar sockets fechados (`req.signal.addEventListener('abort', cleanup)`).

### 5.2 Cronômetro Autoritativo e Watchdog no Servidor

- **Fonte única da verdade:** O servidor grava `turnStartedAt` e `turnEndsAt` (`Date.now() + durationMs`) no SQLite. Nenhum cliente decrementa ou controla o encerramento do turno.
- **Execução sem clientes conectados (`src/instrumentation.ts` + `src/server/realtime/draft-watchdog.ts`):**
  - `DraftWatchdog` mantém um `Map<string, NodeJS.Timeout>` em `globalThis.__tsurusWatchdog` (sobrevivendo a re-avaliações de módulos no `next dev`).
  - No boot da aplicação (`register()` em `src/instrumentation.ts`, filtrando `process.env.NEXT_RUNTIME === 'nodejs'`), o watchdog consulta todas as `draft_sessions` com `state = 'ACTIVE'`:
    - Se `Date.now() >= turnEndsAt`: executa imediatamente `executeAutoPickTimeout` (recuperação após queda/reinício do processo!).
    - Se `Date.now() < turnEndsAt`: agenda `setTimeout(..., (turnEndsAt - Date.now()) + 25)` (+25ms de guarda contra jitter de timer do SO).
  - Sempre que um draft inicia, retoma ou avança de turno, `watchdog.schedule(tournamentId, expectedPickIndex, turnEndsAt)` substitui o timer anterior com `clearTimeout`.
- **Sincronização de Relógio no Cliente (`useServerCountdown`):**
  - Todo evento SSE inclui `serverTime: number` (epoch ms no momento de emissão).
  - O cliente armazena `clockOffsetMs = payload.serverTime - Date.now()`.
  - A cada tick visual (`100ms`–`200ms` via `setInterval` enquanto `state === 'ACTIVE'`):
    - `estimatedServerNow = Date.now() + clockOffsetMs`
    - `remainingMs = Math.max(0, turnEndsAt - estimatedServerNow)`
    - `remainingSeconds = Math.ceil(remainingMs / 1000)`
  - Quando `state === 'PAUSED'`, exibe `Math.ceil(pausedRemainingMs / 1000)` estático com badge `PAUSADO`.

### 5.3 Contratos de API e Payloads SSE (TypeScript)

#### Endpoints e Server Actions

| Mecanismo           | Rota / Função                                                                                                                                                                   | Autenticação                        | Responsabilidade                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `GET` Route Handler | `/api/tournaments/[slug]/events`                                                                                                                                                | Público (read-only)                 | Stream SSE (`sync_snapshot` + eventos incrementais + `heartbeat`).                                    |
| `GET` Route Handler | `/api/health`                                                                                                                                                                   | Público                             | Retorna `{ ok: true, db: 'connected', serverTime: number }`.                                          |
| Server Action       | `submitCaptainPickAction`                                                                                                                                                       | `captainToken` válido + turno ativo | Executa pick do capitão da vez.                                                                       |
| Server Action       | `startDraftAction` / `pauseDraftAction` / `resumeDraftAction` / `adminOverridePickAction` / `adminRevertLastPickAction` / `adminReplacePickAction` / `adminSetDraftStateAction` | Admin cookie                        | Ciclo de vida e God Mode da sessão de draft + watchdog.                                               |
| Server Action       | `setMatchLiveAction` / `recordMatchResultAction` / `adminForceMatchWinnerAction` / `adminRevertMatchAction`                                                                     | Admin cookie                        | Inicia, registra/edita placar/kills/W.O., força vencedor ou reverte partida (com cascata controlada). |
| Server Action       | `adminResolveTiebreakAction` / `advanceToPlayoffsAction` / `adminRevertToGroupStageAction`                                                                                      | Admin cookie                        | Define desempate manual de grupos, gera chave dinâmica `N >= 4` ou reverte fase para grupos.          |

#### Schemas TypeScript dos Payloads em Tempo Real (`src/types/realtime.ts`)

```ts
import type {
  DraftSessionState,
  MatchStage,
  MatchStatus,
  PickSource,
  PlayerDTO,
  TeamDTO,
  TournamentStatus,
} from "./domain";

export interface DraftPickDTO {
  id: string;
  pickIndex: number;
  roundNumber: number;
  pickInRound: number;
  teamId: string;
  playerId: string;
  playerNickname: string;
  playerPreferredRole: PlayerDTO["preferredRole"];
  playerMmr: number | null;
  playerRankLabel: string | null;
  pickSource: PickSource;
  pickedAt: number;
}

export interface DraftSessionDTO {
  id: string;
  tournamentId: string;
  state: DraftSessionState;
  totalTeams: number;
  totalRounds: number;
  currentPickIndex: number;
  currentRound: number;
  currentTeamId: string | null;
  turnStartedAt: number | null;
  turnEndsAt: number | null;
  pausedRemainingMs: number | null;
  pickOrderTeamIds: string[]; // Sequência pré-calculada de totalTeams * 4 IDs para render da planilha
}

export interface MatchDTO {
  id: string;
  stage: MatchStage;
  bracketSlot: string | null;
  roundNumber: number;
  matchOrder: number;
  bestOf: number;
  teamAId: string | null;
  teamBId: string | null;
  scoreTeamA: number;
  scoreTeamB: number;
  killsTeamA: number;
  killsTeamB: number;
  isWalkover: boolean;
  winnerTeamId: string | null;
  loserTeamId: string | null;
  status: MatchStatus;
  finishedAt: number | null;
}

export interface GroupStandingRowDTO {
  rank: number;
  teamId: string;
  teamName: string;
  teamTag: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  totalKills: number;
  tiebreakerNote:
    "POINTS" | "HEAD_TO_HEAD" | "MINI_TABLE" | "TOTAL_KILLS" | "UNRESOLVED_TIE";
}

export interface TournamentSnapshotDTO {
  tournament: {
    id: string;
    slug: string;
    name: string;
    status: TournamentStatus;
    draftPickSeconds: number;
    groupBestOf: number;
    playoffBestOf: number;
    grandFinalBestOf: number;
    version: number;
  };
  teams: TeamDTO[]; // Públicos (sem tokens)
  availablePool: PlayerDTO[]; // Jogadores com status AVAILABLE
  draftSession: DraftSessionDTO | null;
  picks: DraftPickDTO[];
  matches: MatchDTO[];
  standings: GroupStandingRowDTO[];
  hasUnresolvedTie: boolean;
}

interface BaseSSEEvent {
  seq: number;
  serverTime: number;
  tournamentId: string;
}

export type TournamentLiveEvent =
  | (BaseSSEEvent & {
      type: "sync_snapshot";
      snapshot: TournamentSnapshotDTO;
    })
  | (BaseSSEEvent & {
      type: "draft_state_changed";
      draftSession: DraftSessionDTO;
      tournamentStatus: TournamentStatus;
    })
  | (BaseSSEEvent & {
      type: "draft_pick_committed";
      pick: DraftPickDTO;
      draftSession: DraftSessionDTO;
      tournamentStatus: TournamentStatus;
      generatedMatches?: MatchDTO[]; // Preenchido se foi o último pick e gerou GROUP_STAGE
    })
  | (BaseSSEEvent & {
      type: "draft_corrected";
      draftSession: DraftSessionDTO;
      picks: DraftPickDTO[];
      availablePool: PlayerDTO[];
      teams: TeamDTO[];
      tournamentStatus: TournamentStatus;
      matches: MatchDTO[]; // Atualiza caso reversão de último pick tenha desfeito GROUP_STAGE
    })
  | (BaseSSEEvent & {
      type: "match_updated";
      updatedMatches: MatchDTO[]; // Inclui a partida editada + slots populados em playoffs
      standings: GroupStandingRowDTO[];
      hasUnresolvedTie: boolean;
      tournamentStatus: TournamentStatus;
    })
  | (BaseSSEEvent & {
      type: "tournament_phase_changed";
      tournamentStatus: TournamentStatus;
      teams: TeamDTO[]; // Inclui seeds atualizados ao entrar em PLAYOFFS
      matches: MatchDTO[]; // Inclui toda a chave gerada
    })
  | (BaseSSEEvent & {
      type: "roster_updated";
      teams: TeamDTO[];
      availablePool: PlayerDTO[];
    })
  | (BaseSSEEvent & {
      type: "heartbeat";
    });
```

#### Uso dos Payloads nas Duas Telas ao Vivo

1. **Planilha Pública ao Vivo (`/t/[slug]/draft`):**
   - Recebe `sync_snapshot` na hidratação inicial (via Server Component + `useTournamentStream` que sincroniza deltas `draft_pick_committed` / `draft_state_changed`).
   - Matriz exibe `teams` nas colunas (`draftOrder` 1..N) com o capitão (`draftSlot === 1`) fixado no topo e 4 linhas de rodada (`draftSlot` 2..5).
   - Célula ativa é destacada por `draftSession.currentTeamId` + `draftSession.currentRound` junto ao `useServerCountdown`.
   - Ao receber `draft_pick_committed`, armazena `lastHighlightedPickId = pick.id` em estado local transiente com `setTimeout` de `5000ms` para exibir o pulso/highlight visual de **Última Escolha** para os espectadores.
   - Painel lateral/inferior exibe `availablePool` com filtros client-side por `preferredRole` (`POS_1`..`POS_5`) e busca por nickname.
2. **Sala de Capitães (`/t/[slug]/captain/[token]`):**
   - Usa o mesmo stream público `TournamentLiveEvent` + identidade do time do capitão resolvida no servidor (`myTeamId`).
   - Quando `draftSession.state === 'ACTIVE' && draftSession.currentTeamId === myTeamId`, habilita o botão de escolha nos cards de `availablePool`.
   - Ao clicar em **Draftar**, aplica estado `isPending`/`useOptimistic` no item escolhido, envia `submitCaptainPickAction({ tournamentId, teamId: myTeamId, playerId, token })`; se o turno expirar no exato milissegundo, exibe mensagem inline de erro (`TURN_EXPIRED`) e o stream SSE atualiza automaticamente com o resultado do auto-pick.

---

## 6. Motor de Competição (`SINGLE_ROUND_ROBIN` + `ASYMMETRIC_DOUBLE_ELIMINATION`)

### 6.1 Fase 1 — `SINGLE_ROUND_ROBIN` (`src/features/tournament/standings-engine.ts`)

- **Geração automática da tabela de jogos (Algoritmo de Berger para `N >= 4`):**
  - Ao concluir o draft (`DRAFT_ACTIVE -> GROUP_STAGE`), executa o algoritmo circular de Berger sobre os `N` times:
    - **Se `N` é par:** gera `N - 1` rodadas com `N / 2` partidas por rodada (nenhum time folga).
    - **Se `N` é ímpar (ex.: `N = 5, 7, 9`):** adiciona um marcador virtual `'BYE'` (`N_eff = N + 1` par), gera `N` rodadas com `N_eff / 2` pares e **descarta o par que contém `'BYE'`** — não cria partida dummy no SQLite; cada rodada possui `(N - 1) / 2` partidas reais e `1` time em folga (derivado na UI pela ausência do time na rodada).
  - Total de jogos gerados: sempre `N * (N - 1) / 2` (ex.: `N=4 -> 6`, `N=5 -> 10`, `N=6 -> 15`, `N=7 -> 21`, `N=8 -> 28`).
  - Todos os jogos iniciam com `status = 'READY'`, `bestOf = tournament.groupBestOf` (default `1`), `killsTeamA = 0`, `killsTeamB = 0`, `isWalkover = false`.

- **Validação Estrita de Placar por Formato (`bestOf ∈ {1, 2, 3, 5}`):**
  Seja `winsNeeded = Math.ceil(bestOf / 2)` para séries ímpares (`1, 3, 5`). Tanto no Zod (`match-schemas.ts`) quanto no engine:

| Formato (`bestOf`) | Aplicável em                          | Placares Normais Válidos                 | Placares W.O. (`isWalkover = true`)            | Regras de `kills` e Pontuação (Grupos)                                                                   |
| ------------------ | ------------------------------------- | ---------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Md1 (`1`)**      | Grupos (default) / Playoffs           | `1-0`, `0-1`                             | `1-0`, `0-1`                                   | W.O. exige `killsA = 0, killsB = 0`. Grupos: `3` pts (`wins+1`) / `0` pt (`losses+1`).                   |
| **Md2 (`2`)**      | Apenas Grupos                         | `2-0`, `1-1` (empate), `0-2`             | `2-0`, `0-2` _(empate `1-1` proibido em W.O.)_ | W.O. exige `kills = 0`. Grupos: `2-0` = `3` pts; `1-1` = `1` pt cada (`draws+1`, `winnerTeamId = null`). |
| **Md3 (`3`)**      | **Playoffs/Final (default)** / Grupos | `2-0`, `2-1`, `0-2`, `1-2`               | `2-0`, `0-2`                                   | W.O. exige `kills = 0`. Grupos: `3` pts vencedor / `0` perdedor.                                         |
| **Md5 (`5`)**      | Playoffs / Final (config.)            | `3-0`, `3-1`, `3-2`, `0-3`, `1-3`, `2-3` | `3-0`, `0-3`                                   | W.O. exige `kills = 0`.                                                                                  |

- **Regra estrita de W.O. (`isWalkover === true`):**
  - Schema Zod, constraint SQLite (`CHECK(is_walkover = 0 OR (kills_team_a = 0 AND kills_team_b = 0))`) e engine forçam `killsTeamA = 0` e `killsTeamB = 0`. O vencedor recebe a vitória/pontos sem bônus artificial de kills.

- **Critérios de Desempate (ordem estrita de prioridade):**
  1. **Pontuação / Vitórias acumuladas (`points` DESC, seguido de `wins` DESC quando aplicável em Md2).**
  2. **Confronto Direto (_Head-to-Head_):**
     - **Empate duplo (`2` times):** vence quem ganhou o confronto direto (`tiebreakerNote = 'HEAD_TO_HEAD'`). Se empate (`1-1` em Md2), segue ao Critério 3.
     - **Empate múltiplo (`>= 3` times):** monta mini-tabela considerando apenas partidas entre os empatados (`tiebreakerNote = 'MINI_TABLE'`). Se restar exatamente `2` empatados, aplica H2H entre eles; se persistir empate de `>= 3` (ciclo), abandona mini-tabela para esse subgrupo e vai ao Critério 3.
  3. **Somatório de Kills (`totalKills` DESC):** soma de kills em todas as partidas `FINISHED` da fase de grupos (jogos W.O. somam `0`; `tiebreakerNote = 'TOTAL_KILLS'`).
  4. **Desempate Manual (Admin):** persistindo empate absoluto após `totalKills`, marca `tiebreakerNote = 'UNRESOLVED_TIE'` e `hasUnresolvedTie = true`. O sistema exibe alerta explícito no painel Admin para que o Admin ordene manualmente os seeds empatados via `adminResolveTiebreakAction` antes de avançar para os playoffs.

### 6.2 Fase 2 — `ASYMMETRIC_DOUBLE_ELIMINATION` Dinâmico (`N >= 4`) (`src/features/tournament/bracket-engine.ts`)

- **Pré-condição:** `N >= 4` times com `seed` único atribuído de `1` a `N` após a Fase 1.
- **Formato padrão:** `UPPER_BRACKET` e `LOWER_BRACKET` usam `tournament.playoffBestOf` (default **Md3**); `GRAND_FINAL` usa `tournament.grandFinalBestOf` (default **Md3**), sem _bracket reset_.
- **Invariante de Tamanho:** Para qualquer `N >= 4`, a chave possui exatamente **`N + 2` partidas** (`3` na Upper + `N - 2` na Lower + `1` Grand Final), sem linhas dummy no banco para byes.

#### Algoritmo Geral de Construção (`N >= 4`)

1. **Upper Bracket (fixa para todo `N >= 4` — `Seeds 1..4`):**
   - `UB_R1_M1` (U1): `Seed 1` vs `Seed 4` -> Vencedor `UB_FINAL (A)`, Perdedor `LU1`.
   - `UB_R1_M2` (U2): `Seed 2` vs `Seed 3` -> Vencedor `UB_FINAL (B)`, Perdedor `LU2`.
   - `UB_FINAL`: Vencedor U1 vs Vencedor U2 -> Vencedor `GRAND_FINAL (A)`, Perdedor `LUF` -> `LB_FINAL (A)`.
2. **Lower Bracket (`M = N - 4` times iniciais: `Seed 5..Seed N`) + `LU1`, `LU2`, `LUF`:**
   - **Caso `N = 4` (`M = 0`):** Zero times iniciam na Lower. `LU1` e `LU2` enfrentam-se direto em `LB_R1` (`LU1` vs `LU2`), cujo vencedor enfrenta `LUF` em `LB_FINAL`.
   - **Caso `N = 5` (`M = 1`):** `Seed 5` (melhor/único seed da Lower) recebe **bye automático** direto para `LB_R2` (slot A). `LU1` e `LU2` enfrentam-se em `LB_R1`, e o vencedor avança para `LB_R2` (slot B) contra `Seed 5`.
   - **Caso `N >= 6` (`M >= 2`):**
     - Mapeia-se os `M` times da Lower para seeds locais `s = 1..M` (`localSeed 1 = Seed 5`, `localSeed 2 = Seed 6`, ..., `localSeed M = Seed N`).
     - Calcula-se a menor potência de 2 `B >= M` (`B = 2^ceil(log2(M))`), gerando a lista balanceada de seeding de tamanho `B` (ex.: `B=2 -> [1,2]`, `B=4 -> [1,4,2,3]`, `B=8 -> [1,8,4,5,2,7,3,6]`).
     - Qualquer posição `> M` é tratada estaticamente como `BYE`: como `1..(B-M)` ficam pareados com `(M+1)..B`, **exatamente os `B - M` melhores seeds da Lower recebem bye automático** diretamente para a rodada seguinte (sem criar partida no banco).
     - A árvore de `M` times é dividida em duas metades que reduzem `M` times até **2 classificados** (`Q_LU1` e `Q_LU2`):
       - **Ramo `LU1` (metade contendo `localSeed 2` = `Seed 6`):** produz `Q_LU1`, que enfrenta `LU1` na rodada de _Drop-in_.
       - **Ramo `LU2` (metade contendo `localSeed 1` = `Seed 5`):** produz `Q_LU2`, que enfrenta `LU2` na rodada de _Drop-in_.
     - _(Nota: para `N = 6`, `M = 2` e `B = 2`, não há rodadas preliminares: `Q_LU1 = Seed 6` e `Q_LU2 = Seed 5`, reproduzindo exatamente a chave clássica de 6 times!)_
     - **Rodada de Drop-in (`r_drop = log2(B)`):** `LB_R{r_drop}_M1` (`LU1` vs `Q_LU1`) e `LB_R{r_drop}_M2` (`LU2` vs `Q_LU2`).
     - **Semifinal Lower (`r_semi = r_drop + 1`):** `LB_R{r_semi}` (Vencedor M1 vs Vencedor M2).
     - **Final Lower:** `LB_FINAL` (`LUF` vs Vencedor `LB_R{r_semi}`) -> Vencedor vai para `GRAND_FINAL (B)`.
3. **Regra Única de Nomenclatura de `bracketSlot`:**
   - Upper: `UB_R1_M1`, `UB_R1_M2`, `UB_FINAL`.
   - Lower (rodadas `r` anteriores à `LB_FINAL`): se a rodada `r` possui apenas `1` confronto real, o slot é `LB_R{r}`; se possui `>= 2` confrontos reais, `LB_R{r}_M{1..k}` (ramo `LU1` antes do ramo `LU2`). Última rodada Lower: `LB_FINAL`.
   - Final: `GRAND_FINAL`.

#### Exemplos Concretos de Topologia (`N = 4, 5, 6, 7, 8`)

> Em todos os exemplos abaixo, a Upper Bracket e a Grand Final são idênticas:
> `UB_R1_M1` (`Seed 1 vs Seed 4`) -> W: `UB_FINAL(A)`, L: `LU1`
> `UB_R1_M2` (`Seed 2 vs Seed 3`) -> W: `UB_FINAL(B)`, L: `LU2`
> `UB_FINAL` (`W U1 vs W U2`) -> W: `GRAND_FINAL(A)`, L: `LUF -> LB_FINAL(A)`
> `GRAND_FINAL` (`W UB_FINAL vs W LB_FINAL`) -> **Campeão (1º)** / Vice (2º)

| `N`   | Jogos  | Byes na Lower               | Lower Bracket (Slots, Confrontos e Destino do Vencedor)                                                                                                                                                                                                                                                                                                                     |
| ----- | ------ | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **4** | **6**  | — _(0 starters)_            | **`LB_R1`:** `LU1` vs `LU2` -> `LB_FINAL(B)`<br>**`LB_FINAL`:** `LUF` vs Venc `LB_R1` -> `GRAND_FINAL(B)`                                                                                                                                                                                                                                                                   |
| **5** | **7**  | **Seed 5** -> `LB_R2(A)`    | **`LB_R1`:** `LU1` vs `LU2` -> `LB_R2(B)`<br>**`LB_R2`:** **Seed 5** vs Venc `LB_R1` -> `LB_FINAL(B)`<br>**`LB_FINAL`:** `LUF` vs Venc `LB_R2` -> `GRAND_FINAL(B)`                                                                                                                                                                                                          |
| **6** | **8**  | 0 _(2 starters)_            | **`LB_R1_M1`:** `LU1` vs **Seed 6** -> `LB_R2(A)`<br>**`LB_R1_M2`:** `LU2` vs **Seed 5** -> `LB_R2(B)`<br>**`LB_R2`:** Venc `LB_R1_M1` vs Venc `LB_R1_M2` -> `LB_FINAL(B)`<br>**`LB_FINAL`:** `LUF` vs Venc `LB_R2` -> `GRAND_FINAL(B)`                                                                                                                                     |
| **7** | **9**  | **Seed 5** -> `LB_R2_M2(B)` | **`LB_R1`:** **Seed 6** vs **Seed 7** -> `LB_R2_M1(B)`<br>**`LB_R2_M1`:** `LU1` vs Venc `LB_R1` -> `LB_R3(A)`<br>**`LB_R2_M2`:** `LU2` vs **Seed 5** -> `LB_R3(B)`<br>**`LB_R3`:** Venc `LB_R2_M1` vs Venc `LB_R2_M2` -> `LB_FINAL(B)`<br>**`LB_FINAL`:** `LUF` vs Venc `LB_R3` -> `GRAND_FINAL(B)`                                                                         |
| **8** | **10** | 0 _(4 starters)_            | **`LB_R1_M1`:** **Seed 6** vs **Seed 7** -> `LB_R2_M1(B)`<br>**`LB_R1_M2`:** **Seed 5** vs **Seed 8** -> `LB_R2_M2(B)`<br>**`LB_R2_M1`:** `LU1` vs Venc `LB_R1_M1` -> `LB_R3(A)`<br>**`LB_R2_M2`:** `LU2` vs Venc `LB_R1_M2` -> `LB_R3(B)`<br>**`LB_R3`:** Venc `LB_R2_M1` vs Venc `LB_R2_M2` -> `LB_FINAL(B)`<br>**`LB_FINAL`:** `LUF` vs Venc `LB_R3` -> `GRAND_FINAL(B)` |

_(Para `N = 9`: `Seeds 5, 6, 7` recebem bye na R1; `LB_R1` = `Seed 8 vs Seed 9`; `LB_R2_M1` = `Seed 6 vs Seed 7` já nasce `READY` e `LB_R2_M2` = `Seed 5 vs Venc LB_R1`; seguem `LB_R3_M1/M2` contra `LU1/LU2`, `LB_R4`, `LB_FINAL` — total 11 jogos. Para `N = 10`: `Seeds 5, 6` recebem bye na R1; `LB_R1_M1` = `Seed 7 vs Seed 10`, `LB_R1_M2` = `Seed 8 vs Seed 9` — total 12 jogos.)_

#### Casos de Borda Tratados

- **`N < 4`:** bloqueado na criação/início do draft (`MIN_TEAMS_NOT_MET`).
- **Byes estáticos sem linhas mortas:** byes nunca geram partidas fictícias `FINISHED`; o time beneficiado já nasce alocado no `teamAId` ou `teamBId` da rodada destino, preservando consistência caso um ramo adjacente precise ser revertido no God Mode.
- **Partidas de rodadas superiores já `READY` no início (`N >= 9`):** ex.: em `N = 9`, `LB_R2_M1` (`Seed 6 vs Seed 7`) nasce `READY` mesmo tendo `roundNumber = 2` e pode ser jogada imediatamente pelo Admin.

### 6.3 Governança Admin ("God Mode") e Invariante de Integridade em Cascata nos Playoffs

Todas as mutações de partida executam dentro de `sqlite.transaction(...).immediate()`.

1. **Execução Fora de Ordem:**
   - `setMatchLiveAction`, `recordMatchResultAction` e `adminForceMatchWinnerAction` aceitam qualquer partida `M` onde `M.teamAId !== null && M.teamBId !== null`, sem exigir que outras partidas paralelas (na mesma etapa ou em outra chave) tenham terminado.
   - Em `GROUP_STAGE`, editar placares/kills/vencedores/W.O. ou reverter uma partida (`adminRevertMatchAction`) recalcula imediatamente `standings` e `hasUnresolvedTie`. _(Se o torneio já estiver em `PLAYOFFS` ou `FINISHED`, edições de grupos exigem antes executar `adminRevertToGroupStageAction` para manter `teams.seed` e a chave íntegros.)_

2. **Forçar Vencedor (`adminForceMatchWinnerAction`):**
   - Admin escolhe `winnerTeamId` (`teamAId` ou `teamBId`, ou `null` para empate em `GROUP_STAGE` `bestOf === 2`).
   - Se não informar placar manual, preenche o placar mínimo válido do `bestOf` (`winsNeeded - 0` ou `1-1` no empate Md2). Se marcar `isWalkover = true`, força `killsTeamA = 0` e `killsTeamB = 0`.

3. **Invariante de Integridade em Cascata no Grafo DAG (`PLAYOFFS` / `FINISHED`):**
   Quando o Admin edita uma partida `M` já `FINISHED` ou a reverte via `adminRevertMatchAction` (`FINISHED -> READY`):
   - **Caso A — Mesmo vencedor e mesmo perdedor (`newWinnerId === oldWinnerId && newLoserId === oldLoserId`):**
     - Nenhum participante do grafo mudou. Atualiza apenas placares/kills/`isWalkover` de `M`. **Zero alteração nos descendentes**, mesmo que já estejam `LIVE` ou `FINISHED`.
   - **Caso B — Troca de vencedor (`newWinnerId !== oldWinnerId`) ou Reversão de `M` (`FINISHED -> READY`):**
     - **Passo 1 — Detecção de Impacto (Dry-Run):** percorre em BFS o subgrafo alcançável via `(nextWinnerMatchId, nextWinnerSlot)` e `(nextLoserMatchId, nextLoserSlot)` a partir de `M`. Se qualquer partida descendente afetada já estiver `LIVE` ou `FINISHED` e `confirmCascade !== true`, aborta a transação sem alterações retornando `{ ok: false, code: 'CASCADE_CONFIRMATION_REQUIRED', impactedBracketSlots: string[] }` para que a UI peça confirmação explícita ao Admin.
     - **Passo 2 — Limpeza em Cascata (`clearDownstreamSlot(tx, matchId, slot)`):**
       - Limpa apenas o slot afetado (`teamAId = null` se `slot === 'A'`; `teamBId = null` se `slot === 'B'`), **preservando intacto o outro slot** caso tenha vindo de um ramo paralelo não afetado (ou de um bye estático!).
       - Se o nó destino `D` estava `LIVE` ou `FINISHED` (ou possuía `winnerTeamId !== null` / placar > 0):
         1. Recursivamente chama `clearDownstreamSlot` para `D.nextWinnerMatchId` e `D.nextLoserMatchId`.
         2. Reseta `D` (`scoreTeamA = 0`, `scoreTeamB = 0`, `killsTeamA = 0`, `killsTeamB = 0`, `isWalkover = false`, `winnerTeamId = null`, `loserTeamId = null`, `finishedAt = null`).
       - Define `D.status = 'PENDING'` (pois o slot limpo ficou `null`).
       - Se `D.bracketSlot === 'GRAND_FINAL'` ou `tournaments.status === 'FINISHED'`, regride `tournaments.status` para `'PLAYOFFS'`.
     - **Passo 3 — Re-propagação (apenas em edição/forçar vencedor) ou Reset de `M` (em reversão):**
       - Na **reversão** (`adminRevertMatchAction`): zera placares/kills/W.O./vencedor/perdedor de `M` e volta `M.status` para `'READY'`.
       - Na **edição com troca de vencedor**: grava novo resultado em `M` e propaga `newWinnerId` para `M.nextWinnerMatchId[M.nextWinnerSlot]` e `newLoserId` para `M.nextLoserMatchId[M.nextLoserSlot]`, promovendo de `'PENDING'` para `'READY'` qualquer destino que passe a ter ambos os slots preenchidos (ou atualizando `tournaments.status = 'FINISHED'` se `M` for `GRAND_FINAL`).

---

## 7. Segurança Leve para MVP e Mapa de Rotas / UI

### 7.1 Estratégia de Segurança MVP

- **Admin:** Chave secreta em `TSURUS_ADMIN_KEY` (`.env.local`; em `development`, se ausente, aceita fallback documentado no README com aviso no log; em produção exige variável definida). O login em `/admin/login` valida em tempo constante (`crypto.timingSafeEqual`) e grava o cookie `tsurus_admin_session` (`httpOnly: true`, `sameSite: 'lax'`, `path: '/'`, assinado com HMAC-SHA256 e expiração de 12h). Toda Server Action administrativa executa `requireAdmin()` antes de qualquer leitura ou escrita.
- **Capitão:** Token randômico opaco (`crypto.randomBytes(24).toString('base64url')`) gerado na criação do time. O link `/t/[slug]/captain/[token]` é exibido ao Admin com ações "Copiar link" e "Regenerar token" (invalidando o anterior). O SQLite persiste apenas `SHA-256(token)` em `teams.captain_token_hash`. A Server Action `submitCaptainPickAction` valida `sha256(token) === team.captainTokenHash` e `session.currentTeamId === team.id`.
- **Público:** As rotas `/`, `/t/[slug]/**` e `/api/tournaments/[slug]/events` são somente leitura e nunca expõem `captainTokenHash` nem segredos nos DTOs.

### 7.2 Mapa de Rotas (`src/app/`) e Invariantes RSC (`nextjs-app-architecture`)

Todas as páginas e layouts em `src/app/` seguem estritamente as invariantes 1, 2, 3 e 5 da skill `nextjs-app-architecture` (com `cacheComponents: false`, dispensando `'use cache'`, `cacheTag` e `updateTag`, utilizando renderização dinâmica com SSE e `revalidatePath()`/`refresh()`):

- **Páginas síncronas:** nenhuma `page.tsx` ou `layout.tsx` é `async` nem faz `await params` no topo; todas usam `PageProps<'/rota'>` / `LayoutProps<'/rota'>` e resolvem `params.then(...)` / `searchParams.then(...)`.
- **Zero queries em páginas/layouts:** nenhuma `page.tsx` ou `layout.tsx` importa arquivos `*-queries.ts`.
- **Props planas nas features:** as páginas resolvem `params.then(({ slug }) => ...)` ou `params.then(({ slug, token }) => ...)` e passam apenas `slug` ou `token` (nunca `params` ou `searchParams` brutos) aos Feature Async Server Components.
- **Suspense na página, Skeleton na feature:** cada `<Suspense fallback={<*Skeleton />}>` fica declarado na página/layout; cada `*Skeleton` é exportado ao final do mesmo arquivo do componente de feature.
- **Client leaves:** componentes `'use client'` são folhas e importam Server Actions diretamente de `<domain>-actions.ts`.

| Rota                        | Arquivo (`src/app/`)       | Composição e Fronteira Server -> Client                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                         | `page.tsx`                 | Shell estático + `<Suspense fallback={<TournamentListSkeleton />}><TournamentList /></Suspense>`.                                                                                                                                                                                                                                                                                                              |
| `/t/[slug]`                 | `layout.tsx`               | Resolve `params.then(({ slug }) => <TournamentHeader slug={slug} />)` dentro de `<Suspense fallback={<TournamentHeaderSkeleton />} />` + abas (`/draft`, `/bracket`).                                                                                                                                                                                                                                          |
| `/t/[slug]`                 | `page.tsx`                 | `<Suspense fallback={<TournamentOverviewSkeleton />}>{params.then(({ slug }) => <TournamentOverview slug={slug} />)}</Suspense>`.                                                                                                                                                                                                                                                                              |
| `/t/[slug]/draft`           | `draft/page.tsx`           | **Planilha Pública ao Vivo:** `<Suspense fallback={<LiveDraftBoardSkeleton />}>{params.then(({ slug }) => <LiveDraftBoard slug={slug} />)}</Suspense>`. `LiveDraftBoard` busca snapshot inicial via `draft-queries.ts` e entrega `initialSnapshot` a `LiveDraftBoardClient`.                                                                                                                                   |
| `/t/[slug]/bracket`         | `bracket/page.tsx`         | **Grupos & Playoffs ao Vivo:** `<Suspense fallback={<CompetitionBoardSkeleton />}>{params.then(({ slug }) => <CompetitionBoard slug={slug} />)}</Suspense>`. `CompetitionBoard` entrega `initialSnapshot` a `CompetitionBoardClient` (incluindo indicação de folgas em `N` ímpar e chave dinâmica `N >= 4` com badges de `BYE` na Lower).                                                                      |
| `/t/[slug]/captain/[token]` | `captain/[token]/page.tsx` | **Sala de Capitães:** `<Suspense fallback={<CaptainDraftRoomSkeleton />}>{params.then(({ slug, token }) => <CaptainDraftRoom slug={slug} token={token} />)}</Suspense>`. `CaptainDraftRoom` valida o token no servidor (`notFound()` se inválido) e entrega `initialSnapshot`, `authorizedTeamId` e `captainToken` a `CaptainDraftRoomClient`.                                                                 |
| `/admin/login`              | `admin/login/page.tsx`     | Formulário síncrono com `useActionState` ligado à action de login admin.                                                                                                                                                                                                                                                                                                                                       |
| `/admin`                    | `admin/page.tsx`           | `<Suspense fallback={<AdminHomeSkeleton />}><AdminTournamentIndex /></Suspense>` (guarda de sessão executada na query/feature server component, redirecionando para `/admin/login` se não autenticado).                                                                                                                                                                                                        |
| `/admin/t/[slug]`           | `admin/t/[slug]/page.tsx`  | `<Suspense fallback={<AdminTournamentPanelSkeleton />}>{params.then(({ slug }) => <AdminTournamentPanel slug={slug} />)}</Suspense>` (**Painel God Mode:** gestão de jogadores/MMR opcional e `N >= 4` times/capitães; controle completo do draft com forçar/desfazer/substituir picks; placar/kills/W.O., forçar vencedor e reverter partidas com modal de cascata DAG; desempate manual e reversão de fase). |

---

## 8. Plano de Execução Independente e Checklist de QA

Para evitar conflitos de edição simultânea, o trabalho é dividido em ondas com propriedade exclusiva de arquivos:

### Onda 1 — Backend Foundation & Domínio (`backend-engineer`)

**Arquivos sob responsabilidade exclusiva de `backend-engineer` (não toca em `src/app/**/page.tsx`, `src/app/layout.tsx` nem `src/features/*/components/**`):**

- **Task BE-1 (Toolchain, Migração Base & Persistência):**
  - Instalar dependências (`drizzle-orm`, `better-sqlite3`, `zod`, `typescript`, `@types/*`, `drizzle-kit`, `tailwindcss`, `@tailwindcss/postcss`, `postcss`).
  - Configurar `tsconfig.json` (strict), `next.config.ts` (`serverExternalPackages: ['better-sqlite3']` e `cacheComponents: false`), `postcss.config.mjs`, `drizzle.config.ts`, `eslint.config.mjs` (com regras TypeScript), `.gitignore` e remover `pages/index.js`.
  - Criar `src/types/domain.ts`, `src/types/realtime.ts`, `src/lib/utils.ts`.
  - Criar `src/server/db/schema.ts` (`total_teams >= 4`, `group_best_of IN (1,2,3)`, `playoff_best_of IN (1,3,5)`, `grand_final_best_of IN (1,3,5)` e colunas preparadas na tabela `players`: `username`, `password_hash` e `role` sem exposição nos DTOs públicos), `src/server/db/client.ts` (WAL + FK + busy_timeout) e `src/server/db/seed.ts` (suporte parametrizado a `N >= 4`).
- **Task BE-2 (Motores Puros de Competição + Testes):**
  - `src/features/draft/draft-engine.ts` (`resolveSnakeTurn`, elegibilidade, sequência dinâmica `4 * N`).
  - `src/features/tournament/standings-engine.ts` (Round Robin Berger par e ímpar, pontuação e validação estrita Md1/Md2/Md3/Md5, H2H, mini-tabela, `totalKills`, W.O.=0 kills).
  - `src/features/tournament/bracket-engine.ts` (topologia dinâmica `N >= 4` com byes estáticos na Lower + propagação e algoritmo de cascata DAG).
  - Testes com `node --test` (`src/features/**/*.test.ts`) cobrindo Snake Draft (`N = 4, 5, 6, 7, 8`), Round Robin (`N = 4..8`), empate duplo, empate triplo circular, W.O., Bracket dinâmico (`N = 4, 5, 6, 7, 8, 9`), séries Md1/Md2/Md3/Md5 e reversão/edição em cascata preservando ramos paralelos.
- **Task BE-3 (Auth, SSE, EventBus & Watchdog):**
  - `src/server/auth/admin.ts`, `src/server/auth/captain.ts`.
  - `src/server/realtime/event-bus.ts`, `src/server/realtime/snapshot-builder.ts`, `src/server/realtime/draft-watchdog.ts`.
  - `src/instrumentation.ts` (recuperação de turnos ativos no boot).
  - `src/app/api/health/route.ts`, `src/app/api/tournaments/[slug]/events/route.ts`.
- **Task BE-4 (Queries `server-only`, Schemas Zod & Server Actions):**
  - `src/features/tournament/{tournament-schemas.ts,tournament-queries.ts,tournament-actions.ts}` (incluindo `adminResolveTiebreakAction`, `advanceToPlayoffsAction`, `adminRevertToGroupStageAction`, usando `revalidatePath()`/`refresh()` sem `<domain>-cache.ts`).
  - `src/features/roster/{roster-schemas.ts,roster-queries.ts,roster-actions.ts}`.
  - `src/features/draft/{draft-schemas.ts,draft-queries.ts,draft-actions.ts}` (incluindo ações God Mode: `adminOverridePickAction`, `adminRevertLastPickAction`, `adminReplacePickAction`, `adminSetDraftStateAction` e emissão de `draft_corrected` no SSE).
  - `src/features/match/{match-schemas.ts,match-queries.ts,match-actions.ts}` (incluindo `adminForceMatchWinnerAction`, `adminRevertMatchAction`, execução fora de ordem e cascata DAG).

### Onda 2 — Frontend / UI (`frontend-engineer`)

**Arquivos sob responsabilidade exclusiva de `frontend-engineer` (não altera `src/server/**`, `src/types/**`, `*-queries.ts`, `*-actions.ts`, `*-engine.ts`):**

- **Task FE-1 (App Shell & Primitivos):**
  - `src/app/globals.css`, `src/app/layout.tsx`, `src/app/error.tsx`, `src/app/not-found.tsx`, `src/app/page.tsx`.
  - `src/components/site-header.tsx` e `src/components/ui/{button.tsx,badge.tsx,skeleton.tsx,confirm-dialog.tsx,error-boundary.tsx}` (`unstable_catchError` e `ErrorInfo` com `unstable_retry` de `next/error` no Next.js `16.2.12`).
- **Task FE-2 (Hooks de Tempo Real Desacoplados):**
  - `src/features/draft/hooks/use-tournament-stream.ts` (conexão `EventSource`, `Last-Event-ID`, fallback `sync_snapshot` e tratamento de `draft_corrected` / `match_updated`).
  - `src/features/draft/hooks/use-server-countdown.ts` (`clockOffsetMs = serverTime - Date.now()`).
- **Task FE-3 (Planilha Pública & Sala de Capitães):**
  - `src/app/t/[slug]/layout.tsx`, `src/app/t/[slug]/page.tsx`, `src/app/t/[slug]/draft/page.tsx`, `src/app/t/[slug]/captain/[token]/page.tsx` (todos síncronos com `params.then(...)`, passando `slug`/`token` aos server components).
  - `src/features/draft/components/{live-draft-board.tsx,live-draft-board-client.tsx,captain-draft-room.tsx,captain-draft-room-client.tsx}` (+ `*Skeleton` no final do arquivo, grade responsiva para `N >= 4` colunas com scroll horizontal seguro, highlight de 5s na última escolha e filtros `Pos 1`–`Pos 5`).
- **Task FE-4 (Classificação, Chaveamento & Painel Admin):**
  - `src/app/t/[slug]/bracket/page.tsx`, `src/app/admin/login/page.tsx`, `src/app/admin/page.tsx`, `src/app/admin/t/[slug]/page.tsx` (todos síncronos com `params.then(...)`).
  - `src/features/tournament/components/{tournament-header.tsx,tournament-list.tsx,tournament-overview.tsx,competition-board.tsx,competition-board-client.tsx,admin-tournament-index.tsx,admin-tournament-panel.tsx,admin-tournament-panel-client.tsx}` (+ `*Skeleton` em cada server component; `CompetitionBoardClient` exibindo folgas quando `N` ímpar e chave dinâmica `N >= 4` com badges de `BYE` na Lower; `AdminTournamentPanelClient` com controles God Mode do draft, modal de desempate manual e modal de confirmação de cascata DAG listando `impactedBracketSlots`).
  - `src/features/roster/components/roster-manager-client.tsx`.
  - `src/features/match/components/match-result-form-client.tsx` (validação dinâmica por `bestOf`, zera e bloqueia inputs de kills quando `isWalkover` está marcado, botões "Forçar Vencedor" e "Reverter Partida").

### Onda 3 — Auditoria e QA (`qa-reviewer`)

Checklist obrigatório de aceite (Definition of Done):

1. **Build, Lint & Testes Unitários:**
   - [ ] `npm run lint` sem erros ou warnings bloqueantes.
   - [ ] `npm run build` concluído com sucesso (`tsc` estrito + zero uso de `pages/`).
   - [ ] `node --test` nos engines puros (`draft-engine`, `standings-engine`, `bracket-engine`) passando 100% para `N = 4, 5, 6, 7, 8, 9`, Md1/Md2/Md3/Md5 e cascata DAG.
2. **Auditoria de Arquitetura (`nextjs-app-architecture`):**
   - [ ] `cacheComponents: false` confirmado em `next.config.ts` e ausência de `'use cache'` / `cacheTag` / `updateTag`.
   - [ ] Nenhuma `page.tsx` ou `layout.tsx` importa `*-queries.ts` nem usa `await params` no topo; todas usam `params.then(...)`.
   - [ ] Feature components recebem apenas `slug` / `token` / IDs, nunca `params` ou `searchParams`.
   - [ ] `<Suspense>` pertence à página/layout; cada `*Skeleton` vive ao final do arquivo do seu componente.
   - [ ] Client components importam Server Actions diretamente.
3. **Validação E2E no Navegador via MCP `chrome-devtools`:**
   - [ ] Subir aplicação com seed local (`N >= 4` times, incluindo cenário padrão de 6 times e cenário dinâmico com quantidade ímpar ex.: 5 ou 7 times, com MMR/Rank variado e opcional).
   - [ ] Zero erros de console e zero respostas HTTP inesperadas nas rotas públicas, de capitão e admin.
   - [ ] Abrir **Planilha Pública** (`/t/[slug]/draft`) e **Sala do Capitão da vez** (`/t/[slug]/captain/[token]`) simultaneamente:
     - Validar pick manual -> Planilha Pública atualiza via SSE sem reload, destaca última escolha e vira turno serpentino.
     - Validar God Mode no draft (forçar/desfazer/substituir pick) -> evento `draft_corrected` reflete em tempo real sem reload.
     - Validar timeout real (torneio de QA com `draftPickSeconds = 5`) -> servidor executa auto-pick aleatório sem intervenção do cliente e propaga via SSE.
   - [ ] Concluir draft -> validar criação automática das `N * (N - 1) / 2` partidas de `SINGLE_ROUND_ROBIN` (Md1).
   - [ ] Registrar placares fora de ordem incluindo `isWalkover: true` (`kills = 0`) e desempate manual -> avançar para `PLAYOFFS` (Md3) -> validar chave `ASYMMETRIC_DOUBLE_ELIMINATION` dinâmica (`Seeds 1–4` Upper, `Seeds 5..N` Lower com byes automáticos), edição/reversão de partida finalizada acionando confirmação de cascata DAG e progressão até `GRAND_FINAL` e `FINISHED`.
   - [ ] Validar responsividade (`1440x900` e `390x844`) e ausência de CLS perceptível nos skeletons.

---

## 9. Roadmap — Spec 02 (Portal Autenticado, UI & Deploy Vercel)

A **Spec 01** prioriza operação local rápida com autenticação por tokens (`TSURUS_ADMIN_KEY` e `captainToken`) e execução stateful em processo único. Na próxima fase (**Spec 02**), o sistema evoluirá em duas frentes principais:

- **Autenticação Individual por Integrante:** substituição dos tokens rápidos (`TSURUS_ADMIN_KEY` e `captainToken`) por login e senha individuais utilizando as colunas `username`, `password_hash` e `role` (`'ADMIN' | 'CAPTAIN' | 'MEMBER'`) já preparadas na tabela `players`, mantendo `password_hash` estritamente restrito ao servidor.
- **Persistência/Tempo Real Serverless & Evolução de UI:** migração da camada atual da Spec 01 (SQLite local + `EventBus`/`DraftWatchdog` em processo) para **Neon Postgres + Upstash** visando suportar **deploy serverless na Vercel**, acompanhada da evolução de UI da Planilha Pública, Sala de Capitães, Chaveamento e Painel Administrativo.
