import { useEffect, useState } from "react";
import { api } from "../api/client";
import { DgisSettings as DgisSettingsData } from "../types";
import { PasswordField } from './PasswordField';
export function DgisSettings() {
  const [form, setForm] = useState<DgisSettingsData>({ apiKey: "", isActive: false });
  const [savedKey, setSavedKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    loadSettings();
  }, []);
  const loadSettings = async () => {
    try {
      const s = await api.dgis.getSettings();
      if (s) {
        setSavedKey(s.apiKey || "");
        setForm((f) => ({ ...f, isActive: !!s.isActive }));
      }
    } catch (e) {
      console.error("Failed to load 2GIS settings:", e);
    } finally {
      setLoading(false);
    }
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: { apiKey?: string; isActive: boolean } = { isActive: !!form.isActive };
      if (form.apiKey.trim()) payload.apiKey = form.apiKey.trim();
      const res = await api.dgis.saveSettings(payload);
      setSavedKey(res?.apiKey || savedKey);
      setForm({ apiKey: "", isActive: !!res?.isActive });
      setMsg("Настройки 2GIS сохранены");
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
            background: msg.includes("Ошибка") ? "#fee2e2" : "#dcfce7",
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
            API-ключ 2GIS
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
            Ключ создаётся в кабинете разработчика 2GIS (dev.2gis.ru). Нужны сервисы «MapGL JS API»
            и «Каталоги» (геокодинг). Используется для отображения карты по адресу в задачах.
          </div>{" "}
        </div>{" "}
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            fontSize: 14,
            color: "var(--text-primary)",
            cursor: "pointer",
          }}
        >
          {" "}
          <input
            type="checkbox"
            checked={!!form.isActive}
            onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            style={{ width: 18, height: 18, cursor: "pointer" }}
          />{" "}
          Использовать карты 2GIS в задачах вместо Яндекс.Карт{" "}
        </label>{" "}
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
