-- Operator-only compatibility step before starting a pre-deadline image.
-- Stop all writers and take an approved backup first; see postgres.md.
-- The additive schema, job state, delivery markers and notification rows stay.
BEGIN;
SET LOCAL ROLE careerconnect_schema_owner;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

UPDATE public.notification
SET notification_type = 'SYSTEM'
WHERE notification_type = 'DEADLINE_APPROACHING';

COMMIT;
