-- Условия отправки авто-сообщений обработчика: конструктор пользовательских правил
ALTER TABLE handler_settings ADD COLUMN IF NOT EXISTS rules TEXT NOT NULL DEFAULT '';
COMMENT ON COLUMN handler_settings.rules IS 'JSON {greeting: RuleSet, completion: RuleSet} - usloviya otpravki avto-soobsheniy obrabotchika';
