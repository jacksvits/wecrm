import { useEffect, useState } from "react";
import { api } from "../api/client";
import { useAuth } from "../hooks/useAuth";
import { useCall } from "../context/CallContext";
import { useConference } from "../context/ConferenceContext";
import { WebCall, CallConference } from "../types";
import { Avatar } from "./Avatar";

// История аудио/видеозвонков и видеоконференций текущего пользователя.
// Повторный звонок — кнопками 📞/🎥 прямо из строки истории; конференцию
// можно начать заново кнопкой из строки.

function formatDuration(sec: number) {
  if (!sec) return "";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? `${m} мин ${s} сек` : `${s} сек`;
}

export function CallHistory() {
  const { user: currentUser } = useAuth();
  const { startCall } = useCall();
  const { startConference } = useConference();
  const [calls, setCalls] = useState<WebCall[]>([]);
  const [confs, setConfs] = useState<CallConference[]>([]);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    Promise.all([
      api.calls.list(100).catch(() => [] as WebCall[]),
      api.calls.conference.history().catch(() => [] as CallConference[]),
    ]).then(([c, cf]) => {
      setCalls(c);
      setConfs(cf);
      setLoading(false);
    });
  };

  useEffect(load, []);

  // Единая лента: звонки и конференции, свежие первыми
  const rows: Array<{ kind: "call"; data: WebCall } | { kind: "conf"; data: CallConference }> = [
    ...calls.map((c) => ({ kind: "call" as const, data: c })),
    ...confs.map((c) => ({ kind: "conf" as const, data: c })),
  ].sort((a, b) => new Date(b.data.createdAt).getTime() - new Date(a.data.createdAt).getTime());

  const statusMeta: Record<string, { icon: string; color: string; label: string }> = {
    ended: { icon: "✓", color: "#2e7d32", label: "Состоялся" },
    missed: { icon: "↷", color: "#c62828", label: "Пропущенный" },
    rejected: { icon: "✕", color: "#c62828", label: "Отклонён" },
    cancelled: { icon: "◌", color: "var(--text-muted)", label: "Отменён" },
    busy: { icon: "⚡", color: "#ef6c00", label: "Занято" },
    ringing: { icon: "…", color: "var(--text-muted)", label: "Вызов" },
    ongoing: { icon: "●", color: "#2e7d32", label: "Идёт" },
  };

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 18, color: "var(--text-primary)" }}>
          Звонки
        </h2>
        <button
          onClick={load}
          style={{
            background: "var(--bg-card)",
            border: "1px solid var(--border-color)",
            borderRadius: 10,
            padding: "8px 14px",
            fontSize: 13,
            cursor: "pointer",
            color: "var(--text-secondary)",
          }}
        >
          Обновить
        </button>
      </div>

      {loading && (
        <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>Загрузка…</div>
      )}

      {!loading && rows.length === 0 && (
        <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)", fontSize: 14 }}>
          Звонков пока не было
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {rows.map((row) => {
          if (row.kind === "conf") {
            return <ConferenceRow key={`conf-${row.data.id}`} conf={row.data} currentUserId={currentUser?.id} onRestart={startConference} />;
          }
          const call = row.data;
          const outgoing = call.callerId === currentUser?.id;
          const peer = outgoing ? call.callee : call.caller;
          const meta = statusMeta[call.status] || statusMeta.ended;
          return (
            <div
              key={call.id}
              style={{
                background: "var(--bg-card)",
                border: "1px solid var(--border-color)",
                borderRadius: 16,
                padding: "12px 16px",
                display: "flex",
                alignItems: "center",
                gap: 12,
                boxShadow: "var(--shadow)",
              }}
            >
              <span title={meta.label} style={{ fontSize: 14, color: meta.color, width: 18, textAlign: "center" }}>
                {meta.icon}
              </span>
              <span style={{ fontSize: 14, color: "var(--text-muted)", width: 16, textAlign: "center" }}>
                {outgoing ? "↗" : "↙"}
              </span>
              <Avatar name={peer?.name || "?"} avatar={peer?.avatar} size={36} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 500,
                    color: "var(--text-primary)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {peer?.name || "Пользователь"}
                </div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {new Date(call.createdAt).toLocaleString("ru")}
                  {call.type === "video" ? " · видео" : ""}
                  {call.status === "ended" && call.duration ? ` · ${formatDuration(call.duration)}` : ""}
                  {` · ${meta.label.toLowerCase()}`}
                </div>
              </div>
              {peer && peer.id !== currentUser?.id && (
                <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                  <button
                    onClick={() => startCall({ id: peer.id, name: peer.name, avatar: peer.avatar }, "audio")}
                    style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: 14, padding: 4 }}
                    title="Позвонить"
                  >
                    📞
                  </button>
                  <button
                    onClick={() => startCall({ id: peer.id, name: peer.name, avatar: peer.avatar }, "video")}
                    style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: 14, padding: 4 }}
                    title="Видеозвонок"
                  >
                    🎥
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Строка видеоконференции в истории: статус с точки зрения текущего
// пользователя (пропустил/отклонил/состоялась) + повторный старт конференции
function ConferenceRow({
  conf,
  currentUserId,
  onRestart,
}: {
  conf: CallConference;
  currentUserId?: string;
  onRestart: (chat: { id: string; title?: string | null }) => Promise<void>;
}) {
  const me = conf.participants.find((p) => p.userId === currentUserId);
  const joinedCount = conf.participants.filter((p) => p.status === "joined" || p.status === "left").length;

  let icon = "🎥";
  let color = "#2e7d32";
  let label = "Состоялась";
  if (conf.status === "cancelled") {
    color = "var(--text-muted)";
    label = "Отменена";
  } else if (me?.status === "missed") {
    icon = "↷";
    color = "#c62828";
    label = "Пропущена";
  } else if (me?.status === "declined") {
    icon = "✕";
    color = "#c62828";
    label = "Отклонена";
  }

  let durationStr = "";
  if (conf.startedAt && conf.endedAt) {
    durationStr = formatDuration(Math.round((new Date(conf.endedAt).getTime() - new Date(conf.startedAt).getTime()) / 1000));
  }

  const outgoing = conf.host?.id === currentUserId;

  return (
    <div
      style={{
        background: "var(--bg-card)",
        border: "1px solid var(--border-color)",
        borderRadius: 16,
        padding: "12px 16px",
        display: "flex",
        alignItems: "center",
        gap: 12,
        boxShadow: "var(--shadow)",
      }}
    >
      <span title={label} style={{ fontSize: 14, color, width: 18, textAlign: "center" }}>
        {icon}
      </span>
      <span style={{ fontSize: 14, color: "var(--text-muted)", width: 16, textAlign: "center" }}>
        {outgoing ? "↗" : "↙"}
      </span>
      <div
        style={{
          width: 36, height: 36, borderRadius: "50%", flexShrink: 0,
          background: "var(--bg-secondary)", display: "flex", alignItems: "center",
          justifyContent: "center", fontSize: 16,
        }}
      >
        👥
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: 14,
            fontWeight: 500,
            color: "var(--text-primary)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          Конференция «{conf.chatName || "Групповой чат"}»
        </div>
        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
          {new Date(conf.createdAt).toLocaleString("ru")}
          {joinedCount ? ` · ${joinedCount} участник(ов)` : ""}
          {durationStr ? ` · ${durationStr}` : ""}
          {` · ${label.toLowerCase()}`}
        </div>
      </div>
      <button
        onClick={() => onRestart({ id: conf.chatId, title: conf.chatName })}
        style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: 14, padding: 4 }}
        title="Начать конференцию заново"
      >
        🎥
      </button>
    </div>
  );
}
