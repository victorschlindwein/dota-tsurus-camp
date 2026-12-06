CREATE TABLE "draft_chat_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"tournament_id" text NOT NULL,
	"user_id" text NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "chk_draft_chat_content_len" CHECK (char_length("draft_chat_messages"."content") BETWEEN 1 AND 280)
);
--> statement-breakpoint
ALTER TABLE "draft_chat_messages" ADD CONSTRAINT "draft_chat_messages_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft_chat_messages" ADD CONSTRAINT "draft_chat_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_draft_chat_tournament_created" ON "draft_chat_messages" USING btree ("tournament_id","created_at","id");