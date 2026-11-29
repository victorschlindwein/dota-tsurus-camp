import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import {
  drizzle,
  type BetterSQLite3Database,
} from "drizzle-orm/better-sqlite3";
import { isValidPlayerRole, normalizePlayerRoles } from "../../lib/utils.ts";
import * as schema from "./schema.ts";

const DEFAULT_DB_PATH = path.resolve(process.cwd(), "data/tsurus-camp.db");

function resolveDbPath(): string {
  const configured = process.env.DATABASE_URL?.trim();
  if (!configured) return DEFAULT_DB_PATH;
  if (configured === ":memory:") return configured;
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
}

const PLAYERS_COLUMNS_SQL = `
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  nickname TEXT NOT NULL,
  mmr INTEGER CHECK(mmr IS NULL OR mmr >= 0),
  rank_label TEXT,
  roles_json TEXT NOT NULL CHECK(json_valid(roles_json) AND json_array_length(roles_json) BETWEEN 1 AND 5),
  status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK(status IN ('AVAILABLE','DRAFTED')),
  team_id TEXT REFERENCES teams(id) ON DELETE SET NULL,
  is_captain INTEGER NOT NULL DEFAULT 0 CHECK(is_captain IN (0, 1)),
  draft_slot INTEGER CHECK(draft_slot IS NULL OR (draft_slot >= 1 AND draft_slot <= 5)),
  username TEXT UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'MEMBER' CHECK(role IN ('ADMIN','CAPTAIN','MEMBER')),
  created_at INTEGER NOT NULL
`;

const PLAYERS_INDEXES_SQL = `
CREATE UNIQUE INDEX IF NOT EXISTS uq_players_tournament_nickname ON players(tournament_id, nickname);
CREATE UNIQUE INDEX IF NOT EXISTS uq_players_team_slot ON players(team_id, draft_slot);
CREATE INDEX IF NOT EXISTS idx_players_pool ON players(tournament_id, status);
`;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS tournaments (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT_PENDING' CHECK(status IN ('DRAFT_PENDING','DRAFT_ACTIVE','GROUP_STAGE','PLAYOFFS','FINISHED')),
  structure TEXT NOT NULL DEFAULT 'ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM',
  draft_pick_seconds INTEGER NOT NULL DEFAULT 60 CHECK(draft_pick_seconds >= 5),
  group_best_of INTEGER NOT NULL DEFAULT 1 CHECK(group_best_of IN (1, 2, 3)),
  playoff_best_of INTEGER NOT NULL DEFAULT 3 CHECK(playoff_best_of IN (1, 3, 5)),
  grand_final_best_of INTEGER NOT NULL DEFAULT 3 CHECK(grand_final_best_of IN (1, 3, 5)),
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  tag TEXT NOT NULL,
  draft_order INTEGER,
  captain_player_id TEXT,
  captain_token_hash TEXT NOT NULL UNIQUE,
  seed INTEGER,
  created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_teams_tournament_name ON teams(tournament_id, name);
CREATE UNIQUE INDEX IF NOT EXISTS uq_teams_tournament_tag ON teams(tournament_id, tag);
CREATE UNIQUE INDEX IF NOT EXISTS uq_teams_tournament_draft_order ON teams(tournament_id, draft_order);
CREATE UNIQUE INDEX IF NOT EXISTS uq_teams_tournament_captain ON teams(tournament_id, captain_player_id);

CREATE TABLE IF NOT EXISTS players (${PLAYERS_COLUMNS_SQL});

${PLAYERS_INDEXES_SQL}

CREATE TABLE IF NOT EXISTS draft_sessions (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL UNIQUE REFERENCES tournaments(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','ACTIVE','PAUSED','COMPLETED')),
  total_teams INTEGER NOT NULL CHECK(total_teams >= 4),
  total_rounds INTEGER NOT NULL DEFAULT 4,
  current_pick_index INTEGER NOT NULL DEFAULT 0,
  current_round INTEGER NOT NULL DEFAULT 1,
  current_team_id TEXT REFERENCES teams(id),
  turn_started_at INTEGER,
  turn_ends_at INTEGER,
  paused_remaining_ms INTEGER,
  event_seq INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS draft_picks (
  id TEXT PRIMARY KEY,
  draft_session_id TEXT NOT NULL REFERENCES draft_sessions(id) ON DELETE CASCADE,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  pick_index INTEGER NOT NULL,
  round_number INTEGER NOT NULL CHECK(round_number >= 1 AND round_number <= 4),
  pick_in_round INTEGER NOT NULL,
  team_id TEXT NOT NULL REFERENCES teams(id),
  player_id TEXT NOT NULL REFERENCES players(id),
  pick_source TEXT NOT NULL CHECK(pick_source IN ('CAPTAIN','AUTO_TIMEOUT','ADMIN_OVERRIDE')),
  picked_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_draft_picks_session_index ON draft_picks(draft_session_id, pick_index);
CREATE UNIQUE INDEX IF NOT EXISTS uq_draft_picks_tournament_player ON draft_picks(tournament_id, player_id);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK(stage IN ('GROUP_STAGE','UPPER_BRACKET','LOWER_BRACKET','GRAND_FINAL')),
  bracket_slot TEXT,
  round_number INTEGER NOT NULL,
  match_order INTEGER NOT NULL,
  best_of INTEGER NOT NULL DEFAULT 1 CHECK(best_of IN (1, 2, 3, 5)),
  team_a_id TEXT REFERENCES teams(id),
  team_b_id TEXT REFERENCES teams(id),
  score_team_a INTEGER NOT NULL DEFAULT 0,
  score_team_b INTEGER NOT NULL DEFAULT 0,
  kills_team_a INTEGER NOT NULL DEFAULT 0,
  kills_team_b INTEGER NOT NULL DEFAULT 0,
  is_walkover INTEGER NOT NULL DEFAULT 0 CHECK(is_walkover IN (0, 1)),
  winner_team_id TEXT REFERENCES teams(id),
  loser_team_id TEXT REFERENCES teams(id),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','READY','LIVE','FINISHED')),
  next_winner_match_id TEXT,
  next_winner_slot TEXT CHECK(next_winner_slot IS NULL OR next_winner_slot IN ('A','B')),
  next_loser_match_id TEXT,
  next_loser_slot TEXT CHECK(next_loser_slot IS NULL OR next_loser_slot IN ('A','B')),
  finished_at INTEGER,
  created_at INTEGER NOT NULL,
  CHECK(team_a_id IS NULL OR team_b_id IS NULL OR team_a_id != team_b_id),
  CHECK(is_walkover = 0 OR (kills_team_a = 0 AND kills_team_b = 0))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_matches_tournament_slot ON matches(tournament_id, bracket_slot);
CREATE INDEX IF NOT EXISTS idx_matches_tournament_stage ON matches(tournament_id, stage, round_number, match_order);

CREATE TABLE IF NOT EXISTS tournament_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_tournament_events_seq ON tournament_events(tournament_id, seq);
`;

const globalForDb = globalThis as typeof globalThis & {
  __tsurusSqlite?: Database.Database;
  __tsurusDb?: BetterSQLite3Database<typeof schema>;
};

interface LegacyPlayerRow {
  id: string;
  tournament_id: string;
  nickname: string;
  mmr: number | null;
  rank_label: string | null;
  preferred_role: string | null;
  secondary_role: string | null;
  status: string;
  team_id: string | null;
  is_captain: number;
  draft_slot: number | null;
  username: string | null;
  password_hash: string | null;
  role: string;
  created_at: number;
}

/**
 * Idempotently migrates the `players` table from legacy (`preferred_role`, `secondary_role`)
 * to the multi-role (`roles_json`) schema while preserving all rows, indexes, and foreign keys.
 */
export function ensurePlayersRolesSchema(sqliteDb: Database.Database): void {
  const columns = sqliteDb.pragma("table_info(players)") as Array<{
    name: string;
  }>;
  if (columns.length === 0) return;

  const hasRolesJson = columns.some((c) => c.name === "roles_json");
  const hasPreferredRole = columns.some((c) => c.name === "preferred_role");

  if (hasRolesJson && !hasPreferredRole) {
    return;
  }

  if (!hasRolesJson && hasPreferredRole) {
    sqliteDb.pragma("foreign_keys = OFF");
    try {
      const migrateTx = sqliteDb.transaction(() => {
        sqliteDb.exec(`DROP TABLE IF EXISTS players_new;`);
        sqliteDb.exec(`CREATE TABLE players_new (${PLAYERS_COLUMNS_SQL});`);

        const legacyRows = sqliteDb
          .prepare(
            `SELECT id, tournament_id, nickname, mmr, rank_label, preferred_role, secondary_role, status, team_id, is_captain, draft_slot, username, password_hash, role, created_at FROM players`,
          )
          .all() as LegacyPlayerRow[];

        const insertStmt = sqliteDb.prepare(`
          INSERT INTO players_new (
            id, tournament_id, nickname, mmr, rank_label, roles_json,
            status, team_id, is_captain, draft_slot, username, password_hash, role, created_at
          ) VALUES (
            @id, @tournament_id, @nickname, @mmr, @rank_label, @roles_json,
            @status, @team_id, @is_captain, @draft_slot, @username, @password_hash, @role, @created_at
          )
        `);

        for (const row of legacyRows) {
          const validRoles = [row.preferred_role, row.secondary_role].filter(
            isValidPlayerRole,
          );
          const normalized = normalizePlayerRoles(validRoles);
          const rolesJson = JSON.stringify(
            normalized.length > 0 ? normalized : ["POS_1"],
          );

          insertStmt.run({
            id: row.id,
            tournament_id: row.tournament_id,
            nickname: row.nickname,
            mmr: row.mmr,
            rank_label: row.rank_label,
            roles_json: rolesJson,
            status: row.status,
            team_id: row.team_id,
            is_captain: row.is_captain,
            draft_slot: row.draft_slot,
            username: row.username,
            password_hash: row.password_hash,
            role: row.role,
            created_at: row.created_at,
          });
        }

        sqliteDb.exec(`DROP TABLE players;`);
        sqliteDb.exec(`ALTER TABLE players_new RENAME TO players;`);
        sqliteDb.exec(PLAYERS_INDEXES_SQL);

        const hasEventsTable = sqliteDb
          .prepare(
            `SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tournament_events'`,
          )
          .get();
        if (hasEventsTable) {
          sqliteDb.exec(`DELETE FROM tournament_events;`);
        }
      });

      migrateTx.immediate();
    } finally {
      sqliteDb.pragma("foreign_keys = ON");
    }

    const fkViolations = sqliteDb.pragma("foreign_key_check") as Array<
      Record<string, unknown>
    >;
    if (fkViolations.length > 0) {
      throw new Error(
        `Foreign key check failed after migrating players schema: ${JSON.stringify(fkViolations)}`,
      );
    }
  }
}

function createSqliteInstance(): Database.Database {
  const dbPath = resolveDbPath();
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("synchronous = NORMAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.exec(SCHEMA_SQL);
  ensurePlayersRolesSchema(sqlite);
  return sqlite;
}

export function getSqlite(): Database.Database {
  if (!globalForDb.__tsurusSqlite) {
    globalForDb.__tsurusSqlite = createSqliteInstance();
  }
  return globalForDb.__tsurusSqlite;
}

export function getDb(): BetterSQLite3Database<typeof schema> {
  if (!globalForDb.__tsurusDb) {
    globalForDb.__tsurusDb = drizzle(getSqlite(), { schema });
  }
  return globalForDb.__tsurusDb;
}

export const sqlite = getSqlite();
export const db = getDb();
