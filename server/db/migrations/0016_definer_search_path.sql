-- litar L-2: SECURITY DEFINER functions resolve names with pg_temp last and schema-qualified
-- objects, so a caller's temporary objects can never shadow the real ones.
CREATE OR REPLACE FUNCTION refresh_daily_metrics() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_daily_metrics
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION expire_data_exports() RETURNS TABLE (file_key text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH old AS (
    SELECT id, file_key FROM public.data_exports
    WHERE (status = 'ready' AND (expires_at < now() OR downloaded_at IS NOT NULL))
       OR (status IN ('queued', 'running') AND created_at < now() - interval '1 day')
    FOR UPDATE
  ), upd AS (
    UPDATE public.data_exports d SET status = 'expired', file_key = NULL FROM old WHERE d.id = old.id
  )
  SELECT old.file_key FROM old
$$;
