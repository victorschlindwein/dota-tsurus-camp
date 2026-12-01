import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import type { PlayerRole } from "../../types/domain.ts";
import type { TournamentLiveEvent } from "../../types/realtime.ts";

export const tournamentStatusEnum = pgEnum("tournament_status", [
  "DRAFT_PENDING",
  "DRAFT_ACTIVE",
  "GROUP_STAGE",
  "PLAYOFFS",
  "FINISHED",
]);

export const tournamentStructureEnum = pgEnum("tournament_structure", [
  "ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM",
]);

export const playerStatusEnum = pgEnum("player_status", [
  "AVAILABLE",
  "DRAFTED",
]);

export const userRoleEnum = pgEnum("user_role", ["ADMIN", "CAPTAIN", "MEMBER"]);

export const draftSessionStateEnum = pgEnum("draft_session_state", [
  "PENDING",
  "ACTIVE",
  "PAUSED",
  "COMPLETED",
]);

export const pickSourceEnum = pgEnum("pick_source", [
  "CAPTAIN",
  "AUTO_TIMEOUT",
  "ADMIN_OVERRIDE",
]);

export const matchStageEnum = pgEnum("match_stage", [
  "GROUP_STAGE",
  "UPPER_BRACKET",
  "LOWER_BRACKET",
  "GRAND_FINAL",
]);

export const matchStatusEnum = pgEnum("match_status", [
  "PENDING",
  "READY",
  "LIVE",
  "FINISHED",
]);

export const bracketSlotSideEnum = pgEnum("bracket_slot_side", ["A", "B"]);

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: userRoleEnum("role").notNull().default("MEMBER"),
  displayName: text("display_name").notNull(),
  steamId64: varchar("steam_id64", { length: 20 }).unique(),
  steamAccountId32: bigint("steam_account_id32", { mode: "number" }),
  steamProfileUrl: text("steam_profile_url"),
  steamPersonaName: text("steam_persona_name"),
  steamAvatarUrl: text("steam_avatar_url"),
  dotaRankTier: integer("dota_rank_tier"),
  steamSyncedAt: timestamp("steam_synced_at", { mode: "date" }),
  isActive: boolean("is_active").notNull().default(true),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => [
    index("idx_sessions_user_id").on(table.userId),
    index("idx_sessions_expires_at").on(table.expiresAt),
  ],
);

export const tournaments = pgTable(
  "tournaments",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    status: tournamentStatusEnum("status").notNull().default("DRAFT_PENDING"),
    structure: tournamentStructureEnum("structure")
      .notNull()
      .default("ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM"),
    draftPickSeconds: integer("draft_pick_seconds").notNull().default(60),
    groupBestOf: integer("group_best_of").notNull().default(1),
    playoffBestOf: integer("playoff_best_of").notNull().default(3),
    grandFinalBestOf: integer("grand_final_best_of").notNull().default(3),
    version: integer("version").notNull().default(1),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (table) => [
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

export const teams = pgTable(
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
    captainUserId: text("captain_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    // Nullable legacy column kept temporarily for smooth Wave 1->2/3 transition
    captainTokenHash: text("captain_token_hash"),
    seed: integer("seed"),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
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
    uniqueIndex("uq_teams_tournament_captain_user").on(
      table.tournamentId,
      table.captainUserId,
    ),
  ],
);

export const players = pgTable(
  "players",
  {
    id: text("id").primaryKey(),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    nickname: text("nickname").notNull(),
    mmr: integer("mmr"),
    rankLabel: text("rank_label"),
    roles: jsonb("roles").$type<PlayerRole[]>().notNull(),
    status: playerStatusEnum("status").notNull().default("AVAILABLE"),
    teamId: text("team_id").references(() => teams.id, {
      onDelete: "set null",
    }),
    isCaptain: boolean("is_captain").notNull().default(false),
    draftSlot: integer("draft_slot"),
    steamId64: varchar("steam_id64", { length: 20 }),
    steamAccountId32: bigint("steam_account_id32", { mode: "number" }),
    steamProfileUrl: text("steam_profile_url"),
    steamPersonaName: text("steam_persona_name"),
    steamAvatarUrl: text("steam_avatar_url"),
    dotaRankTier: integer("dota_rank_tier"),
    steamSyncedAt: timestamp("steam_synced_at", { mode: "date" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => [
    uniqueIndex("uq_players_tournament_nickname").on(
      table.tournamentId,
      table.nickname,
    ),
    uniqueIndex("uq_players_team_slot").on(table.teamId, table.draftSlot),
    uniqueIndex("uq_players_tournament_user").on(
      table.tournamentId,
      table.userId,
    ),
    uniqueIndex("uq_players_tournament_steam_id64").on(
      table.tournamentId,
      table.steamId64,
    ),
    index("idx_players_pool").on(table.tournamentId, table.status),
    index("idx_players_steam_id64").on(table.steamId64),
    check("chk_players_mmr", sql`${table.mmr} IS NULL OR ${table.mmr} >= 0`),
    check(
      "chk_players_roles",
      sql`jsonb_typeof(${table.roles}) = 'array' AND jsonb_array_length(${table.roles}) BETWEEN 1 AND 5`,
    ),
    check(
      "chk_players_draft_slot",
      sql`${table.draftSlot} IS NULL OR (${table.draftSlot} BETWEEN 1 AND 5)`,
    ),
  ],
);

export const draftSessions = pgTable(
  "draft_sessions",
  {
    id: text("id").primaryKey(),
    tournamentId: text("tournament_id")
      .notNull()
      .unique()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    state: draftSessionStateEnum("state").notNull().default("PENDING"),
    totalTeams: integer("total_teams").notNull(),
    totalRounds: integer("total_rounds").notNull().default(4),
    currentPickIndex: integer("current_pick_index").notNull().default(0),
    currentRound: integer("current_round").notNull().default(1),
    currentTeamId: text("current_team_id").references(() => teams.id, {
      onDelete: "set null",
    }),
    turnStartedAt: bigint("turn_started_at", { mode: "number" }),
    turnEndsAt: bigint("turn_ends_at", { mode: "number" }),
    pausedRemainingMs: integer("paused_remaining_ms"),
    eventSeq: integer("event_seq").notNull().default(0),
    qstashScheduleMessageId: text("qstash_schedule_message_id"),
    version: integer("version").notNull().default(1),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (table) => [
    check("chk_draft_sessions_total_teams", sql`${table.totalTeams} >= 4`),
  ],
);

export const draftPicks = pgTable(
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
      .references(() => teams.id, { onDelete: "restrict" }),
    playerId: text("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "restrict" }),
    pickSource: pickSourceEnum("pick_source").notNull(),
    pickedAt: bigint("picked_at", { mode: "number" }).notNull(),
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
  ],
);

export const matches = pgTable(
  "matches",
  {
    id: text("id").primaryKey(),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    stage: matchStageEnum("stage").notNull(),
    bracketSlot: text("bracket_slot"),
    roundNumber: integer("round_number").notNull(),
    matchOrder: integer("match_order").notNull(),
    bestOf: integer("best_of").notNull().default(1),
    teamAId: text("team_a_id").references(() => teams.id, {
      onDelete: "set null",
    }),
    teamBId: text("team_b_id").references(() => teams.id, {
      onDelete: "set null",
    }),
    scoreTeamA: integer("score_team_a").notNull().default(0),
    scoreTeamB: integer("score_team_b").notNull().default(0),
    killsTeamA: integer("kills_team_a").notNull().default(0),
    killsTeamB: integer("kills_team_b").notNull().default(0),
    isWalkover: boolean("is_walkover").notNull().default(false),
    winnerTeamId: text("winner_team_id").references(() => teams.id, {
      onDelete: "set null",
    }),
    loserTeamId: text("loser_team_id").references(() => teams.id, {
      onDelete: "set null",
    }),
    status: matchStatusEnum("status").notNull().default("PENDING"),
    nextWinnerMatchId: text("next_winner_match_id"),
    nextWinnerSlot: bracketSlotSideEnum("next_winner_slot"),
    nextLoserMatchId: text("next_loser_match_id"),
    nextLoserSlot: bracketSlotSideEnum("next_loser_slot"),
    finishedAt: bigint("finished_at", { mode: "number" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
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
    check("chk_matches_best_of", sql`${table.bestOf} IN (1, 2, 3, 5)`),
    check(
      "chk_matches_distinct_teams",
      sql`${table.teamAId} IS NULL OR ${table.teamBId} IS NULL OR ${table.teamAId} != ${table.teamBId}`,
    ),
    check(
      "chk_matches_walkover_kills_zero",
      sql`${table.isWalkover} = false OR (${table.killsTeamA} = 0 AND ${table.killsTeamB} = 0)`,
    ),
  ],
);

export const tournamentEvents = pgTable(
  "tournament_events",
  {
    id: serial("id").primaryKey(),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    eventType: text("event_type").notNull(),
    payload: jsonb("payload").$type<TournamentLiveEvent>().notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => [
    uniqueIndex("uq_tournament_events_seq").on(table.tournamentId, table.seq),
  ],
);

export const draftChatMessages = pgTable(
  "draft_chat_messages",
  {
    id: serial("id").primaryKey(),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_draft_chat_tournament_created").on(
      table.tournamentId,
      table.createdAt,
      table.id,
    ),
    check(
      "chk_draft_chat_content_len",
      sql`char_length(${table.content}) BETWEEN 1 AND 280`,
    ),
  ],
);

export const matchPredictions = pgTable(
  "match_predictions",
  {
    id: serial("id").primaryKey(),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    matchId: text("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    predictedWinnerTeamId: text("predicted_winner_team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_match_predictions_match_user").on(
      table.matchId,
      table.userId,
    ),
    index("idx_match_predictions_tournament_match").on(
      table.tournamentId,
      table.matchId,
    ),
    index("idx_match_predictions_tournament_user").on(
      table.tournamentId,
      table.userId,
    ),
  ],
);

export const draftSimulations = pgTable(
  "draft_simulations",
  {
    id: serial("id").primaryKey(),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_draft_simulations_tournament_user").on(
      table.tournamentId,
      table.userId,
    ),
  ],
);

export const draftSimulationPicks = pgTable(
  "draft_simulation_picks",
  {
    id: serial("id").primaryKey(),
    simulationId: integer("simulation_id")
      .notNull()
      .references(() => draftSimulations.id, { onDelete: "cascade" }),
    pickOrder: integer("pick_order").notNull(),
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    playerId: text("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("uq_draft_simulation_picks_sim_order").on(
      table.simulationId,
      table.pickOrder,
    ),
    uniqueIndex("uq_draft_simulation_picks_sim_player").on(
      table.simulationId,
      table.playerId,
    ),
    index("idx_draft_simulation_picks_sim").on(table.simulationId),
  ],
);
