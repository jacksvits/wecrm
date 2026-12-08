#!/bin/bash
# Expand-contract guard (blue-green): миграции применяются ДО переключения трафика,
# поэтому новая схема должна быть совместима со СТАРОЙ версией кода, которая ещё
# обслуживает пользователей. Блокирует деплой при destructive-операциях в новых
# миграциях: DROP TABLE/COLUMN/INDEX/CONSTRAINT, RENAME, ALTER COLUMN ... TYPE,
# TRUNCATE, DELETE FROM.
#
# Правило expand-contract:
#   релиз N:   код, совместимый И со старой, И с новой схемой + additive-миграции
#   релиз N+1: удаление/переименование старого (когда старой версии уже нет)
#
# Осознанный обход: DEPLOY_FORCE=1 ./deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "${DEPLOY_FORCE:-0}" = "1" ]; then echo "check-migrations: пропуск (DEPLOY_FORCE=1)"; exit 0; fi

BASE=$(git rev-parse -q --verify last-deploy 2>/dev/null || echo "")
if [ -z "$BASE" ]; then echo "check-migrations: метка last-deploy нет — пропуск (создастся после деплоя)"; exit 0; fi

NEW=$(git diff --name-only --diff-filter=A "$BASE"..HEAD -- backend/prisma/migrations/ || true)
if [ -z "$NEW" ]; then echo "check-migrations: новых миграций нет — OK"; exit 0; fi
echo "Новые миграции с last-deploy:"; echo "$NEW"

BAD=$(echo "$NEW" | xargs grep -ilE 'drop[[:space:]]+(table|column|index|constraint)|rename[[:space:]]+(to|column)|alter[[:space:]]+column[^;]*type|truncate|delete[[:space:]]+from' || true)
if [ -n "$BAD" ]; then
  echo "ABORT: destructive-операции в новых миграциях (несовместимы со старой версией кода):"
  echo "$BAD"
  echo "Исправьте по правилу expand-contract или деплойте с DEPLOY_FORCE=1, понимая риск."
  exit 1
fi
echo "check-migrations: OK"
