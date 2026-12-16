ALTER TABLE "leads" ADD COLUMN "product" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "tags" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
CREATE INDEX "leads_ws_owner_idx" ON "leads" USING btree ("workspace_id","owner_id");