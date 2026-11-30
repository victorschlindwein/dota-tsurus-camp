CREATE TYPE "public"."bracket_slot_side" AS ENUM('A', 'B');--> statement-breakpoint
CREATE TYPE "public"."draft_session_state" AS ENUM('PENDING', 'ACTIVE', 'PAUSED', 'COMPLETED');--> statement-breakpoint
CREATE TYPE "public"."match_stage" AS ENUM('GROUP_STAGE', 'UPPER_BRACKET', 'LOWER_BRACKET', 'GRAND_FINAL');--> statement-breakpoint
CREATE TYPE "public"."match_status" AS ENUM('PENDING', 'READY', 'LIVE', 'FINISHED');--> statement-breakpoint
CREATE TYPE "public"."pick_source" AS ENUM('CAPTAIN', 'AUTO_TIMEOUT', 'ADMIN_OVERRIDE');--> statement-breakpoint
CREATE TYPE "public"."player_status" AS ENUM('AVAILABLE', 'DRAFTED');--> statement-breakpoint
CREATE TYPE "public"."tournament_status" AS ENUM('DRAFT_PENDING', 'DRAFT_ACTIVE', 'GROUP_STAGE', 'PLAYOFFS', 'FINISHED');--> statement-breakpoint
CREATE TYPE "public"."tournament_structure" AS ENUM('ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('ADMIN', 'CAPTAIN', 'MEMBER');--> statement-breakpoint
CREATE TABLE "draft_picks" (
	"id" text PRIMARY KEY NOT NULL,
	"draft_session_id" text NOT NULL,
	"tournament_id" text NOT NULL,
	"pick_index" integer NOT NULL,
	"round_number" integer NOT NULL,
	"pick_in_round" integer NOT NULL,
	"team_id" text NOT NULL,
	"player_id" text NOT NULL,
	"pick_source" "pick_source" NOT NULL,
	"picked_at" bigint NOT NULL,
	CONSTRAINT "chk_draft_picks_round_number" CHECK ("draft_picks"."round_number" >= 1 AND "draft_picks"."round_number" <= 4)
);
--> statement-breakpoint
CREATE TABLE "draft_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"tournament_id" text NOT NULL,
	"state" "draft_session_state" DEFAULT 'PENDING' NOT NULL,
	"total_teams" integer NOT NULL,
	"total_rounds" integer DEFAULT 4 NOT NULL,
	"current_pick_index" integer DEFAULT 0 NOT NULL,
	"current_round" integer DEFAULT 1 NOT NULL,
	"current_team_id" text,
	"turn_started_at" bigint,
	"turn_ends_at" bigint,
	"paused_remaining_ms" integer,
	"event_seq" integer DEFAULT 0 NOT NULL,
	"qstash_schedule_message_id" text,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "draft_sessions_tournament_id_unique" UNIQUE("tournament_id"),
	CONSTRAINT "chk_draft_sessions_total_teams" CHECK ("draft_sessions"."total_teams" >= 4)
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"id" text PRIMARY KEY NOT NULL,
	"tournament_id" text NOT NULL,
	"stage" "match_stage" NOT NULL,
	"bracket_slot" text,
	"round_number" integer NOT NULL,
	"match_order" integer NOT NULL,
	"best_of" integer DEFAULT 1 NOT NULL,
	"team_a_id" text,
	"team_b_id" text,
	"score_team_a" integer DEFAULT 0 NOT NULL,
	"score_team_b" integer DEFAULT 0 NOT NULL,
	"kills_team_a" integer DEFAULT 0 NOT NULL,
	"kills_team_b" integer DEFAULT 0 NOT NULL,
	"is_walkover" boolean DEFAULT false NOT NULL,
	"winner_team_id" text,
	"loser_team_id" text,
	"status" "match_status" DEFAULT 'PENDING' NOT NULL,
	"next_winner_match_id" text,
	"next_winner_slot" "bracket_slot_side",
	"next_loser_match_id" text,
	"next_loser_slot" "bracket_slot_side",
	"finished_at" bigint,
	"created_at" bigint NOT NULL,
	CONSTRAINT "chk_matches_best_of" CHECK ("matches"."best_of" IN (1, 2, 3, 5)),
	CONSTRAINT "chk_matches_distinct_teams" CHECK ("matches"."team_a_id" IS NULL OR "matches"."team_b_id" IS NULL OR "matches"."team_a_id" != "matches"."team_b_id"),
	CONSTRAINT "chk_matches_walkover_kills_zero" CHECK ("matches"."is_walkover" = false OR ("matches"."kills_team_a" = 0 AND "matches"."kills_team_b" = 0))
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" text PRIMARY KEY NOT NULL,
	"tournament_id" text NOT NULL,
	"user_id" text,
	"nickname" text NOT NULL,
	"mmr" integer,
	"rank_label" text,
	"roles" jsonb NOT NULL,
	"status" "player_status" DEFAULT 'AVAILABLE' NOT NULL,
	"team_id" text,
	"is_captain" boolean DEFAULT false NOT NULL,
	"draft_slot" integer,
	"created_at" bigint NOT NULL,
	CONSTRAINT "chk_players_mmr" CHECK ("players"."mmr" IS NULL OR "players"."mmr" >= 0),
	CONSTRAINT "chk_players_roles" CHECK (jsonb_typeof("players"."roles") = 'array' AND jsonb_array_length("players"."roles") BETWEEN 1 AND 5),
	CONSTRAINT "chk_players_draft_slot" CHECK ("players"."draft_slot" IS NULL OR ("players"."draft_slot" BETWEEN 1 AND 5))
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "teams" (
	"id" text PRIMARY KEY NOT NULL,
	"tournament_id" text NOT NULL,
	"name" text NOT NULL,
	"tag" text NOT NULL,
	"draft_order" integer,
	"captain_player_id" text,
	"captain_user_id" text,
	"captain_token_hash" text,
	"seed" integer,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tournament_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"tournament_id" text NOT NULL,
	"seq" integer NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tournaments" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"status" "tournament_status" DEFAULT 'DRAFT_PENDING' NOT NULL,
	"structure" "tournament_structure" DEFAULT 'ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM' NOT NULL,
	"draft_pick_seconds" integer DEFAULT 60 NOT NULL,
	"group_best_of" integer DEFAULT 1 NOT NULL,
	"playoff_best_of" integer DEFAULT 3 NOT NULL,
	"grand_final_best_of" integer DEFAULT 3 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "tournaments_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_tournaments_draft_pick_seconds" CHECK ("tournaments"."draft_pick_seconds" >= 5),
	CONSTRAINT "chk_tournaments_group_best_of" CHECK ("tournaments"."group_best_of" IN (1, 2, 3)),
	CONSTRAINT "chk_tournaments_playoff_best_of" CHECK ("tournaments"."playoff_best_of" IN (1, 3, 5)),
	CONSTRAINT "chk_tournaments_grand_final_best_of" CHECK ("tournaments"."grand_final_best_of" IN (1, 3, 5))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "user_role" DEFAULT 'MEMBER' NOT NULL,
	"display_name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
ALTER TABLE "draft_picks" ADD CONSTRAINT "draft_picks_draft_session_id_draft_sessions_id_fk" FOREIGN KEY ("draft_session_id") REFERENCES "public"."draft_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft_picks" ADD CONSTRAINT "draft_picks_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft_picks" ADD CONSTRAINT "draft_picks_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft_picks" ADD CONSTRAINT "draft_picks_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft_sessions" ADD CONSTRAINT "draft_sessions_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft_sessions" ADD CONSTRAINT "draft_sessions_current_team_id_teams_id_fk" FOREIGN KEY ("current_team_id") REFERENCES "public"."teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_team_a_id_teams_id_fk" FOREIGN KEY ("team_a_id") REFERENCES "public"."teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_team_b_id_teams_id_fk" FOREIGN KEY ("team_b_id") REFERENCES "public"."teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_winner_team_id_teams_id_fk" FOREIGN KEY ("winner_team_id") REFERENCES "public"."teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_loser_team_id_teams_id_fk" FOREIGN KEY ("loser_team_id") REFERENCES "public"."teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_captain_user_id_users_id_fk" FOREIGN KEY ("captain_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_events" ADD CONSTRAINT "tournament_events_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_draft_picks_session_index" ON "draft_picks" USING btree ("draft_session_id","pick_index");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_draft_picks_tournament_player" ON "draft_picks" USING btree ("tournament_id","player_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_matches_tournament_slot" ON "matches" USING btree ("tournament_id","bracket_slot");--> statement-breakpoint
CREATE INDEX "idx_matches_tournament_stage" ON "matches" USING btree ("tournament_id","stage","round_number","match_order");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_players_tournament_nickname" ON "players" USING btree ("tournament_id","nickname");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_players_team_slot" ON "players" USING btree ("team_id","draft_slot");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_players_tournament_user" ON "players" USING btree ("tournament_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_players_pool" ON "players" USING btree ("tournament_id","status");--> statement-breakpoint
CREATE INDEX "idx_sessions_user_id" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_sessions_expires_at" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_teams_tournament_name" ON "teams" USING btree ("tournament_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_teams_tournament_tag" ON "teams" USING btree ("tournament_id","tag");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_teams_tournament_draft_order" ON "teams" USING btree ("tournament_id","draft_order");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_teams_tournament_captain" ON "teams" USING btree ("tournament_id","captain_player_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_teams_tournament_captain_user" ON "teams" USING btree ("tournament_id","captain_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_tournament_events_seq" ON "tournament_events" USING btree ("tournament_id","seq");