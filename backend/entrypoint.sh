#!/bin/sh
set -e

# Сеть до binaries.prisma.sh периодически обрывает именно запросы .sha256.
# Не блокируем запуск backend из-за недоступного необязательного checksum-файла.
export PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1

echo "[Entrypoint] Clearing Prisma Client cache..."
rm -rf node_modules/.prisma/client

echo "[Entrypoint] Applying database migrations..."
npx prisma migrate deploy

echo "[Entrypoint] Generating Prisma Client..."
npx prisma generate

echo "[Entrypoint] Starting server on port 4000..."
exec npx tsx src/index.ts
