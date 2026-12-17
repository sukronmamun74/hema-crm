-- FR-RPT-15: daily metrics per workspace, WIB day and channel, refreshed every 15 minutes.
-- A materialized view has no RLS: every query must filter on workspace_id (done in the API).
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_daily_metrics AS
WITH facts AS (
  SELECT workspace_id, (created_at AT TIME ZONE 'Asia/Jakarta')::date AS day, coalesce(source->>'channel', 'lainnya') AS channel,
         1 AS leads_new, 0 AS leads_won, 0 AS leads_lost, 0::bigint AS revenue_won, 0 AS conversations_new, 0 AS msgs_in, 0 AS msgs_out
  FROM leads WHERE deleted_at IS NULL
  UNION ALL
  SELECT workspace_id, (closed_at AT TIME ZONE 'Asia/Jakarta')::date, coalesce(source->>'channel', 'lainnya'),
         0, CASE WHEN status = 'won' THEN 1 ELSE 0 END, CASE WHEN status = 'lost' THEN 1 ELSE 0 END,
         CASE WHEN status = 'won' THEN coalesce(value_idr, 0) ELSE 0 END, 0, 0, 0
  FROM leads WHERE deleted_at IS NULL AND closed_at IS NOT NULL AND status IN ('won', 'lost')
  UNION ALL
  SELECT workspace_id, (created_at AT TIME ZONE 'Asia/Jakarta')::date, channel::text, 0, 0, 0, 0, 1, 0, 0
  FROM conversations
  UNION ALL
  SELECT m.workspace_id, (m.created_at AT TIME ZONE 'Asia/Jakarta')::date, c.channel::text, 0, 0, 0, 0, 0,
         CASE WHEN m.direction = 'in' THEN 1 ELSE 0 END, CASE WHEN m.direction = 'out' AND NOT m.is_internal_note THEN 1 ELSE 0 END
  FROM messages m JOIN conversations c ON c.id = m.conversation_id
)
SELECT workspace_id, day, channel,
       sum(leads_new)::int AS leads_new, sum(leads_won)::int AS leads_won, sum(leads_lost)::int AS leads_lost,
       sum(revenue_won)::bigint AS revenue_won, sum(conversations_new)::int AS conversations_new,
       sum(msgs_in)::int AS msgs_in, sum(msgs_out)::int AS msgs_out
FROM facts GROUP BY workspace_id, day, channel
WITH DATA;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS mv_daily_metrics_uq ON mv_daily_metrics (workspace_id, day, channel);
--> statement-breakpoint
-- The app role does not own the view, so it refreshes through this owner-run function.
CREATE OR REPLACE FUNCTION refresh_daily_metrics() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  REFRESH MATERIALIZED VIEW CONCURRENTLY mv_daily_metrics
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION refresh_daily_metrics() FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hema_app') THEN
    GRANT SELECT ON mv_daily_metrics TO hema_app;
    GRANT EXECUTE ON FUNCTION refresh_daily_metrics() TO hema_app;
  END IF;
END $$;
