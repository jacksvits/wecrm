import { useEffect, useState } from "react";

// Настройки плагина «Учёт компьютеров» (WeAGENT). Плагин включает в CRM:
// «ID для агента» с кнопками установщика в карточке контакта и вкладку
// «Устройства» в карточке контакта и в обсуждении задачи.

const btnPrimaryStyle: React.CSSProperties = {
  padding: "7px 14px",
  borderRadius: 8,
  border: "1px solid #007AFF",
  background: "#007AFF",
  color: "#fff",
  fontSize: 13,
  cursor: "pointer",
};

async function apiFetch(path: string, options?: RequestInit) {
  const token = localStorage.getItem("token") || "";
  const res = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { "X-Auth-Token": token } : {}),
      ...options?.headers,
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const e: any = new Error(err.error || `HTTP ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return res.json();
}

export function ComputerSettings({ onSaved }: { onSaved?: (isActive: boolean) => void }) {
  const [isActive, setIsActive] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/api/computer-plugin/settings")
      .then((s: any) => setIsActive(!!s.isActive))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const save = async () => {
    setSaving(true);
    setSaveMsg(null);
    try {
      const s: any = await apiFetch("/api/computer-plugin/settings", {
        method: "PUT",
        body: JSON.stringify({ isActive }),
      });
      setIsActive(!!s.isActive);
      setSaveMsg("Сохранено");
      onSaved?.(!!s.isActive);
    } catch (e: any) {
      setSaveMsg(e.message || "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) return <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Загрузка…</div>;

  return (
    <div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, marginBottom: 12, cursor: "pointer" }}>
        <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
        Плагин включён: «ID для агента» с установщиком WeAGENT в контакте и вкладка «Устройства» в контакте и задачах
      </label>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button onClick={save} disabled={saving} style={btnPrimaryStyle}>{saving ? "Сохранение…" : "Сохранить"}</button>
        {saveMsg && <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{saveMsg}</span>}
      </div>
    </div>
  );
}
