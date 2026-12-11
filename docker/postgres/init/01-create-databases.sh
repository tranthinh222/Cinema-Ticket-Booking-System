#!/bin/sh
# Runs once, when the PostgreSQL data volume is first initialized.
# Creates one database per service (no cross-service foreign keys):
#   cinema_api           core service: auth, cinemas, movies, showtimes, bookings
#   cinema_payment       mock payment service
#   cinema_notification  notification service
set -eu

for db in ${POSTGRES_MULTIPLE_DATABASES:-cinema_api cinema_payment cinema_notification}; do
  echo "Creating database '$db'"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<-EOSQL
	SELECT 'CREATE DATABASE "$db"'
	WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '$db')\gexec
	\connect "$db"
	CREATE EXTENSION IF NOT EXISTS citext;
	CREATE EXTENSION IF NOT EXISTS btree_gist;
EOSQL
done
