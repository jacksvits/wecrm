# Nginx на VPS-релее Fornex (217.177.73.225)

Версионируемые копии конфигов VPS-релея (прод-сервер за NAT доступен через frp: VPS `127.0.0.1:7443` → HAProxy прода `:443`).

Файлы на VPS:
- `welans-online` → `/etc/nginx/sites-available/welans-online` (`welans.online` → ориджин с Host `welans.cc`)
- `welans-online-wildcard` → `/etc/nginx/sites-available/welans-online-wildcard` (`*.welans.online` → `<slug>.welans.cc` через `welans-online-host-map.conf`)
- `welans-wildcard` → `/etc/nginx/sites-available/welans-wildcard` (`*.welans.cc` на VPS)
- `welans-cc-proxy` → `/etc/nginx/sites-available/welans-cc-proxy` (`welans.cc` failover на VPS)
- `welans-online-host-map.conf` → `/etc/nginx/conf.d/welans-online-host-map.conf`

Важно: во всех HTTPS server-блоках релея должен стоять `client_max_body_size 2G;` (и `client_body_timeout 300s;`) —
иначе дефолт nginx `1m` отклоняет файлы больше 1 МБ с `413 Request Entity Too Large` ещё на релее, и в CRM всплывает «Upload failed»
(фикс от 2026-12-25, инцидент на `sk-knife.welans.online`).

После правки на VPS:
```
nginx -t && systemctl reload nginx
```
