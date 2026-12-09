CREATE TYPE "public"."bot_command" AS ENUM('CANCEL', 'FORCE_START', 'REINVITE', 'FETCH_RESULT');--> statement-breakpoint
CREATE TYPE "public"."lobby_side" AS ENUM('RADIANT', 'DIRE');--> statement-breakpoint
CREATE TYPE "public"."match_game_result_source" AS ENUM('BOT_LOBBY', 'BOT_WALKOVER', 'OPENDOTA', 'STEAM_GC', 'STEAM_WEB_API', 'ADMIN_MANUAL');--> statement-breakpoint
CREATE TYPE "public"."match_game_schedule_mode" AS ENUM('AT_TIME', 'AFTER_PREVIOUS');--> statement-breakpoint
CREATE TYPE "public"."match_game_stats_status" AS ENUM('NONE', 'PENDING', 'OK', 'PARTIAL', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."match_game_status" AS ENUM('SCHEDULED', 'CREATING_LOBBY', 'WAITING_PLAYERS', 'WAITING_PDG', 'COUNTDOWN', 'IN_PROGRESS', 'RESULT_PENDING', 'FINISHED', 'CANCELLED', 'ERROR');--> statement-breakpoint
CREATE TABLE "bot_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"steam_id64" varchar(20),
	"persona_name" text,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"state" text DEFAULT 'OFFLINE' NOT NULL,
	"current_game_id" text,
	"lease_owner" text,
	"lease_expires_at" timestamp with time zone,
	"last_heartbeat_at" timestamp with time zone,
	"bot_version" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_game_commands" (
	"id" serial PRIMARY KEY NOT NULL,
	"game_id" text NOT NULL,
	"command" "bot_command" NOT NULL,
	"payload" jsonb,
	"requested_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"consumed_at" timestamp with time zone,
	"result" text
);
--> statement-breakpoint
CREATE TABLE "match_game_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"game_id" text NOT NULL,
	"level" text NOT NULL,
	"code" text NOT NULL,
	"message" text NOT NULL,
	"steam_id64" varchar(20),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_match_game_logs_level" CHECK ("match_game_logs"."level" IN ('INFO', 'WARN', 'ERROR'))
);
--> statement-breakpoint
CREATE TABLE "match_game_player_stats" (
	"id" serial PRIMARY KEY NOT NULL,
	"game_id" text NOT NULL,
	"tournament_id" text NOT NULL,
	"team_id" text NOT NULL,
	"player_id" text,
	"steam_account_id32" bigint,
	"is_radiant" boolean NOT NULL,
	"player_slot" integer NOT NULL,
	"hero_id" integer NOT NULL,
	"kills" integer NOT NULL,
	"deaths" integer NOT NULL,
	"assists" integer NOT NULL,
	"last_hits" integer,
	"denies" integer,
	"gold_per_min" integer,
	"xp_per_min" integer,
	"hero_damage" integer,
	"tower_damage" integer,
	"hero_healing" integer,
	"net_worth" integer,
	"level" integer,
	"items" jsonb,
	"source" "match_game_result_source" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_games" (
	"id" text PRIMARY KEY NOT NULL,
	"tournament_id" text NOT NULL,
	"match_id" text NOT NULL,
	"game_number" integer NOT NULL,
	"scheduled_at" timestamp with time zone,
	"schedule_mode" "match_game_schedule_mode" DEFAULT 'AFTER_PREVIOUS' NOT NULL,
	"lobby_requested_at" timestamp with time zone,
	"bot_enabled" boolean DEFAULT true NOT NULL,
	"team_a_lobby_side" "lobby_side" DEFAULT 'RADIANT' NOT NULL,
	"status" "match_game_status" DEFAULT 'SCHEDULED' NOT NULL,
	"status_reason" text,
	"bot_account_id" text,
	"claim_attempt" integer DEFAULT 0 NOT NULL,
	"roster_snapshot" jsonb,
	"lobby_id" text,
	"lobby_name" text,
	"lobby_password" text,
	"lobby_members" jsonb,
	"pdg_team_a_at" timestamp with time zone,
	"pdg_team_b_at" timestamp with time zone,
	"countdown_ends_at" timestamp with time zone,
	"lobby_created_at" timestamp with time zone,
	"walkover_deadline_at" timestamp with time zone,
	"observation_continuous" boolean DEFAULT false NOT NULL,
	"observation_broken_reason" text,
	"ready_at" timestamp with time zone,
	"launched_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"no_show_alerted_at" timestamp with time zone,
	"dota_match_id" text,
	"radiant_team_id" text,
	"winner_team_id" text,
	"is_walkover" boolean DEFAULT false NOT NULL,
	"radiant_win" boolean,
	"duration_seconds" integer,
	"kills_team_a" integer,
	"kills_team_b" integer,
	"result_source" "match_game_result_source",
	"lobby_outcome" integer,
	"stats_status" "match_game_stats_status" DEFAULT 'NONE' NOT NULL,
	"stats_attempts" integer DEFAULT 0 NOT NULL,
	"stats_next_attempt_at" timestamp with time zone,
	"stats_fetched_at" timestamp with time zone,
	"series_applied_at" timestamp with time zone,
	"site_sync_pending" boolean DEFAULT false NOT NULL,
	"last_error_code" text,
	"last_error_message" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_match_games_number" CHECK ("match_games"."game_number" BETWEEN 1 AND 5),
	CONSTRAINT "chk_match_games_first_at_time" CHECK ("match_games"."game_number" > 1 OR "match_games"."schedule_mode" = 'AT_TIME'),
	CONSTRAINT "chk_match_games_winner_finished" CHECK ("match_games"."status" <> 'FINISHED' OR "match_games"."winner_team_id" IS NOT NULL),
	CONSTRAINT "chk_match_games_walkover" CHECK ("match_games"."is_walkover" = false OR ("match_games"."status" = 'FINISHED' AND "match_games"."kills_team_a" = 0 AND "match_games"."kills_team_b" = 0 AND "match_games"."duration_seconds" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "scheduled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "bot_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "scheduled_by" text;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "updated_at" bigint;--> statement-breakpoint
ALTER TABLE "tournaments" ADD COLUMN "bot_lobby_config" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "bot_accounts" ADD CONSTRAINT "bot_accounts_current_game_id_match_games_id_fk" FOREIGN KEY ("current_game_id") REFERENCES "public"."match_games"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_game_commands" ADD CONSTRAINT "match_game_commands_game_id_match_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."match_games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_game_commands" ADD CONSTRAINT "match_game_commands_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_game_logs" ADD CONSTRAINT "match_game_logs_game_id_match_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."match_games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_game_player_stats" ADD CONSTRAINT "match_game_player_stats_game_id_match_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."match_games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_game_player_stats" ADD CONSTRAINT "match_game_player_stats_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_game_player_stats" ADD CONSTRAINT "match_game_player_stats_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_game_player_stats" ADD CONSTRAINT "match_game_player_stats_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_games" ADD CONSTRAINT "match_games_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_games" ADD CONSTRAINT "match_games_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_games" ADD CONSTRAINT "match_games_bot_account_id_bot_accounts_id_fk" FOREIGN KEY ("bot_account_id") REFERENCES "public"."bot_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_games" ADD CONSTRAINT "match_games_radiant_team_id_teams_id_fk" FOREIGN KEY ("radiant_team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_games" ADD CONSTRAINT "match_games_winner_team_id_teams_id_fk" FOREIGN KEY ("winner_team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_match_game_commands_pending" ON "match_game_commands" USING btree ("game_id","created_at") WHERE "match_game_commands"."consumed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_match_game_logs_game_created" ON "match_game_logs" USING btree ("game_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_match_game_player_stats_slot" ON "match_game_player_stats" USING btree ("game_id","player_slot");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_match_game_player_stats_player" ON "match_game_player_stats" USING btree ("game_id","player_id") WHERE "match_game_player_stats"."player_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_match_game_player_stats_tournament" ON "match_game_player_stats" USING btree ("tournament_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_match_games_match_number" ON "match_games" USING btree ("match_id","game_number");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_match_games_dota_match_id" ON "match_games" USING btree ("dota_match_id") WHERE "match_games"."dota_match_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_match_games_active_account" ON "match_games" USING btree ("bot_account_id") WHERE "match_games"."status" IN ('CREATING_LOBBY', 'WAITING_PLAYERS', 'WAITING_PDG', 'COUNTDOWN', 'IN_PROGRESS');--> statement-breakpoint
CREATE INDEX "idx_match_games_claim" ON "match_games" USING btree ("status","scheduled_at") WHERE "match_games"."status" = 'SCHEDULED' AND "match_games"."bot_enabled";--> statement-breakpoint
CREATE INDEX "idx_match_games_stats" ON "match_games" USING btree ("stats_status","stats_next_attempt_at");--> statement-breakpoint
CREATE INDEX "idx_match_games_tournament" ON "match_games" USING btree ("tournament_id");--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_scheduled_by_users_id_fk" FOREIGN KEY ("scheduled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_matches_scheduled_at" ON "matches" USING btree ("scheduled_at") WHERE "matches"."scheduled_at" IS NOT NULL;--> statement-breakpoint
-- Spec 09 §3.3 — fonte única de Steam efetiva para o bot (espelha
-- resolveEffectivePlayerSteamFields: prioridade players, fallback users).
-- SQL manual: a view não é gerenciada pelo drizzle-kit (fora do snapshot).
CREATE OR REPLACE VIEW "bot_player_steam" AS
SELECT
  p."id" AS "player_id",
  p."tournament_id",
  p."team_id",
  p."nickname",
  p."is_captain",
  COALESCE(p."steam_id64", u."steam_id64") AS "steam_id64",
  COALESCE(
    p."steam_account_id32",
    u."steam_account_id32",
    CASE
      WHEN COALESCE(p."steam_id64", u."steam_id64") ~ '^[0-9]{17}$'
      THEN (COALESCE(p."steam_id64", u."steam_id64")::numeric - 76561197960265728)::bigint
    END
  ) AS "steam_account_id32"
FROM "players" AS p
LEFT JOIN "users" AS u ON u."id" = p."user_id";--> statement-breakpoint
-- Spec 09 §5.1 — linha da conta do bot (sem credenciais). Ausência = erro fatal no bot.
INSERT INTO "bot_accounts" ("id") VALUES ('main') ON CONFLICT ("id") DO NOTHING;
