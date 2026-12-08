import { useEffect, useState } from "react";
import { api } from "../api/client";
import { YandexSettings as YandexSettingsData } from "../types";
import { PasswordField } from './PasswordField';
export function YandexSettings() {
  const [form, setForm] = useState<YandexSettingsData>({ apiKey: "" });
  const [savedKey, setSavedKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    loadSettings();
  }, []);
  const loadSettings = async () => {
    try {
      const s = await api.yandex.getSettings();
      if (s) {
        setSavedKey(s.apiKey || "");
      }
    } catch (e) {
      console.error("Failed to load Yandex settings:", e);
    } finally {
      setLoading(false);
    }
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.apiKey.trim()) {
      setMsg("Введите API-ключ");
      return;
    }
    setSaving(true);
    try {
      const res = await api.yandex.saveSettings({ apiKey: form.apiKey.trim() });
      setSavedKey(res?.apiKey || form.apiKey.trim());
      setForm({ apiKey: "" });
      setMsg("Настройки Яндекс сохранены");
      setTimeout(() => setMsg(""), 3000);
    } catch (err: any) {
      setMsg("Ошибка: " + err.message);
    } finally {
      setSaving(false);
    }
  };
  if (loading) return <div style={{ padding: 20, color: "var(--text-muted)" }}>Загрузка...</div>;
  return (
    <div style={{ maxWidth: 600 }}>
      {" "}
      {msg && (
        <div
          style={{
            padding: 12,
            borderRadius: 8,
            background: msg.includes("Ошибка") || msg.includes("Введите") ? "#fee2e2" : "#dcfce7",
            marginBottom: 16,
            fontSize: 14,
          }}
        >
          {msg}
        </div>
      )}{" "}
      <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {" "}
        <div>
          {" "}
          <label
            style={{
              fontSize: 13,
              color: "var(--text-secondary)",
              marginBottom: 6,
              display: "block",
            }}
          >
            API-ключ Яндекс.Карт
          </label>{" "}
          <input
            type="password"
            placeholder={savedKey ? "•••••••• (уже сохранён)" : "Введите API-ключ"}
            value={form.apiKey}
            onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
            style={{
              width: "100%",
              padding: "10px 14px",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              background: "var(--bg-card)",
              color: "var(--text-primary)",
              fontSize: 14,
              outline: "none",
            }}
          />{" "}
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6 }}>
            Ключ создаётся в кабинете разработчика Яндекс (developer.tech.yandex.ru). Используется
            для отображения карты по адресу в задачах.
          </div>{" "}
        </div>{" "}
        <button
          type="submit"
          disabled={saving}
          style={{
            padding: "10px 20px",
            borderRadius: 12,
            border: "none",
            background: "var(--text-primary)",
            color: "var(--bg-card)",
            fontSize: 14,
            fontWeight: 500,
            cursor: saving ? "not-allowed" : "pointer",
            opacity: saving ? 0.7 : 1,
            alignSelf: "flex-start",
          }}
        >
          {saving ? "Сохранение..." : "Сохранить"}
        </button>{" "}
      </form>{" "}
    </div>
  );
}
