-- Row Level Security: second line of defence for tenant isolation (security.md SEC-AZ-3).
-- The app connects as hema_app (not the table owner), so these policies always apply to it.
-- The app sets app.workspace_id per transaction via withWorkspace(); without it no rows match.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['contacts','conversations','messages','pipelines','stages','leads','activities'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid) WITH CHECK (workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;
--> statement-breakpoint
-- Audit log is append-only for the application role (security.md §11).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hema_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM hema_app;
  END IF;
END $$;
