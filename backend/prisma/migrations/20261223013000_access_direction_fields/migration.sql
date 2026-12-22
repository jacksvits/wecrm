-- Перенос фиксированного набора полей доступа в настройки направлений.
-- Чисто аддитивно: существующие записи contact_accesses не трогаем,
-- легаси-ключи (description, comment, url, login, password) продолжают
-- хранить значения в прежних колонках таблицы contact_accesses.
CREATE TABLE IF NOT EXISTS access_direction_fields (
    id text NOT NULL,
    direction_id text NOT NULL,
    key text NOT NULL,
    label text NOT NULL,
    type text DEFAULT 'text'::text NOT NULL,
    options text DEFAULT '[]'::text NOT NULL,
    required boolean DEFAULT false NOT NULL,
    placeholder text DEFAULT ''::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);
ALTER TABLE contact_accesses ADD COLUMN IF NOT EXISTS extra text DEFAULT '{}'::text NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS access_direction_fields_pkey ON access_direction_fields(id);
CREATE UNIQUE INDEX IF NOT EXISTS access_direction_fields_direction_id_key_key ON access_direction_fields(direction_id, key);
CREATE INDEX IF NOT EXISTS access_direction_fields_direction_id_idx ON access_direction_fields(direction_id);
ALTER TABLE access_direction_fields ADD CONSTRAINT access_direction_fields_direction_id_fkey FOREIGN KEY (direction_id) REFERENCES contact_access_directions(id) ON DELETE CASCADE ON UPDATE CASCADE;

-- Сид набора полей для каждого из 7 направлений (id направлений — из сида 20261223003500)
INSERT INTO access_direction_fields (id, direction_id, key, label, type, options, required, placeholder, sort_order, is_active, created_at, updated_at) VALUES
('adf_seed_videoregistrator_description', 'cad_seed_videoregistrator', 'description', 'Описание', 'richtext', '[]', false, '', 0, true, now(), now()),
('adf_seed_videoregistrator_comment', 'cad_seed_videoregistrator', 'comment', 'Комментарий', 'richtext', '[]', false, '', 1, true, now(), now()),
('adf_seed_videoregistrator_url', 'cad_seed_videoregistrator', 'url', 'Ссылка', 'url', '[]', false, 'https://', 2, true, now(), now()),
('adf_seed_videoregistrator_login', 'cad_seed_videoregistrator', 'login', 'Логин', 'text', '[]', false, '', 3, true, now(), now()),
('adf_seed_videoregistrator_password', 'cad_seed_videoregistrator', 'password', 'Пароль', 'password', '[]', false, '', 4, true, now(), now()),
('adf_seed_cloud_description', 'cad_seed_cloud', 'description', 'Описание', 'richtext', '[]', false, '', 0, true, now(), now()),
('adf_seed_cloud_comment', 'cad_seed_cloud', 'comment', 'Комментарий', 'richtext', '[]', false, '', 1, true, now(), now()),
('adf_seed_cloud_url', 'cad_seed_cloud', 'url', 'Ссылка', 'url', '[]', false, 'https://', 2, true, now(), now()),
('adf_seed_cloud_login', 'cad_seed_cloud', 'login', 'Логин', 'text', '[]', false, '', 3, true, now(), now()),
('adf_seed_cloud_password', 'cad_seed_cloud', 'password', 'Пароль', 'password', '[]', false, '', 4, true, now(), now()),
('adf_seed_remote_description', 'cad_seed_remote', 'description', 'Описание', 'richtext', '[]', false, '', 0, true, now(), now()),
('adf_seed_remote_comment', 'cad_seed_remote', 'comment', 'Комментарий', 'richtext', '[]', false, '', 1, true, now(), now()),
('adf_seed_remote_url', 'cad_seed_remote', 'url', 'Ссылка', 'url', '[]', false, 'https://', 2, true, now(), now()),
('adf_seed_remote_login', 'cad_seed_remote', 'login', 'Логин', 'text', '[]', false, '', 3, true, now(), now()),
('adf_seed_remote_password', 'cad_seed_remote', 'password', 'Пароль', 'password', '[]', false, '', 4, true, now(), now()),
('adf_seed_site_admin_description', 'cad_seed_site_admin', 'description', 'Описание', 'richtext', '[]', false, '', 0, true, now(), now()),
('adf_seed_site_admin_comment', 'cad_seed_site_admin', 'comment', 'Комментарий', 'richtext', '[]', false, '', 1, true, now(), now()),
('adf_seed_site_admin_url', 'cad_seed_site_admin', 'url', 'Ссылка', 'url', '[]', false, 'https://', 2, true, now(), now()),
('adf_seed_site_admin_login', 'cad_seed_site_admin', 'login', 'Логин', 'text', '[]', false, '', 3, true, now(), now()),
('adf_seed_site_admin_password', 'cad_seed_site_admin', 'password', 'Пароль', 'password', '[]', false, '', 4, true, now(), now()),
('adf_seed_server_description', 'cad_seed_server', 'description', 'Описание', 'richtext', '[]', false, '', 0, true, now(), now()),
('adf_seed_server_comment', 'cad_seed_server', 'comment', 'Комментарий', 'richtext', '[]', false, '', 1, true, now(), now()),
('adf_seed_server_url', 'cad_seed_server', 'url', 'Ссылка', 'url', '[]', false, 'https://', 2, true, now(), now()),
('adf_seed_server_login', 'cad_seed_server', 'login', 'Логин', 'text', '[]', false, '', 3, true, now(), now()),
('adf_seed_server_password', 'cad_seed_server', 'password', 'Пароль', 'password', '[]', false, '', 4, true, now(), now()),
('adf_seed_account_description', 'cad_seed_account', 'description', 'Описание', 'richtext', '[]', false, '', 0, true, now(), now()),
('adf_seed_account_comment', 'cad_seed_account', 'comment', 'Комментарий', 'richtext', '[]', false, '', 1, true, now(), now()),
('adf_seed_account_url', 'cad_seed_account', 'url', 'Ссылка', 'url', '[]', false, 'https://', 2, true, now(), now()),
('adf_seed_account_login', 'cad_seed_account', 'login', 'Логин', 'text', '[]', false, '', 3, true, now(), now()),
('adf_seed_account_password', 'cad_seed_account', 'password', 'Пароль', 'password', '[]', false, '', 4, true, now(), now()),
('adf_seed_router_description', 'cad_seed_router', 'description', 'Описание', 'richtext', '[]', false, '', 0, true, now(), now()),
('adf_seed_router_comment', 'cad_seed_router', 'comment', 'Комментарий', 'richtext', '[]', false, '', 1, true, now(), now()),
('adf_seed_router_url', 'cad_seed_router', 'url', 'Ссылка', 'url', '[]', false, 'https://', 2, true, now(), now()),
('adf_seed_router_login', 'cad_seed_router', 'login', 'Логин', 'text', '[]', false, '', 3, true, now(), now()),
('adf_seed_router_password', 'cad_seed_router', 'password', 'Пароль', 'password', '[]', false, '', 4, true, now(), now())
ON CONFLICT (direction_id, key) DO NOTHING;
