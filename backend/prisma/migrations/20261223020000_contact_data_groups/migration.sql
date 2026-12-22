-- Группы справочника дополнительных данных: «Доступы» (по умолчанию) + пользовательские.
-- Чисто аддитивно: существующие направления привязываются к группе «Доступы».
CREATE TABLE IF NOT EXISTS contact_data_groups (
    id text NOT NULL,
    key text NOT NULL,
    label text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS contact_data_groups_pkey ON contact_data_groups(id);
CREATE UNIQUE INDEX IF NOT EXISTS contact_data_groups_key_key ON contact_data_groups(key);
INSERT INTO contact_data_groups (id, key, label, sort_order, is_active, created_at, updated_at)
VALUES ('cdg_accesses', 'accesses', 'Доступы', 0, true, now(), now())
ON CONFLICT (key) DO NOTHING;
ALTER TABLE contact_access_directions ADD COLUMN IF NOT EXISTS group_id text DEFAULT 'cdg_accesses'::text NOT NULL;
ALTER TABLE contact_access_directions ADD CONSTRAINT contact_access_directions_group_id_fkey FOREIGN KEY (group_id) REFERENCES contact_data_groups(id) ON UPDATE CASCADE ON DELETE RESTRICT;
