import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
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
import type {
  BotLobbyConfig,
  LobbyMemberStatus,
  PlayerRole,
  RosterSnapshot,
} from "../../types/domain.ts";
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

// Spec 09 — bot de sala (lobby) do Dota 2.
export const matchGameStatusEnum = pgEnum("match_game_status", [
  "SCHEDULED",
  "CREATING_LOBBY",
  "WAITING_PLAYERS",
  "WAITING_PDG",
  "COUNTDOWN",
  "IN_PROGRESS",
  "RESULT_PENDING",
  "FINISHED",
  "CANCELLED",
  "ERROR",
]);

export const matchGameStatsStatusEnum = pgEnum("match_game_stats_status", [
  "NONE",
  "PENDING",
  "OK",
  "PARTIAL",
  "FAILED",
]);

export const matchGameResultSourceEnum = pgEnum("match_game_result_source", [
  "BOT_LOBBY",
  "BOT_WALKOVER",
  "OPENDOTA",
  "STEAM_GC",
  "STEAM_WEB_API",
  "ADMIN_MANUAL",
]);

export const lobbySideEnum = pgEnum("lobby_side", ["RADIANT", "DIRE"]);

export const matchGameScheduleModeEnum = pgEnum("match_game_schedule_mode", [
  "AT_TIME",
  "AFTER_PREVIOUS",
]);

export const botCommandEnum = pgEnum("bot_command", [
  "CANCEL",
  "FORCE_START",
  "REINVITE",
  "FETCH_RESULT",
]);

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
    botLobbyConfig: jsonb("bot_lobby_config")
      .$type<BotLobbyConfig>()
      .notNull()
      .default({}),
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
    scheduledAt: timestamp("scheduled_at", {
      withTimezone: true,
      mode: "date",
    }),
    botEnabled: boolean("bot_enabled").notNull().default(false),
    scheduledBy: text("scheduled_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: bigint("updated_at", { mode: "number" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => [
    index("idx_matches_scheduled_at")
      .on(table.scheduledAt)
      .where(sql`${table.scheduledAt} IS NOT NULL`),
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

// ---------------------------------------------------------------------------
// Spec 09 — Bot de sala do Dota 2
// ---------------------------------------------------------------------------

const tstz = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "date" });

export const matchGames = pgTable(
  "match_games",
  {
    id: text("id").primaryKey(),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    matchId: text("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    gameNumber: integer("game_number").notNull(),
    scheduledAt: tstz("scheduled_at"),
    scheduleMode: matchGameScheduleModeEnum("schedule_mode")
      .notNull()
      .default("AFTER_PREVIOUS"),
    lobbyRequestedAt: tstz("lobby_requested_at"),
    botEnabled: boolean("bot_enabled").notNull().default(true),
    teamALobbySide: lobbySideEnum("team_a_lobby_side")
      .notNull()
      .default("RADIANT"),
    status: matchGameStatusEnum("status").notNull().default("SCHEDULED"),
    statusReason: text("status_reason"),
    botAccountId: text("bot_account_id").references(
      (): AnyPgColumn => botAccounts.id,
    ),
    claimAttempt: integer("claim_attempt").notNull().default(0),
    rosterSnapshot: jsonb("roster_snapshot").$type<RosterSnapshot>(),
    lobbyId: text("lobby_id"),
    lobbyName: text("lobby_name"),
    lobbyPassword: text("lobby_password"),
    lobbyMembers: jsonb("lobby_members").$type<LobbyMemberStatus[]>(),
    pdgTeamAAt: tstz("pdg_team_a_at"),
    pdgTeamBAt: tstz("pdg_team_b_at"),
    countdownEndsAt: tstz("countdown_ends_at"),
    lobbyCreatedAt: tstz("lobby_created_at"),
    walkoverDeadlineAt: tstz("walkover_deadline_at"),
    observationContinuous: boolean("observation_continuous")
      .notNull()
      .default(false),
    observationBrokenReason: text("observation_broken_reason"),
    readyAt: tstz("ready_at"),
    launchedAt: tstz("launched_at"),
    endedAt: tstz("ended_at"),
    noShowAlertedAt: tstz("no_show_alerted_at"),
    dotaMatchId: text("dota_match_id"),
    radiantTeamId: text("radiant_team_id").references(() => teams.id),
    winnerTeamId: text("winner_team_id").references(() => teams.id),
    isWalkover: boolean("is_walkover").notNull().default(false),
    radiantWin: boolean("radiant_win"),
    durationSeconds: integer("duration_seconds"),
    killsTeamA: integer("kills_team_a"),
    killsTeamB: integer("kills_team_b"),
    resultSource: matchGameResultSourceEnum("result_source"),
    lobbyOutcome: integer("lobby_outcome"),
    statsStatus: matchGameStatsStatusEnum("stats_status")
      .notNull()
      .default("NONE"),
    statsAttempts: integer("stats_attempts").notNull().default(0),
    statsNextAttemptAt: tstz("stats_next_attempt_at"),
    statsFetchedAt: tstz("stats_fetched_at"),
    seriesAppliedAt: tstz("series_applied_at"),
    siteSyncPending: boolean("site_sync_pending").notNull().default(false),
    lastErrorCode: text("last_error_code"),
    lastErrorMessage: text("last_error_message"),
    version: integer("version").notNull().default(1),
    createdAt: tstz("created_at").notNull().defaultNow(),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_match_games_match_number").on(
      table.matchId,
      table.gameNumber,
    ),
    uniqueIndex("uq_match_games_dota_match_id")
      .on(table.dotaMatchId)
      .where(sql`${table.dotaMatchId} IS NOT NULL`),
    uniqueIndex("uq_match_games_active_account")
      .on(table.botAccountId)
      .where(
        sql`${table.status} IN ('CREATING_LOBBY', 'WAITING_PLAYERS', 'WAITING_PDG', 'COUNTDOWN', 'IN_PROGRESS')`,
      ),
    index("idx_match_games_claim")
      .on(table.status, table.scheduledAt)
      .where(sql`${table.status} = 'SCHEDULED' AND ${table.botEnabled}`),
    index("idx_match_games_stats").on(
      table.statsStatus,
      table.statsNextAttemptAt,
    ),
    index("idx_match_games_tournament").on(table.tournamentId),
    check("chk_match_games_number", sql`${table.gameNumber} BETWEEN 1 AND 5`),
    check(
      "chk_match_games_first_at_time",
      sql`${table.gameNumber} > 1 OR ${table.scheduleMode} = 'AT_TIME'`,
    ),
    check(
      "chk_match_games_winner_finished",
      sql`${table.status} <> 'FINISHED' OR ${table.winnerTeamId} IS NOT NULL`,
    ),
    check(
      "chk_match_games_walkover",
      sql`${table.isWalkover} = false OR (${table.status} = 'FINISHED' AND ${table.killsTeamA} = 0 AND ${table.killsTeamB} = 0 AND ${table.durationSeconds} IS NULL)`,
    ),
  ],
);

/** Estatísticas por jogador por jogo (Fase 2 — não preenchida no MVP). */
export const matchGamePlayerStats = pgTable(
  "match_game_player_stats",
  {
    id: serial("id").primaryKey(),
    gameId: text("game_id")
      .notNull()
      .references(() => matchGames.id, { onDelete: "cascade" }),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id),
    playerId: text("player_id").references(() => players.id, {
      onDelete: "set null",
    }),
    steamAccountId32: bigint("steam_account_id32", { mode: "number" }),
    isRadiant: boolean("is_radiant").notNull(),
    playerSlot: integer("player_slot").notNull(),
    heroId: integer("hero_id").notNull(),
    kills: integer("kills").notNull(),
    deaths: integer("deaths").notNull(),
    assists: integer("assists").notNull(),
    lastHits: integer("last_hits"),
    denies: integer("denies"),
    goldPerMin: integer("gold_per_min"),
    xpPerMin: integer("xp_per_min"),
    heroDamage: integer("hero_damage"),
    towerDamage: integer("tower_damage"),
    heroHealing: integer("hero_healing"),
    netWorth: integer("net_worth"),
    level: integer("level"),
    items: jsonb("items").$type<number[]>(),
    source: matchGameResultSourceEnum("source").notNull(),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_match_game_player_stats_slot").on(
      table.gameId,
      table.playerSlot,
    ),
    uniqueIndex("uq_match_game_player_stats_player")
      .on(table.gameId, table.playerId)
      .where(sql`${table.playerId} IS NOT NULL`),
    index("idx_match_game_player_stats_tournament").on(table.tournamentId),
  ],
);

/** Pool de contas do bot (MVP: uma linha `main`). Sem credenciais. */
export const botAccounts = pgTable("bot_accounts", {
  id: text("id").primaryKey(),
  steamId64: varchar("steam_id64", { length: 20 }),
  personaName: text("persona_name"),
  isEnabled: boolean("is_enabled").notNull().default(true),
  state: text("state").notNull().default("OFFLINE"),
  currentGameId: text("current_game_id").references(
    (): AnyPgColumn => matchGames.id,
    { onDelete: "set null" },
  ),
  leaseOwner: text("lease_owner"),
  leaseExpiresAt: tstz("lease_expires_at"),
  lastHeartbeatAt: tstz("last_heartbeat_at"),
  botVersion: text("bot_version"),
  updatedAt: tstz("updated_at").notNull().defaultNow(),
});

/** Comandos do admin para o bot (o site insere; o bot consome). */
export const matchGameCommands = pgTable(
  "match_game_commands",
  {
    id: serial("id").primaryKey(),
    gameId: text("game_id")
      .notNull()
      .references(() => matchGames.id, { onDelete: "cascade" }),
    command: botCommandEnum("command").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    requestedBy: text("requested_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: tstz("created_at").notNull().defaultNow(),
    consumedAt: tstz("consumed_at"),
    result: text("result"),
  },
  (table) => [
    index("idx_match_game_commands_pending")
      .on(table.gameId, table.createdAt)
      .where(sql`${table.consumedAt} IS NULL`),
  ],
);

/** Linha do tempo/auditoria do jogo (exibida só ao admin). */
export const matchGameLogs = pgTable(
  "match_game_logs",
  {
    id: serial("id").primaryKey(),
    gameId: text("game_id")
      .notNull()
      .references(() => matchGames.id, { onDelete: "cascade" }),
    level: text("level").notNull(),
    code: text("code").notNull(),
    message: text("message").notNull(),
    steamId64: varchar("steam_id64", { length: 20 }),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_match_game_logs_game_created").on(table.gameId, table.createdAt),
    check(
      "chk_match_game_logs_level",
      sql`${table.level} IN ('INFO', 'WARN', 'ERROR')`,
    ),
  ],
);
