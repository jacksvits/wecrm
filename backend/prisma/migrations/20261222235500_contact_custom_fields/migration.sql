-- Дополнительные поля контактов: конструктор полей (вкладка «Дополнительные поля») + значения
CREATE TABLE IF NOT EXISTS contact_custom_fields (
    id text NOT NULL,
    key text NOT NULL,
    label text NOT NULL,
    type text DEFAULT 'text'::text NOT NULL,
    options text DEFAULT '[]'::text NOT NULL,
    currency text DEFAULT '₽'::text NOT NULL,
    required boolean DEFAULT false NOT NULL,
    placeholder text DEFAULT ''::text NOT NULL,
    contact_types text[] DEFAULT ARRAY[]::text[] NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);
CREATE TABLE IF NOT EXISTS contact_custom_values (
    id text NOT NULL,
    contact_id text NOT NULL,
    field_id text NOT NULL,
    value text DEFAULT ''::text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS contact_custom_fields_pkey ON contact_custom_fields(id);
CREATE UNIQUE INDEX IF NOT EXISTS contact_custom_fields_key_key ON contact_custom_fields(key);
CREATE UNIQUE INDEX IF NOT EXISTS contact_custom_values_pkey ON contact_custom_values(id);
CREATE UNIQUE INDEX IF NOT EXISTS contact_custom_values_contact_id_field_id_key ON contact_custom_values(contact_id, field_id);
CREATE INDEX IF NOT EXISTS contact_custom_values_field_id_idx ON contact_custom_values(field_id);
ALTER TABLE contact_custom_values ADD CONSTRAINT contact_custom_values_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE contact_custom_values ADD CONSTRAINT contact_custom_values_field_id_fkey FOREIGN KEY (field_id) REFERENCES contact_custom_fields(id) ON DELETE CASCADE ON UPDATE CASCADE;
