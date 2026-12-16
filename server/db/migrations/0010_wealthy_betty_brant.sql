ALTER TYPE "public"."ai_agent" ADD VALUE 'followup';--> statement-breakpoint
ALTER TABLE "followup_rules" ADD COLUMN "ai_personal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "followup_rules" ADD COLUMN "extra_steps" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "followup_tasks" ADD COLUMN "step" smallint DEFAULT 0 NOT NULL;