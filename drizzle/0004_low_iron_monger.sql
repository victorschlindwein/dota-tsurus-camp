ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "steam_id64" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "steam_persona_name" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "steam_avatar_url" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "dota_rank_tier" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "steam_synced_at" timestamp;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "users" ADD CONSTRAINT "users_steam_id64_unique" UNIQUE("steam_id64");
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
