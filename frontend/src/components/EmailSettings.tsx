import { useState, useEffect } from "react";
import { api } from "../api/client";
import { EmailSettings as EmailSettingsType, User } from "../types";
import { PasswordField } from './PasswordField';
export function EmailSettings() {
  const [settings, setSettings] = useState<EmailSettingsType | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [form, setForm] = useState({
    imapHost: "",
    imapPort: 993,
    imapUser: "",
    imapPass: "",
    checkIntervalMs: 60000,
    processedFolder: "",
    defaultCreatorId: "",
    isActive: true,
    secure: true,
    rejectUnauthorized: false,
    requireTLS: true,
    markAsRead: true,
  });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    loadSettings();
    loadUsers();
  }, []);
  const loadSettings = async () => {
    try {
      const data = await api.emailSettings.get();
      setSettings(data);
      if (data) {
        setForm({
          imapHost: data.imapHost,
          imapPort: data.imapPort,
          imapUser: data.imapUser,
          imapPass: "",
          checkIntervalMs: data.checkIntervalMs,
          processedFolder: data.processedFolder || "",
          defaultCreatorId: data.defaultCreatorId || "",
          isActive: data.isActive,
          secure: data.secure,
          rejectUnauthorized: data.rejectUnauthorized,
          requireTLS: data.requireTLS,
          markAsRead: data.markAsRead ?? true,
        });
      }
    } catch (err: any) {
      setMessage("Ошибка загрузки настроек: " + err.message);
    }
  };
  const loadUsers = async () => {
    try {
      const data = await api.users.list();
      setUsers(data);
    } catch (err: any) {
      setMessage("Ошибка загрузки пользователей: " + err.message);
    }
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setMessage("");
    try {
      const payload: any = { ...form };
      if (!payload.imapPass && settings?.hasPassword) {
        delete payload.imapPass;
      }
      await api.emailSettings.save(payload);
      setMessage("Настройки сохранены");
      await loadSettings();
    } catch (err: any) {
      setMessage("Ошибка сохранения: " + err.message);
    } finally {
      setLoading(false);
    }
  };
  const toggleActive = async (checked: boolean) => {
    const updated = { ...form, isActive: checked };
    setForm(updated);
    setLoading(true);
    try {
      const payload: any = { ...updated };
      if (!payload.imapPass && settings?.hasPassword) {
        delete payload.imapPass;
      }
      await api.emailSettings.save(payload);
      setMessage(
        checked ? "Интеграция с почтой активирована" : "Интеграция с почтой деактивирована",
      );
      await loadSettings();
    } catch (err: any) {
      setForm({ ...form, isActive: !checked });
      setMessage("Ошибка сохранения: " + err.message);
    } finally {
      setLoading(false);
    }
  };
  const handleDelete = async () => {
    if (!confirm("Удалить настройки?")) return;
    setLoading(true);
    try {
      await api.emailSettings.delete();
      setSettings(null);
      setForm({
        imapHost: "",
        imapPort: 993,
        imapUser: "",
        imapPass: "",
        checkIntervalMs: 60000,
        processedFolder: "",
        defaultCreatorId: "",
        isActive: true,
        secure: true,
        rejectUnauthorized: false,
        requireTLS: true,
        markAsRead: true,
      });
      setMessage("Настройки удалены");
    } catch (err: any) {
      setMessage("Ошибка удаления: " + err.message);
    } finally {
      setLoading(false);
    }
  };
  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "8px 12px",
    borderRadius: 10,
    border: "1px solid var(--border-color)",
    fontSize: 14,
    outline: "none",
    background: "var(--bg-card)",
  };
  const labelStyle: React.CSSProperties = {
    fontSize: 12,
    fontWeight: 500,
    color: "var(--text-secondary)",
    marginBottom: 4,
    display: "block",
  };
  const checkboxStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 14,
    cursor: "pointer",
  };
  return (
    <div style={{ maxWidth: 600 }}>
      {" "}
      <h2 style={{ fontSize: 18, marginBottom: 16 }}>Настройки почтового сервера (IMAP)</h2>{" "}
      <p style={{ fontSize: 13, color: "#888", marginBottom: 24 }}>
        Здесь настраивается подключение к почтовому ящику для автоматического создания задач из
        входящих писем.
      </p>{" "}
      {message && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: 12,
            background: message.includes("Ошибка") ? "#fee" : "#efe",
            color: message.includes("Ошибка") ? "#c00" : "#080",
            fontSize: 13,
            marginBottom: 16,
          }}
        >
          {message}
        </div>
      )}{" "}
      <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {" "}
        <div>
          {" "}
          <label style={labelStyle}>IMAP сервер</label>{" "}
          <input
            type="text"
            placeholder="mail.yourdomain.com"
            value={form.imapHost}
            onChange={(e) => setForm({ ...form, imapHost: e.target.value })}
            style={inputStyle}
            required
          />{" "}
        </div>{" "}
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          {" "}
          <div style={{ flex: 1, minWidth: 140 }}>
            {" "}
            <label style={labelStyle}>Порт</label>{" "}
            <input
              type="number"
              value={form.imapPort}
              onChange={(e) => setForm({ ...form, imapPort: Number(e.target.value) })}
              style={inputStyle}
              required
            />{" "}
          </div>{" "}
          <div style={{ flex: 1, minWidth: 140 }}>
            {" "}
            <label style={labelStyle}>Интервал проверки (мс)</label>{" "}
            <input
              type="number"
              value={form.checkIntervalMs}
              onChange={(e) => setForm({ ...form, checkIntervalMs: Number(e.target.value) })}
              style={inputStyle}
              min={5000}
              step={1000}
              required
            />{" "}
          </div>{" "}
        </div>{" "}
        <div>
          {" "}
          <label style={labelStyle}>Пользователь (email)</label>{" "}
          <input
            type="text"
            placeholder="info@yourdomain.com"
            value={form.imapUser}
            onChange={(e) => setForm({ ...form, imapUser: e.target.value })}
            style={inputStyle}
            required
          />{" "}
        </div>{" "}
        <div>
          {" "}
          <label style={labelStyle}>
            Пароль {settings?.hasPassword && "(оставьте пустым, чтобы не менять)"}
          </label>{" "}
          <PasswordField
            
            placeholder="••••••••"
            value={form.imapPass}
            onChange={(e) => setForm({ ...form, imapPass: e.target.value })}
            style={inputStyle}
          />{" "}
        </div>{" "}
        <div>
          {" "}
          <label style={labelStyle}>Папка для обработанных писем (опционально)</label>{" "}
          <input
            type="text"
            placeholder="Processed"
            value={form.processedFolder}
            onChange={(e) => setForm({ ...form, processedFolder: e.target.value })}
            style={inputStyle}
          />{" "}
        </div>{" "}
        <div>
          {" "}
          <label style={labelStyle}>
            Пользователь по умолчанию для задач от неизвестных отправителей
          </label>{" "}
          <select
            value={form.defaultCreatorId}
            onChange={(e) => setForm({ ...form, defaultCreatorId: e.target.value })}
            style={inputStyle}
          >
            {" "}
            <option value="">— не выбран —</option>{" "}
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.email})
              </option>
            ))}{" "}
          </select>{" "}
        </div>{" "}
        <label style={checkboxStyle}>
          <input
            type="checkbox"
            checked={form.isActive}
            onChange={(e) => toggleActive(e.target.checked)}
          />
          Активно
        </label>{" "}
        <label style={checkboxStyle}>
          <input
            type="checkbox"
            checked={form.secure}
            onChange={(e) => setForm({ ...form, secure: e.target.checked })}
          />
          Использовать SSL/TLS (порт 993)
        </label>{" "}
        <label style={checkboxStyle}>
          <input
            type="checkbox"
            checked={form.rejectUnauthorized}
            onChange={(e) => setForm({ ...form, rejectUnauthorized: e.target.checked })}
          />
          Проверять сертификат сервера (отключите для самоподписанных)
        </label>{" "}
        <label style={checkboxStyle}>
          <input
            type="checkbox"
            checked={form.requireTLS}
            onChange={(e) => setForm({ ...form, requireTLS: e.target.checked })}
          />
          Требовать STARTTLS (для порта 143)
        </label>{" "}
        <label style={checkboxStyle}>
          <input
            type="checkbox"
            checked={form.markAsRead}
            onChange={(e) => setForm({ ...form, markAsRead: e.target.checked })}
          />
          Помечать прочитанными
        </label>{" "}
        {!form.markAsRead && (
          <p style={{ fontSize: 12, color: "#888", margin: 0 }}>
            Обработанные письма останутся непрочитанными на почтовом сервере. Рекомендуется
            указать папку для обработанных писем, иначе они будут заново находиться при каждой
            проверке (дубликаты задач не создаются). Приоритетное значение может задавать
            фильтр писем.
          </p>
        )}{" "}
        <div style={{ display: "flex", gap: 10, marginTop: 8, flexWrap: "wrap" }}>
          {" "}
          <button
            type="submit"
            disabled={loading}
            style={{
              padding: "10px 20px",
              borderRadius: 12,
              border: "none",
              background: "#1a1a1a",
              color: "#fff",
              fontSize: 14,
              fontWeight: 500,
              cursor: loading ? "not-allowed" : "pointer",
              opacity: loading ? 0.6 : 1,
            }}
          >
            {loading ? "Сохранение..." : "Сохранить"}
          </button>{" "}
          {settings && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={loading}
              style={{
                padding: "10px 20px",
                borderRadius: 12,
                border: "1px solid var(--border-color)",
                background: "var(--bg-card)",
                color: "#c00",
                fontSize: 14,
                cursor: loading ? "not-allowed" : "pointer",
              }}
            >
              Удалить
            </button>
          )}{" "}
        </div>{" "}
      </form>{" "}
    </div>
  );
}
