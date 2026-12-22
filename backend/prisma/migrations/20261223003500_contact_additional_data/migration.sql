-- Дополнительные данные контактов: настраиваемые справочники
-- «Направления доступов» (перенос захардкоженного списка; ключи сохранены, данные не теряются)
-- и «Виды устройств» + колонка type_key у client_devices
CREATE TABLE IF NOT EXISTS contact_access_directions (
    id text NOT NULL,
    key text NOT NULL,
    label text NOT NULL,
    color text DEFAULT '#e3f2fd'::text NOT NULL,
    text_color text DEFAULT '#1565c0'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);
CREATE TABLE IF NOT EXISTS device_types (
    id text NOT NULL,
    key text NOT NULL,
    label text NOT NULL,
    color text DEFAULT '#e3f2fd'::text NOT NULL,
    text_color text DEFAULT '#1565c0'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);
ALTER TABLE client_devices ADD COLUMN IF NOT EXISTS type_key text DEFAULT ''::text NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS contact_access_directions_pkey ON contact_access_directions(id);
CREATE UNIQUE INDEX IF NOT EXISTS contact_access_directions_key_key ON contact_access_directions(key);
CREATE UNIQUE INDEX IF NOT EXISTS device_types_pkey ON device_types(id);
CREATE UNIQUE INDEX IF NOT EXISTS device_types_key_key ON device_types(key);
-- Сид семи легаси-направлений: ключи совпадают с прежним хардкодом,
-- поэтому все существующие записи contact_accesses.direction остаются валидными
INSERT INTO contact_access_directions (id, key, label, color, text_color, sort_order, is_active, created_at, updated_at) VALUES
('cad_seed_videoregistrator', 'videoregistrator', 'Видеорегистратор', '#e3f2fd', '#1565c0', 0, true, now(), now()),
('cad_seed_cloud', 'cloud', 'Облачное хранилище', '#e8f5e9', '#2e7d32', 1, true, now(), now()),
('cad_seed_remote', 'remote', 'Удалённое управление', '#f3e5f5', '#7b1fa2', 2, true, now(), now()),
('cad_seed_site_admin', 'site_admin', 'Админка сайта', '#fff3e0', '#e65100', 3, true, now(), now()),
('cad_seed_server', 'server', 'Сервер', '#eceff1', '#455a64', 4, true, now(), now()),
('cad_seed_account', 'account', 'Учётная запись', '#e0f7fa', '#00838f', 5, true, now(), now()),
('cad_seed_router', 'router', 'Роутер', '#fffde7', '#f9a825', 6, true, now(), now())
ON CONFLICT (key) DO NOTHING;
