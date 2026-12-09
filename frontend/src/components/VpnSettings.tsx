import { useEffect, useState } from "react";
import { api } from "../api/client";
import { PasswordField } from './PasswordField';
interface VpnSettingsData {
  id?: string;
  isActive: boolean;
  hasSubscriptionUrl?: boolean;
  lastConfigAt?: string;
}
export function VpnSettings() {
  const [settings, setSettings] = useState<VpnSettingsData | null>(null);
  const [subscriptionUrl, setSubscriptionUrl] = useState("");
  const [isActive, setIsActive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState("");
  const [testResult, setTestResult] = useState("");
  useEffect(() => {
    loadSettings();
  }, []);
  const loadSettings = async () => {
    try {
      const s = await api.vpn.getSettings();
      if (s) {
        setSettings(s);
        setIsActive(s.isActive ?? false);
      }
    } catch (e) {
      console.error("Failed to load VPN settings:", e);
    } finally {
      setLoading(false);
    }
  };
  const save = async (active: boolean) => {
    if (!subscriptionUrl && !settings?.hasSubscriptionUrl) {
      setMsg("Укажите ссылку подписки VPN");
      return;
    }
    setSaving(true);
    try {
      const res = await api.vpn.saveSettings({
        isActive: active,
        subscriptionUrl: subscriptionUrl || undefined,
      });
      setSettings(res);
      setSubscriptionUrl("");
      setIsActive(res.isActive);
      setMsg(
        res.configError
          ? "Сохранено, но конфиг не применён: " + res.configError
          : active
            ? "VPN-прокси активен" + (res.server ? ", сервер: " + res.server : "")
            : "VPN-прокси отключён",
      );
      setTimeout(() => setMsg(""), 5000);
    } catch (err: any) {
      setMsg("Ошибка: " + err.message);
    } finally {
      setSaving(false);
    }
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await save(isActive);
  };
  const handleTest = async () => {
    setTesting(true);
    setTestResult("Проверка...");
    try {
      const r = await api.vpn.test();
      setTestResult(
        r.telegramReachable
          ? "Связь OK, серверов в подписке: " + r.servers
          : "Прокси не отвечает, серверов в подписке: " + r.servers,
      );
    } catch (err: any) {
      setTestResult("Ошибка: " + err.message);
    } finally {
      setTesting(false);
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
            background:
              msg.includes("Ошибка") || msg.includes("не применён") ? "#fee2e2" : "#dcfce7",
            marginBottom: 16,
            fontSize: 14,
          }}
        >
          {" "}
          {msg}{" "}
        </div>
      )}{" "}
      <div
        style={{
          padding: 16,
          borderRadius: 12,
          background: "var(--bg-body)",
          marginBottom: 20,
          fontSize: 13,
          color: "var(--text-secondary)",
          lineHeight: 1.6,
        }}
      >
        {" "}
        Поднимает локальный VPN-прокси (контейнер sing-box) по подписке. Через него бэкенд ходит к
        Telegram API, когда прямой доступ к api.telegram.org заблокирован. Остальной трафик CRM
        прокси не затрагивает.{" "}
      </div>{" "}
      <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {" "}
        <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
          {" "}
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => {
              setIsActive(e.target.checked);
              save(e.target.checked);
            }}
            disabled={saving}
            style={{ width: 18, height: 18 }}
          />{" "}
          <span style={{ fontSize: 14, fontWeight: 500 }}>Активировать прокси через VPN</span>{" "}
        </label>{" "}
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
            Ссылка подписки VPN (vless)
          </label>{" "}
          <PasswordField
            
            placeholder={
              settings?.hasSubscriptionUrl
                ? "•••••••• (уже сохранена)"
                : "https://sub.example.com/..."
            }
            value={subscriptionUrl}
            onChange={(e) => setSubscriptionUrl(e.target.value)}
            style={{
              width: "100%",
              padding: "10px 14px",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              fontSize: 14,
            }}
          />{" "}
        </div>{" "}
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {" "}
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
              cursor: "pointer",
            }}
          >
            {" "}
            {saving ? "Сохранение..." : "Сохранить"}{" "}
          </button>{" "}
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            style={{
              padding: "10px 20px",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              background: "var(--bg-card)",
              fontSize: 14,
              cursor: "pointer",
            }}
          >
            {" "}
            {testing ? "Проверка..." : "Проверить связь"}{" "}
          </button>{" "}
        </div>{" "}
        {testResult && (
          <div
            style={{
              fontSize: 13,
              color: testResult.startsWith("Связь OK") ? "#16a34a" : "var(--text-secondary)",
            }}
          >
            {testResult}
          </div>
        )}{" "}
        {settings?.lastConfigAt && (
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            {" "}
            Конфиг прокси обновлён: {new Date(settings.lastConfigAt).toLocaleString()}{" "}
          </div>
        )}{" "}
      </form>{" "}
    </div>
  );
}
