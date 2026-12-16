-- Tenant isolation for the Fase 2 tables (SEC-AZ-3), same policy as 0001.
-- `channels` is intentionally not under RLS: inbound webhooks must find the channel (and so the
-- workspace) from the provider's phone_number_id before any workspace is known. Every app query
-- on channels filters workspace_id from the session; the token column never leaves the server.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['quick_replies','message_templates','followup_rules','followup_tasks'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid) WITH CHECK (workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;
--> statement-breakpoint
-- At most one open conversation per contact and channel, so concurrent inbound workers
-- cannot create duplicates (upsert target).
CREATE UNIQUE INDEX IF NOT EXISTS conversations_open_uq ON conversations (workspace_id, contact_id, channel) WHERE status = 'open';
