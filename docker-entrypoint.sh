#!/bin/sh
set -e

if [ "${SHOWREEL_AUTO_MIGRATE:-1}" = "1" ]; then
  if [ "${PRISMA_SCHEMA_PATH:-}" = "prisma/schema.postgres.prisma" ]; then
    npx prisma migrate deploy --schema=prisma/schema.postgres.prisma
  else
    npx prisma migrate deploy
  fi
fi

exec npm start
