#!/bin/sh
# Обновление сертификатов coturn после продления Let's Encrypt
set -e
mkdir -p /home/crm/coturn/tls
cp -L /etc/letsencrypt/live/www.welans.ru/fullchain.pem /home/crm/coturn/tls/cert.pem
cp -L /etc/letsencrypt/live/www.welans.ru/privkey.pem /home/crm/coturn/tls/key.pem
chmod 644 /home/crm/coturn/tls/cert.pem /home/crm/coturn/tls/key.pem
docker restart coturn >/dev/null 2>&1 || true
