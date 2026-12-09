import { useEffect, useState } from "react";
import { api } from "../api/client";
import { User } from "../types";
import { PasswordField } from './PasswordField';
interface TelegramSettingsData {
  id?: string;
  isActive: boolean;
  botToken: string;
  chatId: string;
  botUsername: string;
  webhookUrl: string;
  autoNotify: boolean;
  notifyOn: string[];
  defaultCreatorId?: string | null;
  assigneeIds: string[];
  autoCreateContact: boolean;
  autoReply: boolean;
  hasToken?: boolean;
}
export function TelegramSettings() {
  const [settings, setSettings] = useState<TelegramSettingsData | null>(null);
  const [form, setForm] = useState<TelegramSettingsData>({
    isActive: false,
    botToken: "",
    chatId: "",
    botUsername: "",
    webhookUrl: "",
    autoNotify: true,
    notifyOn: ["task", "comment"],
    defaultCreatorId: "",
    assigneeIds: [],
    autoCreateContact: true,
    autoReply: false,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testStatus, setTestStatus] = useState<string>("");
  const [myChat, setMyChat] = useState<any>(null);
  const [linkChatId, setLinkChatId] = useState("");
  const [knownChats, setKnownChats] = useState<any[]>([]);
  const [copied, setCopied] = useState(false);
  const [users, setUsers] = useState<User[]>([]);
  const [msg, setMsg] = useState("");
  const webhookUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/telegram/webhook`
      : "https://welans.cc/api/telegram/webhook";
  useEffect(() => {
    loadSettings();
    loadMyChat();
    loadUsers();
  }, []);
  const loadSettings = async () => {
    try {
      const s = await api.telegram.getSettings();
      if (s) {
        setSettings(s);
        setForm({
          isActive: s.isActive ?? false,
          botToken: "",
          chatId: s.chatId ?? "",
          botUsername: s.botUsername ?? "",
          webhookUrl: s.webhookUrl ?? "",
          autoNotify: s.autoNotify ?? true,
          notifyOn: s.notifyOn ?? ["task", "comment"],
          defaultCreatorId: s.defaultCreatorId || "",
          assigneeIds: s.assigneeIds || [],
          autoCreateContact: s.autoCreateContact ?? true,
          autoReply: s.autoReply ?? false,
        });
      }
    } catch (e) {
      console.error("Failed to load Telegram settings:", e);
    } finally {
      setLoading(false);
    }
  };
  const loadMyChat = async () => {
    try {
      const chat = await api.telegram.getMyChat();
      setMyChat(chat);
      loadKnownChats();
    } catch (e) {
      console.error("Failed to load my chat:", e);
    }
  };
  const loadKnownChats = async () => {
    try {
      const list = await api.telegram.getChats();
      setKnownChats(Array.isArray(list) ? list : []);
    } catch (e) {
      console.error("Failed to load telegram chats:", e);
    }
  };
  const loadUsers = async () => {
    try {
      const list = await api.users.list();
      setUsers(list);
    } catch (e) {
      console.error("Failed to load users:", e);
    }
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...form };
      if (!payload.botToken && settings?.hasToken) {
        delete (payload as any).botToken;
      }
      const res = await api.telegram.saveSettings(payload);
      setSettings(res);
      setMsg("Настройки Telegram сохранены");
      setTimeout(() => setMsg(""), 3000);
    } catch (err: any) {
      setMsg("Ошибка: " + err.message);
    } finally {
      setSaving(false);
    }
  };
  const toggleActive = async (checked: boolean) => {
    setForm({ ...form, isActive: checked });
    setSaving(true);
    try {
      const payload: any = { ...form, isActive: checked };
      if (!payload.botToken && settings?.hasToken) {
        delete payload.botToken;
      }
      const res = await api.telegram.saveSettings(payload);
      setSettings(res);
      setMsg(
        checked ? "Интеграция с Telegram активирована" : "Интеграция с Telegram деактивирована",
      );
      setTimeout(() => setMsg(""), 3000);
    } catch (err: any) {
      setForm({ ...form, isActive: !checked });
      setMsg("Ошибка: " + err.message);
    } finally {
      setSaving(false);
    }
  };
  const handleTest = async () => {
    if (!form.chatId) {
      setMsg("Укажите Chat ID для теста");
      return;
    }
    setTestStatus("Отправка...");
    try {
      await api.telegram.sendMessage(form.chatId, "Тестовое сообщение от WeCRM через Telegram");
      setTestStatus("Сообщение отправлено!");
      setTimeout(() => setTestStatus(""), 3000);
    } catch (err: any) {
      setTestStatus("Ошибка: " + err.message);
    }
  };
  const handleLinkChat = async () => {
    if (!linkChatId.trim()) {
      setMsg("Введите Chat ID");
      return;
    }
    try {
      await api.telegram.linkChat(linkChatId.trim());
      setMsg("Чат связан с вашим аккаунтом");
      loadMyChat();
      setLinkChatId("");
      setTimeout(() => setMsg(""), 3000);
    } catch (err: any) {
      setMsg("Ошибка: " + err.message);
    }
  };
  const copyWebhookUrl = () => {
    navigator.clipboard.writeText(webhookUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };
  const toggleNotify = (type: string) => {
    setForm((prev) => ({
      ...prev,
      notifyOn: prev.notifyOn.includes(type)
        ? prev.notifyOn.filter((t) => t !== type)
        : [...prev.notifyOn, type],
    }));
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
          {" "}
          {msg}{" "}
        </div>
      )}{" "}
      <div
        style={{ padding: 16, borderRadius: 12, background: "var(--bg-body)", marginBottom: 20 }}
      >
        {" "}
        <div style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 8 }}>
          {" "}
          Webhook URL для бота Telegram:{" "}
        </div>{" "}
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {" "}
          <code
            style={{
              flex: 1,
              padding: "8px 12px",
              background: "var(--bg-card)",
              borderRadius: 8,
              fontSize: 13,
              wordBreak: "break-all",
              border: "1px solid var(--border-color)",
            }}
          >
            {" "}
            {webhookUrl}{" "}
          </code>{" "}
          <button
            onClick={copyWebhookUrl}
            style={{
              padding: "8px 16px",
              borderRadius: 8,
              border: "1px solid var(--border-color)",
              background: "var(--bg-card)",
              cursor: "pointer",
              fontSize: 13,
              whiteSpace: "nowrap",
            }}
          >
            {" "}
            {copied ? "Скопировано!" : "Копировать"}{" "}
          </button>{" "}
        </div>{" "}
        <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8 }}>
          {" "}
          Укажите этот URL в настройках webhook вашего бота Telegram{" "}
        </div>{" "}
      </div>{" "}
      <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {" "}
        <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
          {" "}
          <input
            type="checkbox"
            checked={form.isActive}
            onChange={(e) => toggleActive(e.target.checked)}
            style={{ width: 18, height: 18 }}
          />{" "}
          <span style={{ fontSize: 14, fontWeight: 500 }}>
            Активировать интеграцию с Telegram
          </span>{" "}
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
            Bot Token
          </label>{" "}
          <PasswordField
            
            placeholder={settings?.hasToken ? "•••••••• (уже сохранён)" : "Введите Bot Token"}
            value={form.botToken}
            onChange={(e) => setForm({ ...form, botToken: e.target.value })}
            style={{
              width: "100%",
              padding: "10px 14px",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              fontSize: 14,
            }}
          />{" "}
        </div>{" "}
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
            Chat ID (для уведомлений)
          </label>{" "}
          <input
            placeholder="Например: 123456789"
            value={form.chatId}
            onChange={(e) => setForm({ ...form, chatId: e.target.value })}
            style={{
              width: "100%",
              padding: "10px 14px",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              fontSize: 14,
            }}
          />{" "}
        </div>{" "}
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
            Bot Username
          </label>{" "}
          <input
            placeholder="@your_bot"
            value={form.botUsername}
            onChange={(e) => setForm({ ...form, botUsername: e.target.value })}
            style={{
              width: "100%",
              padding: "10px 14px",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              fontSize: 14,
            }}
          />{" "}
        </div>{" "}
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
            Пользователь-автор задач по умолчанию
          </label>{" "}
          <select
            value={form.defaultCreatorId || ""}
            onChange={(e) => setForm({ ...form, defaultCreatorId: e.target.value || null })}
            style={{
              width: "100%",
              padding: "10px 14px",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              fontSize: 14,
            }}
          >
            {" "}
            <option value="">—</option>{" "}
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}{" "}
          </select>{" "}
        </div>{" "}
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
            Исполнители
          </label>{" "}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {" "}
            {users.map((u) => (
              <label
                key={u.id}
                style={{
                  fontSize: 13,
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  cursor: "pointer",
                }}
              >
                {" "}
                <input
                  type="checkbox"
                  checked={form.assigneeIds.includes(u.id)}
                  onChange={(e) => {
                    const ids = new Set(form.assigneeIds);
                    e.target.checked ? ids.add(u.id) : ids.delete(u.id);
                    setForm({ ...form, assigneeIds: Array.from(ids) });
                  }}
                />{" "}
                {u.name}{" "}
              </label>
            ))}{" "}
          </div>{" "}
        </div>{" "}
        <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
          {" "}
          <input
            type="checkbox"
            checked={form.autoCreateContact}
            onChange={(e) => setForm({ ...form, autoCreateContact: e.target.checked })}
            style={{ width: 18, height: 18 }}
          />{" "}
          <span style={{ fontSize: 14 }}>Автоматически создавать контакт</span>{" "}
        </label>{" "}
        <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
          {" "}
          <input
            type="checkbox"
            checked={form.autoNotify}
            onChange={(e) => setForm({ ...form, autoNotify: e.target.checked })}
            style={{ width: 18, height: 18 }}
          />{" "}
          <span style={{ fontSize: 14 }}>Автоматические уведомления</span>{" "}
        </label>{" "}
        <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
          {" "}
          <input
            type="checkbox"
            checked={form.autoReply}
            onChange={(e) => setForm({ ...form, autoReply: e.target.checked })}
            style={{ width: 18, height: 18 }}
          />{" "}
          <span style={{ fontSize: 14 }}>Автоматические ответы</span>{" "}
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
            Уведомлять о:
          </label>{" "}
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            {" "}
            {[
              { key: "task", label: "Задачах" },
              { key: "comment", label: "Комментариях" },
              { key: "deal", label: "Сделках" },
              { key: "chat", label: "Чате" },
            ].map(({ key, label }) => (
              <label
                key={key}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  cursor: "pointer",
                  fontSize: 14,
                }}
              >
                {" "}
                <input
                  type="checkbox"
                  checked={form.notifyOn.includes(key)}
                  onChange={() => toggleNotify(key)}
                  style={{ width: 16, height: 16 }}
                />{" "}
                {label}{" "}
              </label>
            ))}{" "}
          </div>{" "}
        </div>{" "}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
          {" "}
          <button
            type="submit"
            disabled={saving}
            style={{
              padding: "10px 24px",
              borderRadius: 12,
              border: "none",
              background: "#1a1a1a",
              color: "#fff",
              fontSize: 14,
              fontWeight: 500,
              cursor: saving ? "not-allowed" : "pointer",
              opacity: saving ? 0.7 : 1,
            }}
          >
            {" "}
            {saving ? "Сохранение..." : "Сохранить"}{" "}
          </button>{" "}
          <button
            type="button"
            onClick={handleTest}
            style={{
              padding: "10px 24px",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              background: "var(--bg-card)",
              color: "var(--text-primary)",
              fontSize: 14,
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            {" "}
            Отправить тест{" "}
          </button>{" "}
        </div>{" "}
        {testStatus && (
          <div
            style={{ fontSize: 13, color: testStatus.includes("Ошибка") ? "#dc2626" : "#16a34a" }}
          >
            {" "}
            {testStatus}{" "}
          </div>
        )}{" "}
      </form>{" "}
      <div style={{ marginTop: 32, paddingTop: 24, borderTop: "1px solid var(--border-color)" }}>
        {" "}
        <h3 style={{ fontSize: 16, fontWeight: 600, margin: "0 0 12px" }}>Мой чат Telegram</h3>{" "}
        {myChat ? (
          <div
            style={{
              padding: 12,
              borderRadius: 12,
              background: "#f0f8ff",
              border: "1px solid #cce5ff",
            }}
          >
            {" "}
            <div style={{ fontSize: 14, fontWeight: 500 }}>Чат связан</div>{" "}
            <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 4 }}>
              {" "}
              Chat ID: {myChat.chatId} {myChat.firstName && ` · ${myChat.firstName}`}{" "}
              {myChat.username && ` (@${myChat.username})`}{" "}
            </div>{" "}
          </div>
        ) : (
          <div>
            {" "}
            <div style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 10 }}>
              {" "}
              Свяжите ваш чат Telegram с аккаунтом CRM, чтобы задачи создавались от вашего
              имени{" "}
            </div>{" "}
            {knownChats.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) setLinkChatId(e.target.value);
                }}
                style={{
                  width: "100%",
                  padding: "10px 14px",
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  fontSize: 14,
                  marginBottom: 8,
                }}
              >
                {" "}
                <option value="">Выберите свой чат из списка...</option>{" "}
                {knownChats.map((c: any) => (
                  <option key={c.chatId} value={c.chatId}>
                    {" "}
                    {(c.firstName || c.lastName
                      ? `${c.firstName || ""} ${c.lastName || ""}`.trim()
                      : c.username
                        ? `@${c.username}`
                        : "Чат") + (c.user ? ` · привязан: ${c.user.name}` : "")}{" "}
                    · {c.chatId}{" "}
                  </option>
                ))}{" "}
              </select>
            )}{" "}
            <div style={{ display: "flex", gap: 8 }}>
              {" "}
              <input
                placeholder="Введите ваш Chat ID из Telegram"
                value={linkChatId}
                onChange={(e) => setLinkChatId(e.target.value)}
                style={{
                  flex: 1,
                  padding: "10px 14px",
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  fontSize: 14,
                }}
              />{" "}
              <button
                onClick={handleLinkChat}
                style={{
                  padding: "10px 20px",
                  borderRadius: 12,
                  border: "none",
                  background: "#1a1a1a",
                  color: "#fff",
                  fontSize: 14,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                {" "}
                Связать{" "}
              </button>{" "}
            </div>{" "}
          </div>
        )}{" "}
      </div>{" "}
    </div>
  );
}
