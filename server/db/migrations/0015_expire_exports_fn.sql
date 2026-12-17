-- Hourly cleanup across workspaces (the worker has no workspace context, and RLS would hide
-- the rows). Marks ready exports past their hour, and stale queued/running ones, as expired
-- and returns the file keys so the worker can delete the files.
CREATE OR REPLACE FUNCTION expire_data_exports() RETURNS TABLE (file_key text)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH old AS (
    SELECT id, file_key FROM data_exports
    WHERE (status = 'ready' AND (expires_at < now() OR downloaded_at IS NOT NULL))
       OR (status IN ('queued', 'running') AND created_at < now() - interval '1 day')
    FOR UPDATE
  ), upd AS (
    UPDATE data_exports d SET status = 'expired', file_key = NULL FROM old WHERE d.id = old.id
  )
  SELECT old.file_key FROM old
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION expire_data_exports() FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hema_app') THEN
    GRANT EXECUTE ON FUNCTION expire_data_exports() TO hema_app;
  END IF;
END $$;
