import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import {
  formatPlayerRolesText,
  isValidPlayerRole,
  normalizePlayerRoles,
  parseRolesJson,
} from "../../lib/utils.ts";
import { PLAYER_ROLE_ORDER, type PlayerRole } from "../../types/domain.ts";
import { createPlayerSchema, updatePlayerSchema } from "./roster-schemas.ts";
import { ensurePlayersRolesSchema } from "../../server/db/client.ts";

describe("player roles domain helpers", () => {
  it("normalizes 1 to 5 roles with deduplication and canonical POS_1..POS_5 ordering", () => {
    assert.deepEqual(normalizePlayerRoles(["POS_1"]), ["POS_1"]);
    assert.deepEqual(normalizePlayerRoles(["POS_5", "POS_1", "POS_5"]), [
      "POS_1",
      "POS_5",
    ]);
    assert.deepEqual(normalizePlayerRoles(["POS_4", "POS_2", "POS_3"]), [
      "POS_2",
      "POS_3",
      "POS_4",
    ]);
    assert.deepEqual(
      normalizePlayerRoles(["POS_5", "POS_4", "POS_3", "POS_2", "POS_1"]),
      [...PLAYER_ROLE_ORDER],
    );
    assert.deepEqual(
      normalizePlayerRoles(["POS_3", "INVALID" as PlayerRole, "POS_1"]),
      ["POS_1", "POS_3"],
    );
  });

  it("parses roles_json defensively with canonical ordering and fallback to ['POS_1']", () => {
    assert.deepEqual(parseRolesJson('["POS_5","POS_2","POS_5"]'), [
      "POS_2",
      "POS_5",
    ]);
    assert.deepEqual(
      parseRolesJson('["POS_5","POS_4","POS_3","POS_2","POS_1"]'),
      [...PLAYER_ROLE_ORDER],
    );
    assert.deepEqual(parseRolesJson('["POS_3","BOGUS"]'), ["POS_3"]);
    assert.deepEqual(parseRolesJson("[]"), ["POS_1"]);
    assert.deepEqual(parseRolesJson('{"role":"POS_2"}'), ["POS_1"]);
    assert.deepEqual(parseRolesJson("not-valid-json"), ["POS_1"]);
  });

  it("validates roles and formats short labels including 5-role Flex", () => {
    assert.equal(isValidPlayerRole("POS_1"), true);
    assert.equal(isValidPlayerRole("POS_5"), true);
    assert.equal(isValidPlayerRole("POS_6"), false);
    assert.equal(isValidPlayerRole(null), false);

    assert.equal(formatPlayerRolesText(["POS_4", "POS_1"]), "P1, P4");
    assert.equal(
      formatPlayerRolesText(["POS_5", "POS_4", "POS_3", "POS_2", "POS_1"]),
      "Todas (P1–P5)",
    );
  });
});

describe("roster Zod schemas (createPlayerSchema & updatePlayerSchema)", () => {
  it("accepts 1..5 roles, deduplicates, and normalizes canonical order", () => {
    const res1 = createPlayerSchema.safeParse({
      tournamentId: "t-1",
      nickname: "SoloCarry",
      roles: ["POS_1"],
    });
    assert.equal(res1.success, true);
    if (res1.success) {
      assert.deepEqual(res1.data.roles, ["POS_1"]);
    }

    const resDedup = createPlayerSchema.safeParse({
      tournamentId: "t-1",
      nickname: "MultiRole",
      roles: ["POS_5", "POS_2", "POS_5", "POS_1"],
    });
    assert.equal(resDedup.success, true);
    if (resDedup.success) {
      assert.deepEqual(resDedup.data.roles, ["POS_1", "POS_2", "POS_5"]);
    }

    const resAll5 = createPlayerSchema.safeParse({
      tournamentId: "t-1",
      nickname: "FlexKing",
      roles: ["POS_5", "POS_4", "POS_3", "POS_2", "POS_1"],
    });
    assert.equal(resAll5.success, true);
    if (resAll5.success) {
      assert.deepEqual(resAll5.data.roles, [...PLAYER_ROLE_ORDER]);
    }
  });

  it("rejects empty arrays, >5 items, and invalid role values", () => {
    const emptyRes = createPlayerSchema.safeParse({
      tournamentId: "t-1",
      nickname: "NoRoles",
      roles: [],
    });
    assert.equal(emptyRes.success, false);

    const tooManyRes = createPlayerSchema.safeParse({
      tournamentId: "t-1",
      nickname: "TooMany",
      roles: ["POS_1", "POS_2", "POS_3", "POS_4", "POS_5", "POS_1"],
    });
    assert.equal(tooManyRes.success, false);

    const invalidRoleRes = createPlayerSchema.safeParse({
      tournamentId: "t-1",
      nickname: "BadRole",
      roles: ["POS_1", "COACH"],
    });
    assert.equal(invalidRoleRes.success, false);
  });

  it("validates updatePlayerSchema with optional roles", () => {
    const withoutRoles = updatePlayerSchema.safeParse({
      tournamentId: "t-1",
      playerId: "p-1",
      nickname: "Renamed",
    });
    assert.equal(withoutRoles.success, true);
    if (withoutRoles.success) {
      assert.equal(withoutRoles.data.roles, undefined);
    }

    const withRoles = updatePlayerSchema.safeParse({
      tournamentId: "t-1",
      playerId: "p-1",
      roles: ["POS_4", "POS_2"],
    });
    assert.equal(withRoles.success, true);
    if (withRoles.success) {
      assert.deepEqual(withRoles.data.roles, ["POS_2", "POS_4"]);
    }

    const withEmptyRoles = updatePlayerSchema.safeParse({
      tournamentId: "t-1",
      playerId: "p-1",
      roles: [],
    });
    assert.equal(withEmptyRoles.success, false);
  });
});

describe("SQLite idempotent players roles migration (ensurePlayersRolesSchema)", () => {
  it("migrates legacy preferred_role/secondary_role schema twice idempotently while keeping FKs and indexes intact", () => {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");

    sqlite.exec(`
      CREATE TABLE tournaments (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT_PENDING',
        structure TEXT NOT NULL DEFAULT 'ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM',
        draft_pick_seconds INTEGER NOT NULL DEFAULT 60,
        group_best_of INTEGER NOT NULL DEFAULT 1,
        playoff_best_of INTEGER NOT NULL DEFAULT 3,
        grand_final_best_of INTEGER NOT NULL DEFAULT 3,
        version INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE teams (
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

      CREATE TABLE players (
        id TEXT PRIMARY KEY,
        tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
        nickname TEXT NOT NULL,
        mmr INTEGER CHECK(mmr IS NULL OR mmr >= 0),
        rank_label TEXT,
        preferred_role TEXT NOT NULL CHECK(preferred_role IN ('POS_1','POS_2','POS_3','POS_4','POS_5')),
        secondary_role TEXT CHECK(secondary_role IS NULL OR secondary_role IN ('POS_1','POS_2','POS_3','POS_4','POS_5')),
        status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK(status IN ('AVAILABLE','DRAFTED')),
        team_id TEXT REFERENCES teams(id) ON DELETE SET NULL,
        is_captain INTEGER NOT NULL DEFAULT 0 CHECK(is_captain IN (0, 1)),
        draft_slot INTEGER CHECK(draft_slot IS NULL OR (draft_slot >= 1 AND draft_slot <= 5)),
        username TEXT UNIQUE,
        password_hash TEXT,
        role TEXT NOT NULL DEFAULT 'MEMBER' CHECK(role IN ('ADMIN','CAPTAIN','MEMBER')),
        created_at INTEGER NOT NULL
      );

      CREATE UNIQUE INDEX uq_players_tournament_nickname ON players(tournament_id, nickname);
      CREATE UNIQUE INDEX uq_players_team_slot ON players(team_id, draft_slot);
      CREATE INDEX idx_players_pool ON players(tournament_id, status, preferred_role);

      CREATE TABLE draft_sessions (
        id TEXT PRIMARY KEY,
        tournament_id TEXT NOT NULL UNIQUE REFERENCES tournaments(id) ON DELETE CASCADE,
        state TEXT NOT NULL DEFAULT 'PENDING',
        total_teams INTEGER NOT NULL,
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

      CREATE TABLE draft_picks (
        id TEXT PRIMARY KEY,
        draft_session_id TEXT NOT NULL REFERENCES draft_sessions(id) ON DELETE CASCADE,
        tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
        pick_index INTEGER NOT NULL,
        round_number INTEGER NOT NULL,
        pick_in_round INTEGER NOT NULL,
        team_id TEXT NOT NULL REFERENCES teams(id),
        player_id TEXT NOT NULL REFERENCES players(id),
        pick_source TEXT NOT NULL,
        picked_at INTEGER NOT NULL
      );

      CREATE TABLE tournament_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);

    const now = Date.now();
    sqlite
      .prepare(
        `INSERT INTO tournaments (id, slug, name, created_at, updated_at) VALUES ('tour-1', 'cup-1', 'Cup 1', ?, ?)`,
      )
      .run(now, now);

    sqlite
      .prepare(
        `INSERT INTO teams (id, tournament_id, name, tag, draft_order, captain_player_id, captain_token_hash, created_at)
         VALUES ('team-1', 'tour-1', 'Tsurus', 'TSR', 1, 'p-cap', 'hash-1', ?)`,
      )
      .run(now);

    sqlite
      .prepare(
        `INSERT INTO players (id, tournament_id, nickname, mmr, rank_label, preferred_role, secondary_role, status, team_id, is_captain, draft_slot, role, created_at)
         VALUES
           ('p-cap', 'tour-1', 'CapOne', 6000, 'Immortal', 'POS_1', NULL, 'DRAFTED', 'team-1', 1, 1, 'CAPTAIN', ?),
           ('p-rev', 'tour-1', 'ReverseDuo', 5100, 'Divine I', 'POS_5', 'POS_2', 'DRAFTED', 'team-1', 0, 2, 'MEMBER', ?),
           ('p-dup', 'tour-1', 'DupRole', NULL, 'Tier A', 'POS_3', 'POS_3', 'AVAILABLE', NULL, 0, NULL, 'MEMBER', ?),
           ('p-single', 'tour-1', 'SingleSup', 4200, NULL, 'POS_4', NULL, 'AVAILABLE', NULL, 0, NULL, 'MEMBER', ?)`,
      )
      .run(now, now + 1, now + 2, now + 3);

    sqlite
      .prepare(
        `INSERT INTO draft_sessions (id, tournament_id, state, total_teams, current_pick_index, current_round, updated_at)
         VALUES ('ds-1', 'tour-1', 'ACTIVE', 4, 1, 1, ?)`,
      )
      .run(now);

    sqlite
      .prepare(
        `INSERT INTO draft_picks (id, draft_session_id, tournament_id, pick_index, round_number, pick_in_round, team_id, player_id, pick_source, picked_at)
         VALUES ('pick-1', 'ds-1', 'tour-1', 0, 1, 1, 'team-1', 'p-rev', 'CAPTAIN', ?)`,
      )
      .run(now);

    sqlite
      .prepare(
        `INSERT INTO tournament_events (tournament_id, seq, event_type, payload_json, created_at)
         VALUES ('tour-1', 1, 'roster_updated', '{"preferredRole":"POS_1"}', ?)`,
      )
      .run(now);

    // Run migration twice to guarantee idempotency
    ensurePlayersRolesSchema(sqlite);
    ensurePlayersRolesSchema(sqlite);

    const cols = (
      sqlite.pragma("table_info(players)") as Array<{ name: string }>
    ).map((c) => c.name);
    assert.equal(cols.includes("roles_json"), true);
    assert.equal(cols.includes("preferred_role"), false);
    assert.equal(cols.includes("secondary_role"), false);

    const rows = sqlite
      .prepare(
        `SELECT id, nickname, mmr, rank_label, roles_json, status, team_id, is_captain, draft_slot, role FROM players`,
      )
      .all() as Array<{
      id: string;
      nickname: string;
      mmr: number | null;
      rank_label: string | null;
      roles_json: string;
      status: string;
      team_id: string | null;
      is_captain: number;
      draft_slot: number | null;
      role: string;
    }>;

    const byId = new Map(rows.map((r) => [r.id, r]));
    assert.equal(byId.size, 4);
    assert.equal(byId.get("p-cap")?.roles_json, '["POS_1"]');
    assert.equal(byId.get("p-cap")?.is_captain, 1);
    assert.equal(byId.get("p-cap")?.team_id, "team-1");
    assert.equal(byId.get("p-rev")?.roles_json, '["POS_2","POS_5"]');
    assert.equal(byId.get("p-rev")?.draft_slot, 2);
    assert.equal(byId.get("p-dup")?.roles_json, '["POS_3"]');
    assert.equal(byId.get("p-dup")?.mmr, null);
    assert.equal(byId.get("p-single")?.roles_json, '["POS_4"]');

    // Verify FKs remain active and intact
    assert.equal(sqlite.pragma("foreign_keys", { simple: true }), 1);
    assert.deepEqual(sqlite.pragma("foreign_key_check"), []);
    const pick = sqlite
      .prepare(`SELECT player_id FROM draft_picks WHERE id = 'pick-1'`)
      .get() as { player_id: string } | undefined;
    assert.equal(pick?.player_id, "p-rev");

    // Verify legacy tournament_events cleared
    const eventCount = sqlite
      .prepare(`SELECT count(*) AS count FROM tournament_events`)
      .get() as { count: number };
    assert.equal(eventCount.count, 0);

    // Verify recreated indexes
    const indexes = (
      sqlite.pragma("index_list(players)") as Array<{ name: string }>
    ).map((i) => i.name);
    assert.equal(indexes.includes("uq_players_tournament_nickname"), true);
    assert.equal(indexes.includes("uq_players_team_slot"), true);
    assert.equal(indexes.includes("idx_players_pool"), true);

    const poolIdxCols = (
      sqlite.pragma("index_info(idx_players_pool)") as Array<{ name: string }>
    ).map((c) => c.name);
    assert.deepEqual(poolIdxCols, ["tournament_id", "status"]);

    // Verify CHECK constraint on roles_json works (accepts 5, rejects 0 and invalid JSON)
    sqlite
      .prepare(
        `INSERT INTO players (id, tournament_id, nickname, roles_json, created_at)
         VALUES ('p-flex', 'tour-1', 'FlexPlayer', '["POS_1","POS_2","POS_3","POS_4","POS_5"]', ?)`,
      )
      .run(now + 4);

    assert.throws(() => {
      sqlite
        .prepare(
          `INSERT INTO players (id, tournament_id, nickname, roles_json, created_at)
           VALUES ('p-empty', 'tour-1', 'EmptyRoles', '[]', ?)`,
        )
        .run(now + 5);
    });

    sqlite.close();
  });
});
