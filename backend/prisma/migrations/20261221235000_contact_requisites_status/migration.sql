-- Реквизиты организации из документов поступления
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS requisites_status TEXT;
ALTER TABLE stock_documents ADD COLUMN IF NOT EXISTS supplier_contact_id TEXT;
COMMENT ON COLUMN contacts.requisites_status IS 'updated = пришли новые реквизиты из документа, actual = подтверждены';
