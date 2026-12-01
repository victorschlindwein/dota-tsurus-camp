ALTER TABLE "users" ADD COLUMN "steam_id64" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "steam_persona_name" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "steam_avatar_url" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "dota_rank_tier" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "steam_synced_at" timestamp;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_steam_id64_unique" UNIQUE("steam_id64");