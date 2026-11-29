import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const tournaments = sqliteTable(
  "tournaments",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    status: text("status", {
      enum: [
        "DRAFT_PENDING",
        "DRAFT_ACTIVE",
        "GROUP_STAGE",
        "PLAYOFFS",
        "FINISHED",
      ],
    })
      .notNull()
      .default("DRAFT_PENDING"),
    structure: text("structure", {
      enum: ["ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM"],
    })
      .notNull()
      .default("ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM"),
    draftPickSeconds: integer("draft_pick_seconds").notNull().default(60),
    groupBestOf: integer("group_best_of").notNull().default(1),
    playoffBestOf: integer("playoff_best_of").notNull().default(3),
    grandFinalBestOf: integer("grand_final_best_of").notNull().default(3),
    version: integer("version").notNull().default(1),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check(
      "chk_tournaments_status",
      sql`${table.status} IN ('DRAFT_PENDING','DRAFT_ACTIVE','GROUP_STAGE','PLAYOFFS','FINISHED')`,
    ),
    check(
      "chk_tournaments_draft_pick_seconds",
      sql`${table.draftPickSeconds} >= 5`,
    ),
    check(
      "chk_tournaments_group_best_of",
      sql`${table.groupBestOf} IN (1, 2, 3)`,
    ),
    check(
      "chk_tournaments_playoff_best_of",
      sql`${table.playoffBestOf} IN (1, 3, 5)`,
    ),
    check(
      "chk_tournaments_grand_final_best_of",
      sql`${table.grandFinalBestOf} IN (1, 3, 5)`,
    ),
  ],
);

export const teams = sqliteTable(
  "teams",
  {
    id: text("id").primaryKey(),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tag: text("tag").notNull(),
    draftOrder: integer("draft_order"),
    captainPlayerId: text("captain_player_id"),
    captainTokenHash: text("captain_token_hash").notNull().unique(),
    seed: integer("seed"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_teams_tournament_name").on(table.tournamentId, table.name),
    uniqueIndex("uq_teams_tournament_tag").on(table.tournamentId, table.tag),
    uniqueIndex("uq_teams_tournament_draft_order").on(
      table.tournamentId,
      table.draftOrder,
    ),
    uniqueIndex("uq_teams_tournament_captain").on(
      table.tournamentId,
      table.captainPlayerId,
    ),
  ],
);

export const players = sqliteTable(
  "players",
  {
    id: text("id").primaryKey(),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    nickname: text("nickname").notNull(),
    mmr: integer("mmr"),
    rankLabel: text("rank_label"),
    rolesJson: text("roles_json").notNull(),
    status: text("status", { enum: ["AVAILABLE", "DRAFTED"] })
      .notNull()
      .default("AVAILABLE"),
    teamId: text("team_id").references(() => teams.id, {
      onDelete: "set null",
    }),
    isCaptain: integer("is_captain").notNull().default(0),
    draftSlot: integer("draft_slot"),
    // Reserved for Spec 02 individual authentication; never exposed in public DTOs or SSE
    username: text("username").unique(),
    passwordHash: text("password_hash"),
    role: text("role", { enum: ["ADMIN", "CAPTAIN", "MEMBER"] })
      .notNull()
      .default("MEMBER"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_players_tournament_nickname").on(
      table.tournamentId,
      table.nickname,
    ),
    uniqueIndex("uq_players_team_slot").on(table.teamId, table.draftSlot),
    index("idx_players_pool").on(table.tournamentId, table.status),
    check("chk_players_mmr", sql`${table.mmr} IS NULL OR ${table.mmr} >= 0`),
    check(
      "chk_players_roles_json",
      sql`json_valid(${table.rolesJson}) AND json_array_length(${table.rolesJson}) BETWEEN 1 AND 5`,
    ),
    check(
      "chk_players_status",
      sql`${table.status} IN ('AVAILABLE','DRAFTED')`,
    ),
    check("chk_players_is_captain", sql`${table.isCaptain} IN (0, 1)`),
    check(
      "chk_players_draft_slot",
      sql`${table.draftSlot} IS NULL OR (${table.draftSlot} >= 1 AND ${table.draftSlot} <= 5)`,
    ),
    check(
      "chk_players_role",
      sql`${table.role} IN ('ADMIN','CAPTAIN','MEMBER')`,
    ),
  ],
);

export const draftSessions = sqliteTable(
  "draft_sessions",
  {
    id: text("id").primaryKey(),
    tournamentId: text("tournament_id")
      .notNull()
      .unique()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    state: text("state", { enum: ["PENDING", "ACTIVE", "PAUSED", "COMPLETED"] })
      .notNull()
      .default("PENDING"),
    totalTeams: integer("total_teams").notNull(),
    totalRounds: integer("total_rounds").notNull().default(4),
    currentPickIndex: integer("current_pick_index").notNull().default(0),
    currentRound: integer("current_round").notNull().default(1),
    currentTeamId: text("current_team_id").references(() => teams.id),
    turnStartedAt: integer("turn_started_at"),
    turnEndsAt: integer("turn_ends_at"),
    pausedRemainingMs: integer("paused_remaining_ms"),
    eventSeq: integer("event_seq").notNull().default(0),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check(
      "chk_draft_sessions_state",
      sql`${table.state} IN ('PENDING','ACTIVE','PAUSED','COMPLETED')`,
    ),
    check("chk_draft_sessions_total_teams", sql`${table.totalTeams} >= 4`),
  ],
);

export const draftPicks = sqliteTable(
  "draft_picks",
  {
    id: text("id").primaryKey(),
    draftSessionId: text("draft_session_id")
      .notNull()
      .references(() => draftSessions.id, { onDelete: "cascade" }),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    pickIndex: integer("pick_index").notNull(),
    roundNumber: integer("round_number").notNull(),
    pickInRound: integer("pick_in_round").notNull(),
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id),
    playerId: text("player_id")
      .notNull()
      .references(() => players.id),
    pickSource: text("pick_source", {
      enum: ["CAPTAIN", "AUTO_TIMEOUT", "ADMIN_OVERRIDE"],
    }).notNull(),
    pickedAt: integer("picked_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_draft_picks_session_index").on(
      table.draftSessionId,
      table.pickIndex,
    ),
    uniqueIndex("uq_draft_picks_tournament_player").on(
      table.tournamentId,
      table.playerId,
    ),
    check(
      "chk_draft_picks_round_number",
      sql`${table.roundNumber} >= 1 AND ${table.roundNumber} <= 4`,
    ),
    check(
      "chk_draft_picks_source",
      sql`${table.pickSource} IN ('CAPTAIN','AUTO_TIMEOUT','ADMIN_OVERRIDE')`,
    ),
  ],
);

export const matches = sqliteTable(
  "matches",
  {
    id: text("id").primaryKey(),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    stage: text("stage", {
      enum: ["GROUP_STAGE", "UPPER_BRACKET", "LOWER_BRACKET", "GRAND_FINAL"],
    }).notNull(),
    bracketSlot: text("bracket_slot"),
    roundNumber: integer("round_number").notNull(),
    matchOrder: integer("match_order").notNull(),
    bestOf: integer("best_of").notNull().default(1),
    teamAId: text("team_a_id").references(() => teams.id),
    teamBId: text("team_b_id").references(() => teams.id),
    scoreTeamA: integer("score_team_a").notNull().default(0),
    scoreTeamB: integer("score_team_b").notNull().default(0),
    killsTeamA: integer("kills_team_a").notNull().default(0),
    killsTeamB: integer("kills_team_b").notNull().default(0),
    isWalkover: integer("is_walkover").notNull().default(0),
    winnerTeamId: text("winner_team_id").references(() => teams.id),
    loserTeamId: text("loser_team_id").references(() => teams.id),
    status: text("status", { enum: ["PENDING", "READY", "LIVE", "FINISHED"] })
      .notNull()
      .default("PENDING"),
    nextWinnerMatchId: text("next_winner_match_id"),
    nextWinnerSlot: text("next_winner_slot", { enum: ["A", "B"] }),
    nextLoserMatchId: text("next_loser_match_id"),
    nextLoserSlot: text("next_loser_slot", { enum: ["A", "B"] }),
    finishedAt: integer("finished_at"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_matches_tournament_slot").on(
      table.tournamentId,
      table.bracketSlot,
    ),
    index("idx_matches_tournament_stage").on(
      table.tournamentId,
      table.stage,
      table.roundNumber,
      table.matchOrder,
    ),
    check(
      "chk_matches_stage",
      sql`${table.stage} IN ('GROUP_STAGE','UPPER_BRACKET','LOWER_BRACKET','GRAND_FINAL')`,
    ),
    check("chk_matches_best_of", sql`${table.bestOf} IN (1, 2, 3, 5)`),
    check("chk_matches_is_walkover", sql`${table.isWalkover} IN (0, 1)`),
    check(
      "chk_matches_status",
      sql`${table.status} IN ('PENDING','READY','LIVE','FINISHED')`,
    ),
    check(
      "chk_matches_next_winner_slot",
      sql`${table.nextWinnerSlot} IS NULL OR ${table.nextWinnerSlot} IN ('A','B')`,
    ),
    check(
      "chk_matches_next_loser_slot",
      sql`${table.nextLoserSlot} IS NULL OR ${table.nextLoserSlot} IN ('A','B')`,
    ),
    check(
      "chk_matches_distinct_teams",
      sql`${table.teamAId} IS NULL OR ${table.teamBId} IS NULL OR ${table.teamAId} != ${table.teamBId}`,
    ),
    check(
      "chk_matches_walkover_kills_zero",
      sql`${table.isWalkover} = 0 OR (${table.killsTeamA} = 0 AND ${table.killsTeamB} = 0)`,
    ),
  ],
);

export const tournamentEvents = sqliteTable(
  "tournament_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    eventType: text("event_type").notNull(),
    payloadJson: text("payload_json").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_tournament_events_seq").on(table.tournamentId, table.seq),
  ],
);
