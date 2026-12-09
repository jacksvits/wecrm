import { useEffect, useState } from "react";
import { CameraWidget } from "./CameraWidget";
import { CameraStreamImage } from "./CameraStreamImage";
import { HiddenCamerasModal, useHiddenCameras } from "./HiddenCameras";
import { usePip } from "../pip";
import { api } from "../api/client";
import { PasswordField } from './PasswordField';

// Вкладка «Локальные» страницы «Видеорегистратор»: локальные RTSP-камеры,
// ранее — вкладка «Камеры» страницы «Директор». Сетка потоков (обновление
// раз в 10 минут принудительной сменой key у <img>), добавление/редактирование/
// удаление камер, полноэкранный просмотр и «картинка в картинке» (PiP общий
// с CameraPipOverlay через localStorage camera_pip_ids).

const cardStyle: React.CSSProperties = {
  padding: 20,
  borderRadius: 16,
  background: "var(--bg-card)",
  border: "1px solid var(--border-color)",
  boxShadow: "var(--shadow)",
  minHeight: 240,
};

export function LocalCameras() {
  const { hidden, hide, restore, restoreAll } = useHiddenCameras("local");
  const [showHidden, setShowHidden] = useState(false);
  // Полноэкранная стена 2x2 (все камеры разом)
  const [wallOpen, setWallOpen] = useState(false);
  useEffect(() => {
    if (!wallOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setWallOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [wallOpen]);
  const [cameraSettingsList, setCameraSettingsList] = useState<any[]>([]);
  const [editingCameraId, setEditingCameraId] = useState<string | null>(null);
  // Камеры в режиме «картинка в картинке» (общие с CameraPipOverlay через localStorage)
  const { active: pipActive, toggle: togglePip } = usePip();
  // Ручное обновление кадра по карточкам (кнопка ↻)
  const [cardRefresh, setCardRefresh] = useState<Record<string, number>>({});
  const [cameraDraft, setCameraDraft] = useState<any | null>(null);
  const openCameraEditor = (cam: any | null) => {
    if (cam) {
      setCameraDraft({ ...cam });
      setEditingCameraId(cam.id);
    } else {
      setCameraDraft({ label: `Видеокамера ${cameraSettingsList.length + 1}`, ip: "", port: 554, channel: "", username: "", password: "", isActive: true, isNew: true });
      setEditingCameraId("new");
    }
  };
  const [watchCamera, setWatchCamera] = useState<{ id: string; label: string } | null>(null);
  const [cameraRefreshKey, setCameraRefreshKey] = useState(0);

  useEffect(() => {
    api.camera.getSettings().then((list: any[]) => setCameraSettingsList(list)).catch(() => {});
  }, []);

  // Refresh camera streams every 10 seconds
  useEffect(() => {
    const interval = setInterval(() => setCameraRefreshKey(Date.now()), 600000);
    return () => clearInterval(interval);
  }, []);

  const activeCameras = cameraSettingsList.filter((c: any) => c.isActive !== false && !hidden.includes(String(c.id)));
  const hiddenCameras = cameraSettingsList.filter((c: any) => hidden.includes(String(c.id)));

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
        <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
          Локальные RTSP-камеры: {activeCameras.length} из {cameraSettingsList.length}
        </div>
        {activeCameras.length > 0 && (
          <button
            onClick={() => setWallOpen(true)}
            style={{
              padding: '6px 14px', borderRadius: 10, border: '1px solid var(--border-color)',
              background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 13,
              cursor: 'pointer', fontWeight: 500, whiteSpace: 'nowrap',
            }}
            title='Показать все камеры на весь экран (2x2)'
          >
            ⛶ На весь экран
          </button>
        )}
        <button
          onClick={() => openCameraEditor(null)}
          style={{
            padding: '6px 14px', borderRadius: 10, border: '1px solid var(--border-color)',
            background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 13,
            cursor: 'pointer', fontWeight: 500, whiteSpace: 'nowrap',
          }}
          title='Добавить камеру'
        >
          ＋ Добавить камеру
        </button>
        {hidden.length > 0 && (
          <button
            onClick={() => setShowHidden(true)}
            style={{
              padding: '6px 12px', borderRadius: 10, border: '1px solid var(--border-color)',
              background: 'var(--bg-card)', color: 'var(--text-muted)', fontSize: 13,
              cursor: 'pointer', whiteSpace: 'nowrap',
            }}
            title="Скрытые камеры"
          >
            ⚙️ Скрытые ({hidden.length})
          </button>
        )}
      </div>

      {cameraSettingsList.length === 0 ? (
        <div style={{ fontSize: 14, color: "var(--text-muted)" }}>
          Камеры не добавлены. Нажмите «＋ Добавить камеру», чтобы подключить локальную RTSP-камеру.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 12, marginBottom: 24 }}>
          {activeCameras.map((cam: any) => (
            <div key={cam.id} style={cardStyle}>
              <CameraWidget
                cam={cam}
                refreshKey={`${cameraRefreshKey}-${cardRefresh[cam.id] || 0}`}
                onRefresh={() => setCardRefresh((r) => ({ ...r, [cam.id]: (r[cam.id] || 0) + 1 }))}
                onEdit={() => openCameraEditor(cam)}
                pipActive={pipActive(`local:${cam.id}`)}
                onTogglePip={() => togglePip(`local:${cam.id}`, cam.label || "Видеокамера")}
                onFullscreen={() => setWatchCamera({ id: cam.id, label: cam.label })}
                onClose={() => hide(String(cam.id))}
              />
            </div>
          ))}
        </div>
      )}

      {/* Модальное окно настроек камеры */}
      {editingCameraId !== null && cameraDraft && (
        <div style={{
          position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
          background: "rgba(0,0,0,0.4)", zIndex: 100,
          display: "flex", alignItems: "center", justifyContent: "center",
          padding: "max(16px, env(safe-area-inset-top, 0)) max(16px, env(safe-area-inset-right, 0)) max(16px, env(safe-area-inset-bottom, 0)) max(16px, env(safe-area-inset-left, 0))",
        }} onClick={() => setEditingCameraId(null)}>
          <div style={{
            background: "var(--bg-card)", borderRadius: 16, padding: 24,
            width: "100%", maxWidth: 420, boxShadow: "0 20px 60px rgba(0,0,0,0.2)",
            border: "1px solid var(--border-color)",
          }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: "0 0 16px", fontSize: 16, fontWeight: 600 }}>{cameraDraft.isNew ? "Новая камера" : "Настройки камеры"}</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div>
                <label style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4, display: "block" }}>Название виджета</label>
                <input
                  type="text"
                  value={cameraDraft.label || ""}
                  onChange={(e) => setCameraDraft((d: any) => ({ ...d, label: e.target.value }))}
                  style={{
                    width: "100%", padding: "10px 12px", borderRadius: 10,
                    border: "1px solid var(--border-color)", background: "var(--bg-input)",
                    color: "var(--text-primary)", fontSize: 14,
                  }}
                />
              </div>
              <div>
                <label style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4, display: "block" }}>IP-адрес</label>
                <input
                  type="text"
                  value={cameraDraft.ip || ""}
                  onChange={(e) => setCameraDraft((d: any) => ({ ...d, ip: e.target.value }))}
                  style={{
                    width: "100%", padding: "10px 12px", borderRadius: 10,
                    border: "1px solid var(--border-color)", background: "var(--bg-input)",
                    color: "var(--text-primary)", fontSize: 14,
                  }}
                />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4, display: "block" }}>Порт RTSP</label>
                  <input
                    type="number"
                    value={cameraDraft.port || 554}
                    onChange={(e) => setCameraDraft((d: any) => ({ ...d, port: parseInt(e.target.value) || 554 }))}
                    style={{
                      width: "100%", padding: "10px 12px", borderRadius: 10,
                      border: "1px solid var(--border-color)", background: "var(--bg-input)",
                      color: "var(--text-primary)", fontSize: 14,
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4, display: "block" }}>Канал</label>
                  <input
                    type="text"
                    value={cameraDraft.channel || ""}
                    onChange={(e) => setCameraDraft((d: any) => ({ ...d, channel: e.target.value }))}
                    style={{
                      width: "100%", padding: "10px 12px", borderRadius: 10,
                      border: "1px solid var(--border-color)", background: "var(--bg-input)",
                      color: "var(--text-primary)", fontSize: 14,
                    }}
                  />
                </div>
              </div>
              <div>
                <label style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4, display: "block" }}>Логин</label>
                <input
                  type="text"
                  value={cameraDraft.username || ""}
                  onChange={(e) => setCameraDraft((d: any) => ({ ...d, username: e.target.value }))}
                  style={{
                    width: "100%", padding: "10px 12px", borderRadius: 10,
                    border: "1px solid var(--border-color)", background: "var(--bg-input)",
                    color: "var(--text-primary)", fontSize: 14,
                  }}
                />
              </div>
              <div>
                <label style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4, display: "block" }}>Пароль</label>
                <PasswordField
                  
                  value={cameraDraft.password || ""}
                  onChange={(e) => setCameraDraft((d: any) => ({ ...d, password: e.target.value }))}
                  style={{
                    width: "100%", padding: "10px 12px", borderRadius: 10,
                    border: "1px solid var(--border-color)", background: "var(--bg-input)",
                    color: "var(--text-primary)", fontSize: 14,
                  }}
                />
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={cameraDraft.isActive !== false}
                  onChange={(e) => setCameraDraft((d: any) => ({ ...d, isActive: e.target.checked }))}
                  style={{ width: 16, height: 16, accentColor: "#007AFF" }}
                />
                Камера активна
              </label>
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 20, justifyContent: "flex-end" }}>
              {!cameraDraft.isNew && (
                <button
                  onClick={async () => {
                    try {
                      if (!cameraDraft.id) return;
                      if (!window.confirm(`Удалить камеру «${cameraDraft.label}»?`)) return;
                      await api.camera.deleteCamera(cameraDraft.id);
                      setCameraSettingsList((list: any[]) => list.filter((c: any) => c.id !== cameraDraft.id));
                      if (pipActive(`local:${cameraDraft.id}`)) togglePip(`local:${cameraDraft.id}`);
                      setEditingCameraId(null);
                    } catch {}
                  }}
                  style={{
                    padding: "8px 16px", borderRadius: 10, border: "1px solid #dc2626",
                    background: "transparent", color: "#dc2626", fontSize: 13, cursor: "pointer", marginRight: "auto",
                  }}
                >Удалить</button>
              )}
              <button
                onClick={() => setEditingCameraId(null)}
                style={{
                  padding: "8px 16px", borderRadius: 10, border: "1px solid var(--border-color)",
                  background: "var(--bg-input)", color: "var(--text-primary)", fontSize: 13, cursor: "pointer",
                }}
              >Отмена</button>
              <button
                onClick={async () => {
                  try {
                    const { isNew, ...payload } = cameraDraft;
                    let saved: any;
                    if (isNew) {
                      saved = await api.camera.createCamera(payload);
                      const refreshed = await api.camera.getSettings();
                      setCameraSettingsList(refreshed);
                    } else {
                      saved = await api.camera.saveCamera(cameraDraft.id, payload);
                      setCameraSettingsList((list: any[]) => list.map((c: any) => (c.id === saved.id ? saved : c)));
                    }
                    setEditingCameraId(null);
                  } catch {}
                }}
                style={{
                  padding: "8px 16px", borderRadius: 10, border: "none",
                  background: "#007AFF", color: "#fff", fontSize: 13, cursor: "pointer", fontWeight: 500,
                }}
              >Сохранить</button>
            </div>
          </div>
        </div>
      )}

      {/* Модальный просмотр камеры (открывается двойным кликом по карточке) */}
      {/* Полноэкранная стена 2x2 */}
      {wallOpen && (
        <div style={{ position: 'fixed', inset: 0, background: '#000', zIndex: 2000, display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 14px', color: '#fff' }}>
            <b style={{ fontSize: 15 }}>Все камеры ({Math.min(activeCameras.length, 4)} из {activeCameras.length})</b>
            <button onClick={() => setWallOpen(false)} style={{ background: 'rgba(255,255,255,0.15)', border: 'none', color: '#fff', borderRadius: 8, padding: '6px 14px', fontSize: 13, cursor: 'pointer' }}>✕ Закрыть (Esc)</button>
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gridTemplateRows: 'repeat(2, minmax(0, 1fr))', gap: 4, padding: '0 4px 4px' }}>
            {activeCameras.slice(0, 4).map((cam: any) => (
              <div key={cam.id} style={{ position: 'relative', background: '#111', borderRadius: 6, overflow: 'hidden', minWidth: 0, minHeight: 0 }}>
                <CameraStreamImage cameraId={cam.id} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                <span style={{ position: 'absolute', top: 8, left: 10, color: '#fff', fontSize: 14, fontWeight: 600, textShadow: '0 1px 3px rgba(0,0,0,0.8)' }}>{cam.label || 'Камера'}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {watchCamera && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 20 }}
          onClick={() => setWatchCamera(null)}>
          <div style={{ background: "var(--bg-card)", border: "1px solid var(--border-color)", borderRadius: 12, padding: 16, width: "100%", maxWidth: 900 }}
            onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
              <div style={{ fontWeight: 600, fontSize: 16 }}>{watchCamera.label}</div>
              <button onClick={() => setWatchCamera(null)} style={{
                padding: "7px 14px", borderRadius: 8, border: "1px solid var(--border-color)",
                background: "var(--bg-card)", color: "var(--text-primary)", fontSize: 13, cursor: "pointer",
              }}>Закрыть</button>
            </div>
            <div style={{ background: "#000", borderRadius: 10, overflow: "hidden" }}>
              <CameraStreamImage
                cameraId={watchCamera.id}
                refreshKey={cameraRefreshKey}
                alt={watchCamera.label}
                style={{ width: "100%", maxHeight: "70vh", objectFit: "contain", display: "block" }}
              />
            </div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8 }}>
              MJPEG-поток локальной камеры. Обновление кадра — кнопка ↻ на карточке.
            </div>
          </div>
        </div>
      )}

      {/* Возврат скрытых камер */}
      <HiddenCamerasModal
        title="Скрытые камеры"
        items={hiddenCameras.map((c: any) => ({ id: String(c.id), label: c.label || c.ip || "Видеокамера" }))}
        open={showHidden}
        onClose={() => setShowHidden(false)}
        onRestore={(id) => restore(id)}
        onRestoreAll={restoreAll}
      />
    </div>
  );
}
