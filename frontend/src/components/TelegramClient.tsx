/**
 * Встроенный клиент Telegram (MTProto) вместо внешнего web.telegram.org.
 * У каждого пользователя CRM — своя сессия и свой личный аккаунт Telegram.
 * App-ключи (apiId/apiHash) вводит администратор один раз.
 */
import { useState, useEffect, useRef, useCallback, type CSSProperties } from 'react';
import { isMobileKeyboard } from '../lib/keyboard';

const getToken = () => localStorage.getItem('token');
// <img>/<a> не шлют X-Auth-Token — authMiddleware принимает токен и через ?token=
const withToken = (url?: string | null): string | undefined => (url && getToken() ? `${url}${url.includes('?') ? '&' : '?'}token=${getToken()}` : undefined);
// Браузерное уведомление о новом сообщении Telegram (если разрешено)
function tgNotify(title: string, body: string) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const n = new Notification(title, { body: body.slice(0, 140) });
    n.onclick = () => { try { window.focus(); } catch { } };
    setTimeout(() => { try { n.close(); } catch { } }, 8000);
  } catch { }
}
const authHeaders = (): Record<string, string> => (getToken() ? { 'X-Auth-Token': getToken()! } : {});

async function api(path: string, options?: RequestInit) {
  const headers: Record<string, string> = {
    ...(options?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...authHeaders(),
    ...(options?.headers as Record<string, string> | undefined),
  };
  const res = await fetch(`/api/telegram-client${path}`, { ...options, headers });
  if (!res.ok) {
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      const e: any = new Error('Сервер обновляется или недоступен. Повторите через минуту.');
      e.status = res.status;
      throw e;
    }
    const err = await res.json().catch(() => ({}));
    const e: any = new Error(err.error || `HTTP ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return res.json();
}

interface TgUser { phone: string; firstName: string; lastName: string; username: string; }
interface Dialog { id: string; name: string; username: string | null; unread: number; lastMessage: string; date: number | null; photoUrl: string | null; readOutboxMaxId: number; status?: { online: boolean; until?: number | null; lastSeen?: number | null; approx?: string } | null; }
interface TgMessage { id: number; text: string; out: boolean; date: number | null; mediaType: string | null; mediaUrl: string | null; fileName?: string | null; fileSize?: number | null; mime?: string | null; }

const formatTime = (ts?: number | null) => {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  if (d.toDateString() === now.toDateString()) return `${hh}:${mi}`;
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return `Вчера ${hh}:${mi}`;
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()} ${hh}:${mi}`;
};

const formatTimeLegacy = (ts?: number | null) => {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return sameDay ? `${hh}:${mm}` : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const Avatar = ({ name, photoUrl, size = 40 }: { name: string; photoUrl?: string | null; size?: number }) => {
  const [imgErr, setImgErr] = useState(false);
  if (photoUrl && !imgErr) {
    return <img src={withToken(photoUrl)} onError={() => setImgErr(true)} alt='' style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />;
  }
  return (
    <div style={{ width: size, height: size, borderRadius: '50%', background: 'var(--accent-color)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.4, fontWeight: 700, flexShrink: 0 }}>
      {name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase() || '?'}
    </div>
  );
};

export function TelegramClient({ onClose, onUnread, onActiveDialog }: { onClose: () => void; onUnread?: (n: number) => void; onActiveDialog?: (id: string | null) => void }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [me, setMe] = useState<TgUser | null>(null);
  // логин
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [needPassword, setNeedPassword] = useState(false);
  const [phoneCodeHash, setPhoneCodeHash] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  // настройки (админ)
  const [apiId, setApiId] = useState('');
  const [apiHash, setApiHash] = useState('');
  // переписка
  const [dialogs, setDialogs] = useState<Dialog[]>([]);
  const [active, setActive] = useState<Dialog | null>(null);
  const [notifState, setNotifState] = useState<string>(() => ('Notification' in window ? Notification.permission : 'unsupported'));
  useEffect(() => { onActiveDialog?.(active?.id ?? null); }, [active, onActiveDialog]);
  const [messages, setMessages] = useState<TgMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingVoice, setPendingVoice] = useState(false);
  const [recording, setRecording] = useState<MediaRecorder | null>(null);
  const [recSec, setRecSec] = useState(0);
  const recTimer = useRef<any>(null);
  const recChunks = useRef<Blob[]>([]);
  const recStream = useRef<MediaStream | null>(null);
  const toggleRecord = async () => {
    if (recording) { try { recording.stop(); } catch { } return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recStream.current = stream;
      const mr = new MediaRecorder(stream);
      recChunks.current = [];
      mr.ondataavailable = (e: BlobEvent) => { if (e.data.size) recChunks.current.push(e.data); };
      mr.onstop = () => {
        try { clearInterval(recTimer.current); recStream.current?.getTracks().forEach(t => t.stop()); } catch { }
        const blob = new Blob(recChunks.current, { type: mr.mimeType || 'audio/webm' });
        const ext = /ogg/.test(blob.type) ? 'ogg' : /mp4|aac/.test(blob.type) ? 'm4a' : 'webm';
        const f = new File([blob], 'voice-' + Date.now() + '.' + ext, { type: blob.type });
        setPendingFile(f);
        setPendingVoice(true);
        setRecording(null);
      };
      mr.start();
      const startAt = Date.now();
      setRecSec(0);
      recTimer.current = setInterval(() => setRecSec(Math.round((Date.now() - startAt) / 1000)), 500);
      setRecording(mr);
    } catch { setError('Нет доступа к микрофону'); }
  };
  const fileInput = useRef<HTMLInputElement>(null);
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768);
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const req = () => {
      try { if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission(); } catch { }
    };
    window.addEventListener('click', req, { once: true });
    return () => window.removeEventListener('click', req);
  }, []);
  const refreshDialogs = useCallback(async () => {
    try {
      const list: Dialog[] = await api('/dialogs');
      setDialogs(list);
      setError('');
      onUnread?.(list.reduce((s, d) => s + (d.unread || 0), 0));
    } catch (e: any) {
      if (e?.status === 401) {
        setMe(null);
        setDialogs([]);
        setError(e.message);
      }
    }
  }, [onUnread]);

  const loadSession = useCallback(async () => {
    try {
      const cfg = await api('/config');
      setConfigured(cfg.configured);
      if (cfg.configured) {
        const s = await api('/session');
        if (s.loggedIn) { setMe(s.user); await refreshDialogs(); }
      }
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [refreshDialogs]);

  useEffect(() => { loadSession(); }, [loadSession]);

  useEffect(() => {
    if (!me) return;
    const t = setInterval(refreshDialogs, 20000);
    return () => clearInterval(t);
  }, [me, refreshDialogs]);

  const loadMessages = useCallback(async (d: Dialog) => {
    try { setMessages(await api(`/dialogs/${d.id}/messages`)); } catch { /* оставляем старые */ }
  }, []);

  useEffect(() => {
    if (!active) return;
    loadMessages(active);
    // помечаем диалог прочитанным (и обновляем счётчики)
    api(`/dialogs/${active.id}/read`, { method: 'POST' }).then(() => setTimeout(refreshDialogs, 800)).catch(() => {});
    const t = setInterval(() => loadMessages(active), 10000);
    return () => clearInterval(t);
  }, [active, loadMessages, refreshDialogs]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const sendCode = async () => {
    setError(''); setLoginBusy(true);
    try {
      const r = await api('/login', { method: 'POST', body: JSON.stringify({ phone }) });
      setPhoneCodeHash(r.phoneCodeHash);
    } catch (e: any) { setError(e.message); }
    finally { setLoginBusy(false); }
  };

  const verify = async () => {
    setError(''); setLoginBusy(true);
    try {
      const r = await api('/verify', { method: 'POST', body: JSON.stringify({ phone, code, phoneCodeHash, password: password || undefined }) });
      setMe(r.user); setNeedPassword(false); refreshDialogs();
    } catch (e: any) {
      if (e.status === 401 && e.message === 'NEED_PASSWORD') setNeedPassword(true);
      else setError(e.message);
    } finally { setLoginBusy(false); }
  };

  const logout = async () => {
    await api('/session', { method: 'DELETE' }).catch(() => {});
    setMe(null); setDialogs([]); setActive(null); setMessages([]);
  };

  const send = async (file?: File) => {
    if (!active || sending || (!text.trim() && !file)) return;
    setSending(true); setError('');
    try {
      if (file) {
        setUploadingFile(true);
        const fd = new FormData();
        if (text.trim()) fd.append('text', text.trim());
        fd.append('file', file);
        if (pendingVoice) { fd.append('voice', '1'); fd.append('duration', String(recSec)); }
        const res = await fetch(`/api/telegram-client/dialogs/${active.id}/messages`, { method: 'POST', headers: authHeaders(), body: fd });
        setUploadingFile(false);
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || ('Ошибка отправки файла (HTTP ' + res.status + ')'));
        }
        setText('');
        if (fileInput.current) fileInput.current.value = '';
        setPendingFile(null);
        setPendingVoice(false);
        setRecSec(0);
        await loadMessages(active);
      } else {
        await api(`/dialogs/${active.id}/messages`, { method: 'POST', body: JSON.stringify({ text: text.trim() }) });
        setText('');
        await loadMessages(active);
      }
      refreshDialogs();
    } catch (e: any) { setError(e.message); }
    finally { setSending(false); }
  };

  const saveConfig = async () => {
    setError('');
    try {
      await api('/config', { method: 'POST', body: JSON.stringify({ apiId: Number(apiId), apiHash }) });
      setConfigured(true);
    } catch (e: any) { setError(e.message); }
  };

  if (loading) return <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>Загрузка…</div>;

  const inputStyle: CSSProperties = { padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--input-bg, var(--bg-secondary))', color: 'var(--text-primary)', fontSize: 14, outline: 'none' };
  const btnStyle: CSSProperties = { padding: '10px 16px', borderRadius: 10, border: 'none', background: 'var(--accent-color)', color: '#fff', fontWeight: 600, cursor: 'pointer' };

  // Клиент не настроен администратором
  if (configured === false) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: 'var(--bg-primary)' }}>
        <div style={{ maxWidth: 420, width: '100%', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 16, padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontWeight: 700, fontSize: 18 }}>Подключение Telegram</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
            Для работы встроенного клиента нужны ключи приложения Telegram. Получите их на{' '}
            <a href='https://my.telegram.org/auth?to=apps' target='_blank' rel='noreferrer'>my.telegram.org</a>{' '}
            (API Development Tools → Create Application) и введите ниже. Это делается один раз.
          </div>
          <input value={apiId} onChange={e => setApiId(e.target.value)} placeholder='API ID (число)' inputMode='numeric' style={inputStyle} />
          <input value={apiHash} onChange={e => setApiHash(e.target.value)} placeholder='API Hash' style={inputStyle} />
          {error && <div style={{ color: '#e53935', fontSize: 13 }}>{error}</div>}
          <button onClick={saveConfig} style={btnStyle}>Сохранить</button>
        </div>
      </div>
    );
  }

  // Не авторизован: логин по номеру телефона
  if (!me) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: 'var(--bg-primary)' }}>
        <div style={{ maxWidth: 420, width: '100%', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 16, padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontWeight: 700, fontSize: 18 }}>Вход в Telegram</div>
          {!phoneCodeHash ? (
            <>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Введите номер телефона в международном формате, например +79001234567</div>
              <input value={phone} onChange={e => setPhone(e.target.value)} placeholder='+7…' style={inputStyle} autoFocus />
              <button onClick={sendCode} disabled={loginBusy || !phone.trim()} style={{ ...btnStyle, opacity: loginBusy || !phone.trim() ? 0.6 : 1 }}>Отправить код</button>
            </>
          ) : (
            <>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Код отправлен на {phone}. Введите его из сообщения Telegram{needPassword ? ' и пароль двухфакторной аутентификации' : ''}.</div>
              <input value={code} onChange={e => setCode(e.target.value)} placeholder='Код из SMS/Telegram' style={inputStyle} autoFocus />
              {needPassword && <input value={password} onChange={e => setPassword(e.target.value)} placeholder='Пароль 2FA' type='password' style={inputStyle} />}
              <button onClick={verify} disabled={loginBusy || !code.trim()} style={{ ...btnStyle, opacity: loginBusy || !code.trim() ? 0.6 : 1 }}>Войти</button>
              <button onClick={() => { setPhoneCodeHash(''); setCode(''); setPassword(''); setNeedPassword(false); }} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 13 }}>← Другой номер</button>
            </>
          )}
          {error && <div style={{ color: '#e53935', fontSize: 13 }}>{error}</div>}
        </div>
      </div>
    );
  }

  // Основной экран: диалоги + переписка
  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', background: 'var(--bg-primary)' }}>
      <div style={{ width: isMobile ? '100%' : 280, borderRight: '1px solid var(--border-color)', display: isMobile && active ? 'none' : 'flex', flexDirection: 'column', flexShrink: 0 }}>
        <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {[me.firstName, me.lastName].filter(Boolean).join(' ') || me.username || me.phone}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>личный аккаунт Telegram</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
            <button onClick={logout} title='Выйти из Telegram (отвязать аккаунт)' style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 12 }}>Выйти</button>
            <button onClick={async () => { try { const p = await Notification.requestPermission(); setNotifState(p); if (p !== 'granted') alert(p === 'denied' ? 'Уведомления запрещены браузером. Разрешите их в настройках сайта.' : 'Разрешение не выдано'); } catch { } }} title='Уведомления о новых сообщениях' aria-label='Уведомления'
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 16, lineHeight: 1, padding: '0 2px' }}>{notifState === 'granted' ? '🔔' : '🔕'}</button>
            <button onClick={onClose} title='Закрыть Telegram Web' aria-label='Закрыть'
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 20, lineHeight: 1, padding: '0 2px' }}>×</button>
          </div>
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {dialogs.length === 0 && <div style={{ padding: 16, color: 'var(--text-muted)', fontSize: 13 }}>Диалогов нет</div>}
          {dialogs.map(d => (
            <div key={d.id} onClick={() => setActive(d)}
              style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 12px', cursor: 'pointer', background: active?.id === d.id ? 'var(--bg-hover)' : 'transparent', borderBottom: '1px solid var(--border-color)' }}>
              <Avatar name={d.name} photoUrl={d.photoUrl} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    {!!d.status?.online && <span title="В сети" style={{ width: 8, height: 8, borderRadius: '50%', background: '#4caf50', flexShrink: 0 }} />}
                    <div style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</div>
                    {!!d.status && !d.status.online && !!(d.status.lastSeen || d.status.approx) && (
                      <div style={{ fontSize: 10, color: 'var(--text-muted)', flexShrink: 0 }}>
                        {d.status.lastSeen ? `был(а) ${formatTime(d.status.lastSeen)}` : d.status.approx === 'week' ? 'на неделе' : d.status.approx === 'month' ? 'на месяце' : 'недавно'}
                      </div>
                    )}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>{formatTime(d.date)}</div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.lastMessage}</div>
              </div>
              {!!d.unread && <div style={{ background: 'var(--accent-color)', color: '#fff', borderRadius: '50%', minWidth: 18, height: 18, fontSize: 11, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px' }}>{d.unread}</div>}
            </div>
          ))}
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 0, display: isMobile && !active ? 'none' : 'flex', flexDirection: 'column' }}>
        {!active ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>Выберите диалог слева</div>
        ) : (
          <>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', gap: 10 }}>
              {isMobile && (
                <button onClick={() => setActive(null)} aria-label='Назад к диалогам'
                  style={{ background: 'none', border: 'none', fontSize: 22, lineHeight: 1, cursor: 'pointer', color: 'var(--text-primary)', padding: '4px 6px' }}>←</button>
              )}
              <Avatar name={active.name} photoUrl={active.photoUrl} size={32} />
              <div style={{ fontWeight: 600, fontSize: 14 }}>{active.name}</div>
            </div>
            <div ref={listRef} style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {messages.map(m => (
                <div key={m.id} style={{ display: 'flex', justifyContent: m.out ? 'flex-end' : 'flex-start' }}>
                  <div style={{ maxWidth: isMobile ? '85%' : '70%', padding: '8px 12px', borderRadius: 12, background: m.out ? 'var(--accent-color)' : 'rgba(128,128,128,0.16)', color: m.out ? '#fff' : 'var(--text-primary)', border: m.out ? '1px solid transparent' : '1px solid rgba(128,128,128,0.25)', fontSize: isMobile ? 16 : 14, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                    {m.mediaType === 'photo' && <img src={withToken(m.mediaUrl)} alt='' style={{ maxWidth: '100%', borderRadius: 8, display: 'block', marginBottom: m.text ? 6 : 0 }} />}
                    {m.mediaType === 'video' && <video controls src={withToken(m.mediaUrl)} style={{ maxWidth: '100%', borderRadius: 8, display: 'block', marginBottom: m.text ? 6 : 0 }} />}
                    {m.mediaType === 'file' && !!m.mime && m.mime.startsWith('audio/') && (
                      <audio controls preload='metadata' src={withToken(m.mediaUrl)} style={{ width: '100%', minWidth: 180, display: 'block', marginBottom: m.text ? 6 : 0 }} />
                    )}
                    {(m.mediaType === 'file' || m.mediaType === 'other') && (
                      <a href={withToken(m.mediaUrl)} target='_blank' rel='noreferrer' style={{ color: 'inherit', display: 'block', marginBottom: m.text ? 6 : 0, wordBreak: 'break-all' }}>
                        📄 {m.fileName || 'Файл'}{m.fileSize ? ` (${m.fileSize > 1048576 ? (m.fileSize / 1048576).toFixed(1) + ' МБ' : Math.round(m.fileSize / 1024) + ' КБ'})` : ''}
                      </a>
                    )}
                    {m.text}
                    <div style={{ fontSize: 10, opacity: 0.7, textAlign: 'right', marginTop: 2 }}>
                      {formatTime(m.date)}
                      {m.out && <span style={{ marginLeft: 4 }}>{m.id <= (dialogs.find(d => d.id === active?.id)?.readOutboxMaxId || 0) ? '✓✓' : '✓'}</span>}
                    </div>
                  </div>
                </div>
              ))}
              {messages.length === 0 && <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>Сообщений нет</div>}
            </div>
                        {pendingFile && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', fontSize: 13, color: 'var(--text-primary)', borderTop: '1px solid var(--border-color)' }}>
                <span>📎 {pendingFile.name}{pendingFile.size > 1048576 ? ' (' + (pendingFile.size / 1048576).toFixed(1) + ' МБ)' : ' (' + Math.max(1, Math.round(pendingFile.size / 1024)) + ' КБ)'}</span>
                <button onClick={() => { setPendingFile(null); if (fileInput.current) fileInput.current.value = ''; }} aria-label='Убрать файл'
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 16, lineHeight: 1 }}>×</button>
              </div>
            )}
<div style={{ padding: '10px 12px', borderTop: '1px solid var(--border-color)', display: 'flex', gap: 8, alignItems: 'center' }}>
              <input ref={fileInput} type='file' style={{ display: 'none' }} onChange={e => setPendingFile(e.target.files?.[0] || null)} />
              {recording ? (
                <button onClick={toggleRecord} title='Остановить и прикрепить голосовое' style={{ ...btnStyle, padding: '8px 12px', background: '#e53935', color: '#fff' }}>■ {recSec}с</button>
              ) : (
                <button onClick={toggleRecord} title='Записать голосовое' style={{ ...btnStyle, padding: '8px 12px', background: 'var(--bg-hover)', color: 'var(--text-primary)' }}>🎤</button>
              )}
              <button onClick={() => fileInput.current?.click()} title='Прикрепить файл' style={{ ...btnStyle, padding: '8px 12px', background: 'var(--bg-hover)', color: 'var(--text-primary)' }}>📎</button>
              <textarea value={text} onChange={e => setText(e.target.value)} onKeyDown={e => {
                // На телефоне Enter переносит строку, отправка только кнопкой
                if (e.key === 'Enter' && !e.shiftKey && !isMobileKeyboard()) { e.preventDefault(); send(); }
              }} enterKeyHint="enter" rows={Math.min(4, Math.max(1, text.split('\n').length))} placeholder='Сообщение…' style={{ ...inputStyle, flex: 1, resize: 'none', fontFamily: 'inherit', lineHeight: 1.4, boxSizing: 'border-box', maxHeight: 110 }} />
              <button onClick={() => send(pendingFile || undefined)} disabled={sending || uploadingFile || (!text.trim() && !pendingFile)} style={{ ...btnStyle, opacity: sending || uploadingFile || (!text.trim() && !pendingFile) ? 0.6 : 1 }}>➤</button>
            </div>
            {(uploadingFile || sending) && <div style={{ padding: '4px 12px', color: 'var(--text-muted)', fontSize: 12 }}>{uploadingFile ? 'Отправка файла…' : 'Отправка…'}</div>}
            {error && <div style={{ padding: '6px 12px', color: '#e53935', fontSize: 12 }}>{error}</div>}
          </>
        )}
      </div>
    </div>
  );
}
