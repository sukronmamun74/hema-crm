ALTER TABLE "contacts" ADD COLUMN "visitor_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_ws_ig_uq" ON "contacts" USING btree ("workspace_id","ig_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_ws_psid_uq" ON "contacts" USING btree ("workspace_id","psid");--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_ws_visitor_uq" ON "contacts" USING btree ("workspace_id","visitor_id");