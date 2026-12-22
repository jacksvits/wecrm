-- Опция направления доступа «Отображать вкладку в контакте»:
-- направление с show_tab=true становится отдельной вкладкой в карточке контакта.
-- Чисто аддитивно: существующие записи и данные доступов не трогаем.
ALTER TABLE contact_access_directions ADD COLUMN IF NOT EXISTS show_tab boolean DEFAULT false NOT NULL;
