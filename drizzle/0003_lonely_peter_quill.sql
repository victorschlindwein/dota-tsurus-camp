CREATE TABLE "draft_simulation_picks" (
	"id" serial PRIMARY KEY NOT NULL,
	"simulation_id" integer NOT NULL,
	"pick_order" integer NOT NULL,
	"team_id" text NOT NULL,
	"player_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "draft_simulations" (
	"id" serial PRIMARY KEY NOT NULL,
	"tournament_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "draft_simulation_picks" ADD CONSTRAINT "draft_simulation_picks_simulation_id_draft_simulations_id_fk" FOREIGN KEY ("simulation_id") REFERENCES "public"."draft_simulations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft_simulation_picks" ADD CONSTRAINT "draft_simulation_picks_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft_simulation_picks" ADD CONSTRAINT "draft_simulation_picks_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft_simulations" ADD CONSTRAINT "draft_simulations_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft_simulations" ADD CONSTRAINT "draft_simulations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_draft_simulation_picks_sim_order" ON "draft_simulation_picks" USING btree ("simulation_id","pick_order");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_draft_simulation_picks_sim_player" ON "draft_simulation_picks" USING btree ("simulation_id","player_id");--> statement-breakpoint
CREATE INDEX "idx_draft_simulation_picks_sim" ON "draft_simulation_picks" USING btree ("simulation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_draft_simulations_tournament_user" ON "draft_simulations" USING btree ("tournament_id","user_id");