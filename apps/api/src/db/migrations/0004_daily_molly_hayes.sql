ALTER TABLE "missions" ADD COLUMN "paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN "total_paused_seconds" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN "ever_went_live" boolean DEFAULT false NOT NULL;