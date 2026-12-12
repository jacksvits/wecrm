#!/bin/bash
# WeCRM zero-downtime deploy (blue-green)
#
# blue  = проект wecrm        (docker-compose.yml)        FE 127.0.0.1:3000 / BE 127.0.0.1:4000
# green = проект wecrm-green  (docker-compose.green.yml)  FE 127.0.0.1:3002 / BE 127.0.0.1:4002
#
# Активная пара переключается перезаписью /etc/nginx/conf.d/wecrm-upstreams.conf
# и graceful reload nginx — простоя нет. Старая пара остаётся остановленной
# для мгновенного отката (rollback.sh).
#
# Порядок: бэкап БД → expand-contract guard → код → сборка target → standby-старт
# (миграции применяются, фоновые циклы выключены) → healthcheck → переключение
# nginx → активация target → grace → остановка старой пары → email-worker.
set -euo pipefail

echo "=== WeCRM Zero-Downtime Deploy (blue-green) ==="

PROJECT_DIR=""
for dir in /var/www/wecrm /opt/wecrm ~/wecrm /home/crm/wecrm; do
  [ -d "$dir/.git" ] && PROJECT_DIR="$dir" && break
done
[ -z "$PROJECT_DIR" ] && { echo "ERROR: project dir not found"; exit 1; }
cd "$PROJECT_DIR"
echo "Project directory: $PROJECT_DIR"

ACTIVE=$(cat .active-pair 2>/dev/null || echo blue)
[ "$ACTIVE" = "blue" ] && TARGET=green || TARGET=blue
echo "Active pair: $ACTIVE -> deploy target: $TARGET"

if [ "$TARGET" = "green" ]; then
  T_CMD="docker compose -p wecrm-green -f docker-compose.green.yml"
  T_BE_PORT=4002; T_FE_PORT=3002; T_IMG=wecrm-backend:green
else
  T_CMD="docker compose -p wecrm -f docker-compose.yml --profile blue"
  T_BE_PORT=4000; T_FE_PORT=3000; T_IMG=wecrm-backend:latest
fi
if [ "$ACTIVE" = "green" ]; then
  A_CMD="docker compose -p wecrm-green -f docker-compose.green.yml"
  A_BE_PORT=4002; A_FE_PORT=3002
else
  A_CMD="docker compose -p wecrm -f docker-compose.yml --profile blue"
  A_BE_PORT=4000; A_FE_PORT=3000
fi

SUDO="sudo -S"
echo '16Fhuevtyn_' | $SUDO -v 2>/dev/null || true

# --- 0. Общая сеть blue-green (db/vpn/hikvision/old-site-db из main-проекта) ---
docker network inspect wecrm-shared >/dev/null 2>&1 || docker network create wecrm-shared

# --- 1. Бэкап всех БД на NFS (до любого изменения кода/схемы) ---
echo "Pre-deploy backup of all databases..."
[ -x ./backup.sh ] && { ./backup.sh download || echo 'WARNING: backup failed, deploy continues'; }
echo "Backing up uploads to NFS..."
rsync -a --delete --exclude='backup/' /mnt/nfs/wecrm-uploads/ /mnt/nfs/wecrm-uploads/backup/download/uploads-latest/ || echo 'WARNING: uploads backup failed, deploy continues'

# --- 2. Expand-contract guard: destructive-миграции блокируют деплой ---
if [ -x ./scripts/check-migrations.sh ]; then
  ./scripts/check-migrations.sh || { echo "ABORT: исправьте миграции (expand-contract) или запустите с DEPLOY_FORCE=1"; exit 1; }
fi

# --- 3. Код ---
echo "Pulling latest code..."
git fetch origin master
git reset --hard origin/master

echo "Cleaning host node_modules..."
rm -rf backend/node_modules frontend/node_modules || true

# --- 4. Сборка и standby-старт target-пары (миграции применятся, циклы выключены) ---
echo "Building $TARGET pair..."
$T_CMD build backend frontend
echo "Starting $TARGET in standby mode (STANDBY_MODE=1)..."
TARGET_STANDBY=1 $T_CMD up -d backend frontend

# --- 5. Ждём healthcheck бэкенда и фронтенда ---
echo "Waiting for $TARGET backend to become healthy..."
for i in $(seq 1 90); do
  if curl -fsS "http://127.0.0.1:$T_BE_PORT/api/health" >/dev/null 2>&1; then echo "Backend healthy"; break; fi
  if [ "$i" = "90" ]; then echo "ERROR: $TARGET backend not healthy — traffic NOT switched, $ACTIVE работает"; exit 1; fi
  sleep 2
done
# Frontend стартует не мгновенно: entrypoint копирует dist в общий том fe-dist (до ~1 мин)
echo "Waiting for $TARGET frontend..."
for i in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:$T_FE_PORT/" >/dev/null 2>&1; then echo "Frontend responding"; break; fi
  if [ "$i" = "60" ]; then echo "ERROR: frontend $TARGET not responding — abort (traffic NOT switched)"; exit 1; fi
  sleep 2
done

# --- 6. Переключение трафика: upstreams + graceful reload ---
echo "Switching traffic to $TARGET..."
printf 'upstream wecrm_backend { server 127.0.0.1:%s; }\nupstream wecrm_frontend { server 127.0.0.1:%s; }\n' "$T_BE_PORT" "$T_FE_PORT" > /tmp/wecrm-upstreams.conf
echo '16Fhuevtyn_' | $SUDO cp /tmp/wecrm-upstreams.conf /etc/nginx/conf.d/wecrm-upstreams.conf
echo '16Fhuevtyn_' | $SUDO nginx -t
echo '16Fhuevtyn_' | $SUDO systemctl reload nginx

# --- 6.5. Самопроверка: прод должен отвечать через nginx на НОВОЙ паре ---
# Если проверка не проходит — автоматический откат на предыдущую пару.
switch_back() {
  echo "Откат: возвращаю трафик на $ACTIVE (127.0.0.1:$A_BE_PORT/$A_FE_PORT)"
  printf 'upstream wecrm_backend { server 127.0.0.1:%s; }
upstream wecrm_frontend { server 127.0.0.1:%s; }
' "$A_BE_PORT" "$A_FE_PORT" > /tmp/wecrm-upstreams.conf
  echo '16Fhuevtyn_' | $SUDO cp /tmp/wecrm-upstreams.conf /etc/nginx/conf.d/wecrm-upstreams.conf
  echo '16Fhuevtyn_' | $SUDO nginx -t && echo '16Fhuevtyn_' | $SUDO systemctl reload nginx
  # target переводим в standby и гасим — чтобы циклы не дублировались с активной парой
  TARGET_STANDBY=1 $T_CMD up -d backend >/dev/null 2>&1 || true
  $T_CMD stop backend frontend || true
  echo "=== ABORT: deploy откачен, active=$ACTIVE ==="
  exit 1
}
check_prod() {
  # инцидент 2026-12-11: статика 502 на мёртвом порту не замечалась health-check'ем —
  # проверяем и ассет из index.html. Порт :80 отдаёт 301 → https,
  # поэтому проверяем напрямую https через HAProxy (127.0.0.1:443, --resolve).
  curl -fsSk -m 10 --resolve welans.cc:443:127.0.0.1 https://welans.cc/api/health 2>/dev/null | grep -q '"status":"ok"' \
    && curl -fsSk -m 10 -o /dev/null --resolve welans.cc:443:127.0.0.1 https://welans.cc/ 2>/dev/null \
    && ASSET=$(curl -fsSk -m 10 --resolve welans.cc:443:127.0.0.1 https://welans.cc/ | grep -oE '/assets/[^"]+\.(js|css)' | head -1) \
    && [ -n "$ASSET" ] \
    && curl -fsSk -m 10 -o /dev/null --resolve welans.cc:443:127.0.0.1 "https://welans.cc$ASSET" 2>/dev/null
}
echo "Post-switch smoke check via nginx (10 попыток x 3s)..."
OK=0
for i in $(seq 1 10); do
  if check_prod; then OK=1; break; fi
  sleep 3
done
if [ "$OK" != "1" ]; then
  echo "ERROR: $TARGET не прошёл проверку через nginx — автоматический откат"
  switch_back
fi
echo "Smoke check OK: prod отвечает на $TARGET"

# --- 7. Активация target (включаем фоновые циклы) ---
echo "Activating $TARGET (background loops on)..."
TARGET_STANDBY=0 $T_CMD up -d backend
for i in $(seq 1 90); do
  # health — живость процесса; /api/auth/me = 401 — реально поднялись маршруты (не standby)
  if curl -fsS "http://127.0.0.1:$T_BE_PORT/api/health" >/dev/null 2>&1 \
    && [ "$(curl -s -o /dev/null -w '%{http_code}' -m 5 "http://127.0.0.1:$T_BE_PORT/api/auth/me" 2>/dev/null)" = "401" ]; then break; fi
  if [ "$i" = "90" ]; then echo "ERROR: activated backend not healthy — автоматический откат"; switch_back; fi
  sleep 2
done

# --- 8. Grace-период: in-flight запросы и SSE/WS старой пары дорабатывают ---
echo "Grace period 20s (in-flight requests on $ACTIVE)..."
sleep 20

# --- 9. Остановка старой пары (контейнеры и образ остаются — мгновенный rollback) ---
echo "Stopping $ACTIVE pair (kept for rollback)..."
$A_CMD stop backend frontend || true
sleep 2
# инцидент 2026-12-11: backend старой пары пережил stop и 6 часов отдавал старый код на :4000
if docker ps --format '{{.Names}}' | grep -qE "^wecrm(-green)?-(backend|frontend)-1$"; then
  echo "WARNING: часть старой пары жива — повторная остановка"
  $A_CMD stop backend frontend || docker stop $(docker ps --format '{{.Names}}' | grep -E "^wecrm(-green)?-(backend|frontend)-1$") || true
fi

# --- 10. Обновление email-worker на образ новой пары ---
docker tag "$T_IMG" wecrm-backend:multitenant
docker compose -p wecrm -f docker-compose.yml up -d --no-deps email-worker || true

# --- 11. Фиксируем состояние ---
echo "$TARGET" > .active-pair
git tag -f last-deploy origin/master >/dev/null 2>&1 || true

echo "=== Deploy complete: active=$TARGET (previous=$ACTIVE остановлена и ждёт rollback.sh) ==="
