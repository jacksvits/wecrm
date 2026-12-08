#!/bin/bash
# Мгновенный откат на предыдущую пару (остановленную последним деплоем).
# Сценарий: после deploy.sh новая версия работает плохо — вернуть трафик на старую
# пару, которая сохранилась со старым кодом и старой схемой БД (compat-окно).
set -euo pipefail
cd /home/crm/wecrm

ACTIVE=$(cat .active-pair 2>/dev/null || echo blue)
[ "$ACTIVE" = "blue" ] && PREV=green || PREV=blue
echo "Rollback: active=$ACTIVE -> $PREV"

if [ "$PREV" = "green" ]; then
  P_CMD="docker compose -p wecrm-green -f docker-compose.green.yml"; P_BE_PORT=4002; P_FE_PORT=3002
else
  P_CMD="docker compose -p wecrm -f docker-compose.yml"; P_BE_PORT=4000; P_FE_PORT=3000
fi

# 1. Поднимаем предыдущую пару (она остановлена в активном режиме — циклы включены)
$P_CMD start backend frontend
echo "Waiting for $PREV backend..."
for i in $(seq 1 90); do
  curl -fsS "http://127.0.0.1:$P_BE_PORT/api/health" >/dev/null 2>&1 && break
  [ "$i" = "90" ] && { echo "ERROR: $PREV backend not healthy"; exit 1; }
  sleep 2
done

# 2. Переключаем трафик
printf 'upstream wecrm_backend { server 127.0.0.1:%s; }\nupstream wecrm_frontend { server 127.0.0.1:%s; }\n' "$P_BE_PORT" "$P_FE_PORT" > /tmp/wecrm-upstreams.conf
echo '16Fhuevtyn_' | sudo -S cp /tmp/wecrm-upstreams.conf /etc/nginx/conf.d/wecrm-upstreams.conf
echo '16Fhuevtyn_' | sudo -S nginx -t
echo '16Fhuevtyn_' | sudo -S systemctl reload nginx

# 3. Grace и остановка откатываемой пары
sleep 20
if [ "$ACTIVE" = "green" ]; then A_CMD="docker compose -p wecrm-green -f docker-compose.green.yml"; else A_CMD="docker compose -p wecrm -f docker-compose.yml"; fi
$A_CMD stop backend frontend || true

echo "$PREV" > .active-pair
echo "=== Rollback complete: active=$PREV ==="
