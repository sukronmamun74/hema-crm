-- Tenant isolation for the AI tables (SEC-AZ-3), same policy as 0001/0003.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['kb_articles','ai_runs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid) WITH CHECK (workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;
--> statement-breakpoint
-- KB full-text search (FR-AI-11). The 'simple' config works for Indonesian (no stemmer is
-- shipped for it); title matches rank above body matches.
ALTER TABLE kb_articles ADD COLUMN IF NOT EXISTS search tsvector
  GENERATED ALWAYS AS (setweight(to_tsvector('simple', coalesce(title, '')), 'A') || setweight(to_tsvector('simple', coalesce(body, '')), 'B')) STORED;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS kb_articles_search_idx ON kb_articles USING gin (search);
