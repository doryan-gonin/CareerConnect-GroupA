-- Main's PostgreSQL deadline schema. Run explicitly via psql -X -v ON_ERROR_STOP=1
-- as the database operator, with the app and reconciler stopped. See postgres.md.
BEGIN;
SET LOCAL ROLE careerconnect_schema_owner;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.job ADD COLUMN IF NOT EXISTS deadline timestamptz;
ALTER TABLE public.savedjob ADD COLUMN IF NOT EXISTS deadline_notified_for timestamptz;
CREATE INDEX IF NOT EXISTS ix_job_deadline ON public.job USING btree (deadline);
ALTER TYPE public.notificationtype ADD VALUE IF NOT EXISTS 'DEADLINE_APPROACHING' BEFORE 'SYSTEM';

-- IF NOT EXISTS handles a retry, not incompatible drift. Fail inside the
-- transaction rather than committing a partially compatible schema.
DO $$
BEGIN
    IF current_database() <> 'careerconnect' OR (
        SELECT count(*) FROM pg_attribute a
        WHERE ((a.attrelid = 'public.job'::regclass AND a.attname = 'deadline') OR
               (a.attrelid = 'public.savedjob'::regclass AND a.attname = 'deadline_notified_for'))
          AND a.atttypid = 'timestamptz'::regtype AND a.atttypmod = -1
          AND NOT a.attnotnull AND NOT a.atthasdef AND NOT a.attisdropped
    ) <> 2 OR NOT EXISTS (
        SELECT FROM pg_index i
        WHERE i.indexrelid = 'public.ix_job_deadline'::regclass
          AND i.indisvalid AND i.indisready
          AND pg_get_indexdef(i.indexrelid) =
              'CREATE INDEX ix_job_deadline ON public.job USING btree (deadline)'
    ) OR (
        SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder) FROM pg_enum e
        WHERE e.enumtypid = 'public.notificationtype'::regtype
    ) IS DISTINCT FROM ARRAY[
        'STATUS_UPDATE', 'INTERVIEW_INVITATION', 'APPLICATION_RECEIVED', 'DEADLINE_APPROACHING', 'SYSTEM'
    ] THEN
        RAISE EXCEPTION 'Unexpected deadline schema; review drift before retrying';
    END IF;
END
$$;

COMMIT;
