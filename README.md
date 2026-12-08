# WeCRM

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-20-green?logo=node.js" alt="Node.js 20">
  <img src="https://img.shields.io/badge/React-18-blue?logo=react" alt="React 18">
  <img src="https://img.shields.io/badge/TypeScript-5.4-blue?logo=typescript" alt="TypeScript">
  <img src="https://img.shields.io/badge/Prisma-5.22-black?logo=prisma" alt="Prisma">
  <img src="https://img.shields.io/badge/PostgreSQL-16-blue?logo=postgresql" alt="PostgreSQL">
  <img src="https://img.shields.io/badge/Docker-Compose-blue?logo=docker" alt="Docker">
  <img src="https://img.shields.io/badge/Nginx-1.24-green?logo=nginx" alt="Nginx">
</p>

<p align="center">
  <b>WeCRM</b> — универсальная CRM-система для управления задачами, продажами, контактами, проектами и коммуникациями.
  <br>
  Вдохновлена гибкостью Planfix, но заточена под простоту развертывания и использования.
</p>

---

## Содержание

- [Возможности](#возможности)
- [Стек технологий](#стек-технологий)
- [Архитектура](#архитектура)
- [Деплой без простоя (blue-green)](#деплой-без-простоя-blue-green)
- [Staging-окружение](#staging-окружение)
- [Быстрый старт](#быстрый-старт)
- [Модули](#модули)
  - [Дашборд](#-дашборд)
  - [Задачи](#-задачи)
  - [Сделки](#-сделки)
  - [Контакты](#-контакты)
  - [Проекты](#-проекты)
  - [Пользователи и роли](#-пользователи-и-роли)
  - [Вложения](#-вложения)
  - [Комментарии](#-комментарии)
  - [Глобальный чат](#-глобальный-чат)
  - [Уведомления](#-уведомления)
- [Интеграции](#интеграции)
  - [Почта (IMAP)](#-почта-imap)
  - [Телефония (Novofon)](#-телефония-novofon)
  - [VK ID](#-vk-id)
  - [MAX (мессенджер)](#-max-мессенджер)
  - [Push-уведомления](#-push-уведомления)
- [Хранение файлов](#хранение-файлов)
- [Резервное копирование](#резервное-копирование)
- [API](#api)
- [Команды](#команды)
- [Лицензия](#лицензия)

---

## Возможности

### Основные модули

| Модуль | Описание |
|--------|----------|
| **Дашборд** | Сводка активности, метрики, статистика по задачам, сделкам, контактам и онлайн-пользователям |
| **Задачи** | Создание, назначение, приоритеты, дедлайны, комментарии, подзадачи, вложения |
| **Сделки (Kanban)** | Визуальная воронка продаж с этапами, вероятностью закрытия и валютой |
| **Контакты** | Клиенты, поставщики, партнеры с тегами, заметками, импортом и слиянием |
| **Проекты** | Управление проектами с прогрессом, датами, иерархией и привязкой к задачам/сделкам |
| **Пользователи** | Управление командой, ролями, правами доступа, аватарами и онлайн-статусом |
| **Роли** | Гибкая система ролей с настраиваемыми страницами доступа |
| **Статусы** | Кастомные статусы для задач, проектов и сделок |
| **Вложения** | Загрузка файлов до 2 ГБ к задачам, сделкам, контактам, проектам и комментариям |
| **Комментарии** | Обсуждение задач с поддержкой вложений |
| **Глобальный чат** | Корпоративный чат между пользователями системы |
| **Уведомления** | Внутренние уведомления о событиях с возможностью отметить прочитанными |
| **Активность** | Лента изменений по всем сущностям системы |

### Интеграции

| Интеграция | Описание |
|------------|----------|
| **Почта (IMAP)** | Автоматическое создание задач из входящих писем |
| **Телефония (Novofon)** | Входящие/исходящие звонки, запись разговоров, автосоздание контактов и задач |
| **VK ID** | Авторизация через ВКонтакте |
| **MAX (мессенджер)** | Отправка сообщений через API MAX |
| **Web Push** | Браузерные push-уведомления о новых задачах и активности |

---

## Стек технологий

### Backend
- **Runtime:** Node.js 20
- **Framework:** Express 4
- **Language:** TypeScript 5.4
- **ORM:** Prisma 5.22
- **Database:** PostgreSQL 16
- **Auth:** JWT (bcryptjs + jsonwebtoken)
- **Uploads:** Multer (до 2 ГБ на файл)
- **Email:** IMAP (imapflow + mailparser)
- **Push:** Web Push API (web-push)

### Frontend
- **Framework:** React 18
- **Bundler:** Vite 5
- **Language:** TypeScript 5.4
- **Routing:** React Router DOM 6
- **HTTP Client:** Native fetch

### Инфраструктура
- **Containerization:** Docker + Docker Compose (blue-green: два изолированных окружения)
- **Edge / TLS:** HAProxy (443, SNI, wildcard-сертификат) → хостовый Nginx
- **Web Server:** Nginx (хостовый: upstreams, SSL, proxy) + контейнерный (фронтенд)
- **File Storage:** NFSv4 (NAS/Synology) — физическое хранение вложений, бэкапы
- **OS:** Ubuntu 24.04 LTS (рекомендуется)

---

## Архитектура

```
                        Клиент (браузер / PWA)
              React 18 + Vite + TypeScript
                             │ HTTPS
┌────────────────────────────▼────────────────────────────────────┐
│   HAProxy :443 (SNI, TLS-терминация, HTTP/2)                   │
└────────────────────────────┬────────────────────────────────────┘
                             │ proxy_protocol
┌────────────────────────────▼────────────────────────────────────┐
│   Хостовый Nginx :10443                                         │
│   upstreams: wecrm_frontend / wecrm_backend                     │
│   (файл /etc/nginx/conf.d/wecrm-upstreams.conf                  │
│    перезаписывается deploy.sh — переключение пары = reload)     │
└──────────┬───────────────────────────────────────┬─────────────┘
           │ активная пара (blue или green)        │ dev.welans.cc
   ┌───────▼────────┐                      ┌───────▼────────┐
   │  frontend :80  │  /api/ → backend    │  staging-пара  │
   │  (конт. Nginx) │                     │  :3010 / :4010 │
   └───────┬────────┘                     └───────┬────────┘
           │ docker-DNS «backend»                  │ своя БД
   ┌───────▼────────┐                     ┌────────▼───────┐
   │  backend :4000 │── prisma migrate ──▶│ PostgreSQL 16  │
   │  Express + WS  │                     │  (тенанты:     │
   └───────┬────────┘                     │  wecrm_t_*)    │
           │                              └────────────────┘
   docker-сеть wecrm-shared (aliases: db, old-site-db, vpn, hikvision)
           │
  ┌────────┼─────────────┬──────────────┬─────────────┐
  ▼        ▼             ▼              ▼             ▼
┌─────┐ ┌──────────┐ ┌────────┐ ┌────────────┐ ┌────────────┐
│ db  │ │old-site- │ │  vpn   │ │ hikvision  │ │ email-     │
│ PG16│ │db (MySQL)│ │sing-box│ │  плагин    │ │ worker     │
└─────┘ └──────────┘ └────────┘ └────────────┘ └────────────┘
           │
   ┌───────▼────────┐
   │   NFSv4 NAS    │ /volume2/NFS/wecrm — вложения, бэкапы БД
   └────────────────┘

Вторая (неактивная) пара backend+frontend поднимается в соседнем
compose-проекте (blue: порты 3000/4000, green: 3002/4002) и ждёт
переключения upstreams — деплой происходит без простоя.
```

---

## Быстрый старт

### Требования

- Docker 24+ и Docker Compose 2+
- Git
- NFS-сервер (для хранения вложений) — опционально, можно использовать локальную директорию

### Установка

```bash
# 1. Клонируйте репозиторий
git clone https://github.com/jacksvits/wecrm.git
cd wecrm

# 2. Создайте директорию для загруженных файлов
mkdir -p /mnt/nfs/wecrm-uploads

# 3. (Опционально) Примонтируйте NFSv4 хранилище
# sudo mount -t nfs4 <NAS_IP>:/volume2/wecrm /mnt/nfs/wecrm-uploads

# 4. Запустите все сервисы
docker compose up --build -d

# 5. Примените миграции БД
docker compose exec backend npx prisma migrate deploy

# 6. Заполните начальные данные (опционально)
docker compose exec backend npx prisma db seed
```

### Доступ

- **CRM:** http://localhost (или IP вашего сервера)
- **API:** http://localhost:4000

### Демо-данные для входа

| Email | Пароль | Роль |
|-------|--------|------|
| `admin@wecrm.local` | `admin123` | Администратор |

---

## Деплой без простоя (blue-green)

Продакшен обновляется без остановки для пользователей: рядом с активной парой
контейнеров поднимается вторая, миграции применяются заранее, трафик
переключается перезаписью nginx-upstreams с graceful reload. SSE и WebSocket
клиенты переподключаются автоматически.

```bash
./deploy.sh     # деплой без простоя (blue <-> green)
./rollback.sh   # мгновенный откат на предыдущую пару
cat .active-pair  # какая пара сейчас активна (blue|green)
```

**Что делает `deploy.sh` (по шагам):**

1. Бэкап всех БД на NFS (`backup.sh`) + синхронизация вложений
2. Проверка миграций на совместимость (expand-contract, см. ниже)
3. Обновление кода из git (reset --hard origin/master)
4. Сборка неактивной пары образов
5. Standby-старт пары: миграции применяются, но фоновые циклы
   (Telegram-поллер, напоминания, tenant-синхронизации) **выключены**
   (`STANDBY_MODE=1`) — иначе две копии продублировали бы обработку
6. Healthcheck бэкенда (`/api/health`) и фронтенда
7. Переключение upstreams → graceful reload nginx (простоя нет)
8. Активация пары (циклы включаются), grace-период 20 с
9. Остановка старой пары — она сохраняется для мгновенного отката
10. Обновление email-worker на образ новой пары

**Правило миграций (expand-contract).** Миграции применяются до переключения,
поэтому новая схема БД должна быть совместима ещё и со старой версией кода.
`scripts/check-migrations.sh` блокирует деплой, если в новых миграциях есть
`DROP` / `RENAME` / смена типа колонки / `TRUNCATE`. Правильная последовательность:
релиз N — код, совместимый со старой и новой схемой + additive-миграции;
релиз N+1 — удаление/переименование старого. Осознанный обход guard'а:
`DEPLOY_FORCE=1 ./deploy.sh`.

**Технические детали:**

| Пара | Проект | Frontend | Backend | Образы |
|------|--------|----------|---------|--------|
| blue | `wecrm` (docker-compose.yml) | 127.0.0.1:3000 | 127.0.0.1:4000 | `wecrm-backend:latest`, `wecrm-frontend:multitenant` |
| green | `wecrm-green` (docker-compose.green.yml) | 127.0.0.1:3002 | 127.0.0.1:4002 | `wecrm-backend:green`, `wecrm-frontend:green` |

- Общая внешняя сеть `wecrm-shared`: сервисы БД, old-site-db, vpn и hikvision
  подключены к ней с aliases — вторая пара резолвит их по именам без дублирования.
- Файл `/etc/nginx/conf.d/wecrm-upstreams.conf` управляется **только**
  deploy.sh / rollback.sh (репозиторная копия — `nginx/host/wecrm-upstreams.conf`).
- Старый сценарий полного рестарта сохранён как `deploy-legacy.sh`
  (всех хватает только при крайней необходимости — будет простой).

---

## Staging-окружение

Отдельная копия CRM для проверки правок до продакшена:
**https://dev.welans.cc** (basic auth), compose-проект `wecrm-staging`
(`docker-compose.staging.yml`) — фронтенд `:3010`, бэкенд `:4010`, собственная
база PostgreSQL, NFS-маунты read-only (staging не пишет в прод-данные),
фоновые циклы выключены (`STANDBY_MODE=1`).

БД staging наполняется восстановлением из свежего бэкапа прода:

```bash
docker compose -f docker-compose.staging.yml up -d --build
docker exec wecrm-staging-db-1 psql -U crm -d wecrm   -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO crm;"
zcat /mnt/nfs/wecrm-uploads/backup/download/wecrm_backup_*.sql.gz   | docker exec -i wecrm-staging-db-1 psql -U crm -d wecrm
docker compose -f docker-compose.staging.yml up -d backend
```

> Цепочка миграций с нуля на пустой БД не воспроизводится (историческое
> расхождение ранних миграций) — на продакшен это не влияет; новые тенанты
> создаются через `backend/prisma/tenant-baseline.sql`.

---

## Модули

### 📊 Дашборд

Главная страница CRM с полной сводкой активности:

- **Метрики в реальном времени:**
  - Активные задачи
  - Просроченные задачи
  - Сделки в работе
  - Общая сумма сделок
  - Завершённые проекты
  - Количество пользователей
  - Пользователи онлайн

- **Список онлайн-пользователей** с аватарами
- **Воронка продаж** — распределение сделок по этапам
- **Лента активности** — последние 20 действий в системе

### 📋 Задачи

Полноценный таск-менеджер:

- **Создание задач** с заголовком, описанием, приоритетом и дедлайном
- **Статусы:** `open`, `in_progress`, `done`, `cancelled` (настраиваемые)
- **Приоритеты:** `low`, `medium`, `high`, `urgent`
- **Назначение исполнителей** — несколько пользователей на одну задачу
- **Подзадачи** — иерархическая структура (родитель → дочерние)
- **Привязка к проектам, контактам и сделкам**
- **Комментарии** с вложениями
- **Вложения** — файлы любого типа до 2 ГБ
- **Источник email** — задачи, созданные из писем
- **Фильтрация** по статусу, приоритету, исполнителю, проекту

### 💰 Сделки

Визуальная воронка продаж (Kanban-доска):

- **Этапы:** `lead` → `negotiation` → `proposal` → `won`/`lost`
- **Вероятность закрытия** для каждой сделки
- **Валюта** (по умолчанию RUB)
- **Сумма сделки** и ожидаемая дата закрытия
- **Привязка к контактам и проектам**
- **Drag & drop** между этапами

### 👤 Контакты

Управление клиентами и партнёрами:

- **Типы:** клиент, поставщик, партнёр
- **Контактные данные:** email, телефон (множественные)
- **Компания, теги, заметки**
- **Привязка к сделкам и задачам**
- **Импорт** из VCF/CSV
- **Слияние дублей**

### 🏗 Проекты

Управление проектами:

- **Название, описание, статус, прогресс**
- **Даты начала и окончания**
- **Иерархия** — родительские/дочерние проекты
- **Привязка задач и сделок**

### 👥 Пользователи и роли

Управление командой:

- **Профили** с аватаром, email, username
- **Роли:** Администратор, Менеджер, Разработчик, Пользователь
- **Настраиваемые страницы доступа** для каждой роли
- **Онлайн-статус** — heartbeat каждые 30 секунд
- **Тёмная тема** — переключение в профиле
- **Скрытие завершённых задач**

### 📎 Вложения

Загрузка файлов к любой сущности:

- **Максимальный размер:** 2 ГБ
- **Поддерживаемые типы:** любые
- **Превью изображений** в комментариях
- **Скачивание** с правильной кодировкой имени файла (RFC 5987)
- **Хранение:**
  - Обычные вложения → `/volume2/NFS/wecrm/`
  - Комментарии → `/volume2/NFS/wecrm/comments/`

### 💬 Комментарии

Обсуждение внутри задач:

- **Текстовые комментарии**
- **Вложения** — изображения с превью, файлы со ссылкой на скачивание
- **Автор** с аватаром и именем
- **Удаление** своих комментариев

### 🌐 Глобальный чат

Корпоративный чат между пользователями:

- **Отправка сообщений** в реальном времени
- **Авторы** с аватарами
- **Удаление** своих сообщений
- **Доступ** из бокового меню

### 🔔 Уведомления

Внутренняя система уведомлений:

- **Типы:** задача, комментарий, звонок, сделка, упоминание, системное
- **Заголовок, текст, ссылка**
- **Отметка прочитанными** — по одному или все сразу
- **SSE-стрим** для мгновенной доставки

---

## Интеграции

### 📧 Почта (IMAP)

Автоматическое создание задач из входящих писем:

- Подключение к любому IMAP-серверу (SSL/TLS или STARTTLS)
- Создание задачи из темы и тела письма
- Автоматическое создание контакта для нового отправителя
- Определение приоритета по хэштегам: `#urgent`, `#high`, `#low`
- Перемещение обработанных писем в указанную папку
- Защита от дублей по `Message-ID`
- Настройка через UI без перезапуска сервера

**Настройка:**
1. Войдите в CRM → **Настройки** → вкладка **Почта**
2. Заполните параметры IMAP
3. Сохраните → email-worker автоматически подхватит настройки

### 📞 Телефония (Novofon)

Интеграция с облачной АТС Novofon:

- **Входящие/исходящие звонки**
- **Запись разговоров** — скачивание из CRM
- **Автосоздание контакта** по номеру звонящего
- **Автосоздание задачи** при пропущенном звонке
- **История звонков** с фильтрацией
- **Сотрудники** — список из Novofon API
- **Callback** — обратный звонок из CRM

**Webhook-эндпоинты:**
- `POST /api/telephony/webhook` — события звонков
- `POST /api/telephony/iov` — запись разговора

### 🔷 VK ID

Авторизация через ВКонтакте:

- **OAuth 2.0** — стандартный flow
- **Получение данных** — имя, email, аватар
- **Автоматическая регистрация** новых пользователей

**Эндпоинты:**
- `GET /api/vk/config` — конфигурация (client_id, redirect_uri)
- `POST /api/vk/id-auth` — обмен кода на токен
- `GET /api/vk/callback` — callback URL

### 💬 MAX (мессенджер)

Интеграция с мессенджером MAX:

- **Отправка сообщений** через API
- **Webhook** для входящих сообщений
- **Привязка чата** к пользователю

### 🔔 Push-уведомления

Web Push уведомления в браузере:

- **Подписка** на уведомления
- **VAPID-ключи** для безопасной доставки
- **Уведомления** о новых задачах и активности

---

## Хранение файлов

Все вложения физически хранятся **вне контейнеров** — на хост-сервере или на сетевом хранилище (NAS) через NFSv4.

```
NAS / NFS-сервер
└── /volume2/wecrm/              ← физическое хранилище
    ├── comments/                ← вложения комментариев
    │   └── <uuid>.jpg
    ├── backup/                  ← резервные копии БД
    │   └── base/
    │       └── wecrm_backup_YYYYMMDD_HHMMSS.sql.gz
    └── <uuid>.jpg               ← остальные вложения

        ↑ NFSv4 (rw, vers=4.0)

Ubuntu Server
└── /mnt/nfs/wecrm-uploads/      ← точка монтирования

        ↑ Docker bind volumes

Containers:
├── backend       → /app/uploads
├── email-worker  → /app/uploads
└── frontend      → /usr/share/nginx/html/uploads (read-only)
```

### Настройка NFSv4 (пример для Synology NAS)

```bash
# 1. Установите клиент NFS
sudo apt-get install -y nfs-common

# 2. Создайте точку монтирования
sudo mkdir -p /mnt/nfs/wecrm-uploads

# 3. Примонтируйте NFSv4
sudo mount -t nfs4 <NAS_IP>:/volume2/NFS/wecrm /mnt/nfs/wecrm-uploads

# 4. Добавьте в /etc/fstab для автомонтирования
echo "<NAS_IP>:/volume2/NFS/wecrm /mnt/nfs/wecrm-uploads nfs4 defaults,_netdev 0 0" | sudo tee -a /etc/fstab

# 5. Установите права для Docker
sudo chmod -R 777 /mnt/nfs/wecrm-uploads
```

### Локальное хранение (без NAS)

```bash
mkdir -p /mnt/nfs/wecrm-uploads
chmod -R 777 /mnt/nfs/wecrm-uploads
```

---

## Резервное копирование

Автоматическое ежедневное резервное копирование базы данных.

### Расписание

- **Частота:** каждый день в 01:00
- **Хранение:** 7 последних копий (старше — автоматически удаляются)
- **Расположение:** `/volume2/NFS/wecrm/backup/base/`
- **Формат:** `wecrm_backup_YYYYMMDD_HHMMSS.sql.gz`

### Crontab

```bash
0 1 * * * /home/crm/wecrm/backup.sh >> /home/crm/wecrm/backup.log 2>&1
```

### Ручной запуск

```bash
/home/crm/wecrm/backup.sh
```

### Восстановление из бэкапа

```bash
# Распаковать
gunzip /mnt/nfs/wecrm-uploads/backup/base/wecrm_backup_20260828_010000.sql.gz

# Восстановить
docker exec -i wecrm-db-1 psql -U crm -d wecrm < /mnt/nfs/wecrm-uploads/backup/base/wecrm_backup_20260828_010000.sql
```

---

## API

### Аутентификация

| Метод | Эндпоинт | Описание |
|-------|----------|----------|
| POST | `/api/auth/register` | Регистрация |
| POST | `/api/auth/login` | Вход (поле `login` — email или username) |
| GET | `/api/auth/me` | Текущий пользователь |

### Задачи

| Метод | Эндпоинт | Описание |
|-------|----------|----------|
| GET | `/api/tasks` | Список задач |
| GET | `/api/tasks/:id` | Детали задачи |
| POST | `/api/tasks` | Создать задачу |
| PATCH | `/api/tasks/:id` | Обновить задачу |
| DELETE | `/api/tasks/:id` | Удалить задачу |

### Сделки

| Метод | Эндпоинт | Описание |
|-------|----------|----------|
| GET | `/api/deals` | Список сделок |
| POST | `/api/deals` | Создать сделку |
| PATCH | `/api/deals/:id` | Обновить сделку |
| DELETE | `/api/deals/:id` | Удалить сделку |

### Контакты

| Метод | Эндпоинт | Описание |
|-------|----------|----------|
| GET | `/api/contacts` | Список контактов |
| POST | `/api/contacts` | Создать контакт |
| PATCH | `/api/contacts/:id` | Обновить контакт |
| DELETE | `/api/contacts/:id` | Удалить контакт |
| POST | `/api/contacts/merge` | Слияние дублей |
| POST | `/api/contacts/import` | Импорт VCF/CSV |

### Проекты

| Метод | Эндпоинт | Описание |
|-------|----------|----------|
| GET | `/api/projects` | Список проектов |
| GET | `/api/projects/:id` | Детали проекта |
| POST | `/api/projects` | Создать проект |
| PATCH | `/api/projects/:id` | Обновить проект |
| DELETE | `/api/projects/:id` | Удалить проект |

### Пользователи

| Метод | Эндпоинт | Описание |
|-------|----------|----------|
| GET | `/api/users` | Список пользователей |
| GET | `/api/users/online` | Пользователи онлайн |
| POST | `/api/users/heartbeat` | Обновить активность |
| POST | `/api/users/avatar` | Загрузить аватар |
| DELETE | `/api/users/avatar` | Удалить аватар |

### Вложения

| Метод | Эндпоинт | Описание |
|-------|----------|----------|
| POST | `/api/uploads` | Загрузить файл |
| GET | `/api/uploads` | Список вложений |
| GET | `/api/uploads/:id/download` | Скачать файл |
| DELETE | `/api/uploads/:id` | Удалить вложение |

### Чат

| Метод | Эндпоинт | Описание |
|-------|----------|----------|
| GET | `/api/chat` | История сообщений |
| POST | `/api/chat` | Отправить сообщение |
| DELETE | `/api/chat/:id` | Удалить сообщение |

### Уведомления

| Метод | Эндпоинт | Описание |
|-------|----------|----------|
| GET | `/api/notifications` | Список уведомлений |
| GET | `/api/notifications/stream` | SSE-стрим |
| PATCH | `/api/notifications/:id/read` | Отметить прочитанным |
| POST | `/api/notifications/read-all` | Отметить все прочитанными |

### Телефония

| Метод | Эндпоинт | Описание |
|-------|----------|----------|
| GET | `/api/telephony/settings` | Настройки |
| POST | `/api/telephony/settings` | Сохранить настройки |
| GET | `/api/telephony/calls` | История звонков |
| GET | `/api/telephony/employees` | Сотрудники |
| POST | `/api/telephony/callback` | Обратный звонок |
| GET | `/api/telephony/records/:id/download` | Скачать запись |

---

## Команды

```bash
# Запуск
docker compose up -d

# Пересборка
docker compose up --build -d

# Логи
docker compose logs -f backend
docker compose logs -f frontend
docker compose logs -f email-worker

# Миграции БД
docker compose exec backend npx prisma migrate deploy
docker compose exec backend npx prisma generate

# Сидинг (демо-данные)
docker compose exec backend npx prisma db seed

# Резервное копирование
/home/crm/wecrm/backup.sh

# Деплой без простоя / откат (blue-green)
./deploy.sh
./rollback.sh

# Staging (dev.welans.cc)
docker compose -f docker-compose.staging.yml up -d --build

# Проверка миграций (expand-contract guard)
./scripts/check-migrations.sh

# Остановка
docker compose down

# Полный сброс (удалит данные!)
docker compose down -v
docker system prune -f
```

---

## Структура проекта

```
wecrm/
├── backend/                    # API сервер
│   ├── prisma/
│   │   ├── schema.prisma       # Схема БД (19 моделей)
│   │   └── migrations/         # Миграции
│   ├── src/
│   │   ├── index.ts            # Entry point (Express)
│   │   ├── worker.ts           # Email worker (IMAP)
│   │   ├── routes/             # API роуты
│   │   │   ├── auth.ts         # Аутентификация
│   │   │   ├── tasks.ts        # Задачи
│   │   │   ├── deals.ts        # Сделки
│   │   │   ├── contacts.ts     # Контакты
│   │   │   ├── projects.ts     # Проекты
│   │   │   ├── users.ts        # Пользователи
│   │   │   ├── roles.ts        # Роли
│   │   │   ├── statuses.ts     # Статусы
│   │   │   ├── comments.ts     # Комментарии
│   │   │   ├── uploads.ts      # Вложения
│   │   │   ├── chat.ts         # Глобальный чат
│   │   │   ├── notifications.ts # Уведомления
│   │   │   ├── dashboard.ts    # Дашборд
│   │   │   ├── email-settings.ts # Настройки IMAP
│   │   │   ├── telephony.ts    # Телефония
│   │   │   ├── push.ts         # Push-уведомления
│   │   │   ├── vk.ts           # VK ID
│   │   │   ├── max.ts          # MAX мессенджер
│   │   │   └── profile.ts      # Профиль
│   │   ├── email-worker/       # Логика IMAP
│   │   ├── middleware/         # Auth, CORS
│   │   └── lib/
│   │       └── prisma.ts       # Prisma Client
│   ├── Dockerfile
│   └── package.json
├── frontend/                   # React приложение
│   ├── src/
│   │   ├── App.tsx
│   │   ├── main.tsx
│   │   ├── components/         # UI компоненты
│   │   ├── api/client.ts       # API клиент
│   │   └── types.ts            # TypeScript типы
│   ├── nginx.conf
│   ├── Dockerfile
│   └── package.json
├── docker-compose.yml          # Основной Compose конфиг (blue-пара + инфраструктура)
├── docker-compose.green.yml    # Green-пара для blue-green деплоя
├── docker-compose.staging.yml  # Staging-окружение (dev.welans.cc)
├── nginx/host/                 # Репозиторные копии конфигов хостового Nginx
├── backup.sh                   # Резервное копирование всех БД на NFS
├── deploy.sh                   # Деплой без простоя (blue-green)
├── rollback.sh                 # Мгновенный откат на предыдущую пару
├── deploy-legacy.sh            # Старый сценарий деплоя (полный рестарт, с простоем)
├── fix-502.sh                  # Скрипт восстановления
├── scripts/
│   ├── check-migrations.sh     # Expand-contract guard для миграций
│   ├── gen-tenant-baseline.sql.sh # Генерация baseline-схемы новых тенантов
│   ├── docker-cleanup.sh       # Очистка Docker
│   ├── disk-report.sh          # Отчёт по диску
│   └── file-sizes.sh           # Крупнейшие файлы проекта
└── README.md                   # Документация
```

---

## Переменные окружения

Создайте файл `.env` в корне проекта:

```env
# Database
DATABASE_URL=postgresql://crm:crm_secret_2026@db:5432/wecrm?schema=public

# JWT
JWT_SECRET=your-super-secret-jwt-key-change-in-production

# VAPID (Push notifications)
VAPID_PUBLIC_KEY=BBDb3f-KC_ZFFEP6fu2eQ6mNPBVUtn-O1IZme1ZX7Ug8W9JXHFiwzlXeyDEt4n2I7f2NWIII4QLyAJZ7ESZdzSs
VAPID_PRIVATE_KEY=duhNuxTRJLTYidASQ8jDpR1OQb7U3zUATxACkV855sA
VAPID_SUBJECT=mailto:admin@welans.cc

# Server
PORT=4000
NODE_ENV=production

# VK OAuth
VK_CLIENT_ID=54736647
VK_CLIENT_SECRET=l7d4RoIFcqdzmgLzt3nf
VK_REDIRECT_URI=https://welans.cc/api/vk/callback

# Frontend URL
FRONTEND_URL=https://welans.cc
```

> Настройки IMAP и телефонии хранятся в БД и управляются через UI.

---

## Лицензия

MIT
