#!/usr/bin/env bash
# Invoked by the official image only on a fresh PostgreSQL data volume.
set -euo pipefail
if [[ ! ${POSTGRES_PASSWORD:-} =~ ^[0-9a-f]{64}$ ||
      ! ${CAREERCONNECT_DB_PASSWORD:-} =~ ^[0-9a-f]{64}$ ||
      $POSTGRES_PASSWORD == "$CAREERCONNECT_DB_PASSWORD" ]]; then
  echo 'PostgreSQL requires two different 32-byte hex passwords' >&2
  exit 1
fi

# \password hashes the password client-side. Pass it via stdin, never as an
# argument, SQL literal, or loggable psql variable.
{
  printf '%s\n' 'CREATE ROLE careerconnect LOGIN;' \
    'CREATE ROLE careerconnect_schema_owner NOLOGIN;' '\password careerconnect'
  printf '%s\n' "$CAREERCONNECT_DB_PASSWORD" "$CAREERCONNECT_DB_PASSWORD"
  cat <<'SQL'
CREATE DATABASE careerconnect OWNER postgres;
REVOKE CONNECT ON DATABASE postgres, template1 FROM PUBLIC;
REVOKE ALL ON DATABASE careerconnect FROM PUBLIC;
GRANT CONNECT ON DATABASE careerconnect TO careerconnect;
\connect careerconnect
BEGIN;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO careerconnect_schema_owner;
GRANT USAGE ON SCHEMA public TO careerconnect;
ALTER ROLE careerconnect IN DATABASE careerconnect SET search_path = public;
SET LOCAL ROLE careerconnect_schema_owner;
ALTER DEFAULT PRIVILEGES GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO careerconnect;
ALTER DEFAULT PRIVILEGES GRANT USAGE ON SEQUENCES TO careerconnect;
ALTER DEFAULT PRIVILEGES REVOKE USAGE ON TYPES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES GRANT USAGE ON TYPES TO careerconnect;
COMMIT;
SQL
} | psql -X --no-password --quiet --set=ON_ERROR_STOP=1 --username postgres --dbname postgres
