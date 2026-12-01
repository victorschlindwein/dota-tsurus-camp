ALTER TABLE "users" ALTER COLUMN "steam_id64" SET DATA TYPE varchar(20);--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "steam_id64" varchar(20);--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "steam_account_id32" bigint;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "steam_profile_url" text;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "steam_persona_name" text;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "steam_avatar_url" text;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "dota_rank_tier" integer;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "steam_synced_at" timestamp;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "steam_account_id32" bigint;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "steam_profile_url" text;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_players_tournament_steam_id64" ON "players" USING btree ("tournament_id","steam_id64");--> statement-breakpoint
CREATE INDEX "idx_players_steam_id64" ON "players" USING btree ("steam_id64");--> statement-breakpoint
UPDATE "users"
SET
  "steam_account_id32" = COALESCE("steam_account_id32", ("steam_id64"::bigint - 76561197960265728)),
  "steam_profile_url" = COALESCE("steam_profile_url", 'https://steamcommunity.com/profiles/' || "steam_id64")
WHERE "steam_id64" ~ '^[0-9]{17}$'
  AND ("steam_id64"::bigint - 76561197960265728) BETWEEN 1 AND 4294967295
  AND ("steam_account_id32" IS NULL OR "steam_profile_url" IS NULL);--> statement-breakpoint
UPDATE "players" AS p
SET
  "steam_id64" = u."steam_id64",
  "steam_account_id32" = COALESCE(
    u."steam_account_id32",
    CASE
      WHEN u."steam_id64" ~ '^[0-9]{17}$'
        AND (u."steam_id64"::bigint - 76561197960265728) BETWEEN 1 AND 4294967295
      THEN (u."steam_id64"::bigint - 76561197960265728)
      ELSE NULL
    END
  ),
  "steam_profile_url" = COALESCE(
    u."steam_profile_url",
    'https://steamcommunity.com/profiles/' || u."steam_id64"
  ),
  "steam_persona_name" = COALESCE(p."steam_persona_name", u."steam_persona_name"),
  "steam_avatar_url" = COALESCE(p."steam_avatar_url", u."steam_avatar_url"),
  "dota_rank_tier" = COALESCE(p."dota_rank_tier", u."dota_rank_tier"),
  "steam_synced_at" = COALESCE(p."steam_synced_at", u."steam_synced_at")
FROM "users" AS u
WHERE p."user_id" = u."id"
  AND p."steam_id64" IS NULL
  AND u."steam_id64" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "players" AS p2
    WHERE p2."tournament_id" = p."tournament_id"
      AND p2."steam_id64" = u."steam_id64"
      AND p2."id" <> p."id"
  );