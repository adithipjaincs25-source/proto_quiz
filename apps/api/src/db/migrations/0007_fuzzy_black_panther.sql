ALTER TABLE "missions" ADD COLUMN "live_board_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN "writeup_public" boolean DEFAULT false NOT NULL;