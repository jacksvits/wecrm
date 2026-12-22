-- Опция группы «Отображать в контакте»: разрешает вкладки записей группы
-- (с включённым show_tab) в карточке контакта и в правой панели задачи.
-- Чисто аддитивно.
ALTER TABLE contact_data_groups ADD COLUMN IF NOT EXISTS show_in_contact boolean DEFAULT false NOT NULL;
