import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { playMessageSound, playTaskSound } from "../lib/sound";
import { startRingtone, stopRingtone } from "../lib/callSound";
import { loadSoundSettings } from "../lib/soundSettings";

type SoundKind = "message" | "task" | "call";

const ROWS: { kind: SoundKind; label: string; hint: string }[] = [
  { kind: "message", label: "Новое сообщение", hint: "Общий чат, обсуждения задач, внешние каналы" },
  { kind: "task", label: "Новая задача", hint: "Назначение и изменения задач" },
  { kind: "call", label: "Видеовызов", hint: "Входящий аудио- и видеозвонок" },
];

// Проектные звуки уведомлений: один набор на проект. Загружает админ,
// слышат все пользователи; каждый может отключить звук в профиле.
export function SoundSettings() {
  const [sounds, setSounds] = useState<Record<SoundKind, string | null>>({ message: null, task: null, call: null });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const previewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    loadSoundSettings(true).then(setSounds).catch(() => {});
    return () => { if (previewTimer.current) clearTimeout(previewTimer.current); };
  }, []);

  const refresh = async () => {
    const s = await loadSoundSettings(true);
    setSounds(s);
  };

  const preview = (kind: SoundKind) => {
    if (kind === "message") playMessageSound(true, sounds.message);
    else if (kind === "task") playTaskSound(true, sounds.task);
    else {
      startRingtone("incoming", sounds.call);
      if (previewTimer.current) clearTimeout(previewTimer.current);
      previewTimer.current = setTimeout(() => stopRingtone(), 2600);
    }
  };

  const upload = async (kind: SoundKind, file: File) => {
    setMessage("");
    setError("");
    if (file.size > 2 * 1024 * 1024) { setError("Файл слишком большой (максимум 2 МБ)"); return; }
    setBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      await api.soundSettings.upload(kind, dataUrl);
      await refresh();
      setMessage("Звук сохранён");
    } catch (err: any) {
      setError(err.message || "Ошибка загрузки звука");
    } finally {
      setBusy(false);
    }
  };

  const reset = async (kind: SoundKind) => {
    setMessage("");
    setError("");
    setBusy(true);
    try {
      await api.soundSettings.reset(kind);
      await refresh();
      setMessage("Возвращён стандартный звук");
    } catch (err: any) {
      setError(err.message || "Ошибка сброса звука");
    } finally {
      setBusy(false);
    }
  };

  const btnStyle: React.CSSProperties = { padding: "4px 10px", borderRadius: 8, border: "1px solid var(--border-color)", background: "transparent", color: "var(--text-secondary)", fontSize: 12, cursor: "pointer" };

  return (
    <div>
      <h3 style={{ fontSize: 15, fontWeight: 600, margin: "0 0 4px" }}>Звуки уведомлений</h3>
      <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 16 }}>
        Один набор звуков на весь проект. Пользователи могут отключить звук в профиле.
      </div>
      {ROWS.map((row) => (
        <div key={row.kind} style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 0", borderTop: "1px solid var(--border-color)" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, color: "var(--text-primary)" }}>{row.label}</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{row.hint} · {sounds[row.kind] ? "свой звук" : "стандартный"}</div>
          </div>
          <button type="button" onClick={() => preview(row.kind)} disabled={busy} style={btnStyle}>Прослушать</button>
          <label style={{ ...btnStyle, opacity: busy ? 0.5 : 1 }}>
            Загрузить
            <input type="file" accept="audio/*" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(row.kind, f); }} />
          </label>
          {sounds[row.kind] && (
            <button type="button" onClick={() => reset(row.kind)} disabled={busy} style={btnStyle}>Сбросить</button>
          )}
        </div>
      ))}
      {message && <div style={{ marginTop: 10, fontSize: 13, color: "#16a34a" }}>{message}</div>}
      {error && <div style={{ marginTop: 10, fontSize: 13, color: "#dc2626" }}>{error}</div>}
    </div>
  );
}
