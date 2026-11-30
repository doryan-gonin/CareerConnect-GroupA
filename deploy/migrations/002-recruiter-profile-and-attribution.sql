-- Beta PostgreSQL upgrade for recruiter profile fields and application status attribution.
-- Derived from the reviewed main migration in #296. Use only the beta runbook in postgres.md.
BEGIN;
SET LOCAL ROLE careerconnect_schema_owner;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.profile ADD COLUMN IF NOT EXISTS company_name varchar;
ALTER TABLE public.profile ADD COLUMN IF NOT EXISTS job_title varchar;
ALTER TABLE public.profile ADD COLUMN IF NOT EXISTS location varchar;
ALTER TABLE public.profile ADD COLUMN IF NOT EXISTS bio varchar;
ALTER TABLE public.application ADD COLUMN IF NOT EXISTS updated_by_id integer REFERENCES public."user"(id);
ALTER TABLE public.application ADD COLUMN IF NOT EXISTS attributed_at timestamptz;
CREATE INDEX IF NOT EXISTS ix_application_updated_by_id ON public.application USING btree (updated_by_id);

-- IF NOT EXISTS handles a retry, not incompatible drift. Fail inside the
-- transaction rather than committing a partially compatible schema.
DO $$
BEGIN
    IF current_database() <> 'careerconnect' OR (
        SELECT count(*) FROM pg_attribute a
        WHERE a.attrelid = 'public.profile'::regclass
          AND a.attname IN ('company_name', 'job_title', 'location', 'bio')
          AND a.atttypid = 'varchar'::regtype AND a.atttypmod = -1
          AND NOT a.attnotnull AND NOT a.atthasdef AND NOT a.attisdropped
    ) <> 4 OR (
        SELECT count(*) FROM pg_attribute a
        WHERE a.attrelid = 'public.application'::regclass
          AND ((a.attname = 'updated_by_id' AND a.atttypid = 'int4'::regtype)
            OR (a.attname = 'attributed_at' AND a.atttypid = 'timestamptz'::regtype AND a.atttypmod = -1))
          AND NOT a.attnotnull AND NOT a.atthasdef AND NOT a.attisdropped
    ) <> 2 OR NOT EXISTS (
        SELECT FROM pg_index i
        WHERE i.indexrelid = 'public.ix_application_updated_by_id'::regclass
          AND i.indisvalid AND i.indisready AND i.indislive
          AND pg_get_indexdef(i.indexrelid) =
              'CREATE INDEX ix_application_updated_by_id ON public.application USING btree (updated_by_id)'
    ) OR NOT EXISTS (
        SELECT FROM pg_constraint c
        WHERE c.conrelid = 'public.application'::regclass
          AND c.contype = 'f'
          AND c.confrelid = 'public."user"'::regclass
          AND c.convalidated AND c.conenforced AND NOT c.condeferrable
          AND c.confupdtype = 'a' AND c.confdeltype = 'a' AND c.confmatchtype = 's'
          AND c.confkey = ARRAY[(
              SELECT a.attnum FROM pg_attribute a
              WHERE a.attrelid = 'public."user"'::regclass
                AND a.attname = 'id' AND NOT a.attisdropped
          )]
          AND c.conkey = ARRAY[(
              SELECT a.attnum FROM pg_attribute a
              WHERE a.attrelid = 'public.application'::regclass
                AND a.attname = 'updated_by_id' AND NOT a.attisdropped
          )]
          AND 4 = (
              SELECT count(DISTINCT p.proname) FROM pg_trigger t
              JOIN pg_proc p ON p.oid = t.tgfoid AND p.pronamespace = 'pg_catalog'::regnamespace
              WHERE t.tgconstraint = c.oid AND t.tgisinternal AND NOT t.tgdeferrable
                AND t.tgenabled IN ('O', 'A')
                AND ((t.tgrelid = c.conrelid AND t.tgconstrrelid = c.confrelid AND (
                    (t.tgtype = 5 AND p.proname = 'RI_FKey_check_ins') OR
                    (t.tgtype = 17 AND p.proname = 'RI_FKey_check_upd')
                )) OR (t.tgrelid = c.confrelid AND t.tgconstrrelid = c.conrelid AND (
                    (t.tgtype = 9 AND p.proname = 'RI_FKey_noaction_del') OR
                    (t.tgtype = 17 AND p.proname = 'RI_FKey_noaction_upd')
                )))
          )
    ) THEN
        RAISE EXCEPTION 'Unexpected recruiter profile / attribution schema; review drift before retrying';
    END IF;
END
$$;

COMMIT;
