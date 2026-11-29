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
  printf '%s\n' 'CREATE ROLE careerconnect LOGIN;' '\password careerconnect'
  printf '%s\n' "$CAREERCONNECT_DB_PASSWORD" "$CAREERCONNECT_DB_PASSWORD"
  printf '%s\n' 'CREATE DATABASE careerconnect OWNER careerconnect;' \
    'REVOKE CONNECT ON DATABASE postgres, template1, careerconnect FROM PUBLIC;'
} | psql -X --no-password --quiet --set=ON_ERROR_STOP=1 --username postgres --dbname postgres
