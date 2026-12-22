// Публичная страница статуса заявки по номеру: /status/:ticketNumber
// Без авторизации — для клиентов. Минимум данных (бэкенд отдаёт только безопасные поля).
// Дизайн: таймлайн прогресса, светлая/тёмная тема (переключатель + системная по умолчанию),
// 3D-наклон карточки за курсором, анимации появления.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar } from './Avatar';
import { useBrandLogo, loadBranding } from '../lib/branding';

const STATUS_LABELS: Record<string, string> = {
  open: 'Принята в работу',
  'in-progress': 'Выполняется',
  'on-hold': 'Приостановлена',
  waiting: 'Ожидает',
  done: 'Выполнена',
  completed: 'Выполнена',
  canceled: 'Отменена',
  cancelled: 'Отменена',
};

const PRIORITY_LABELS: Record<string, string> = {
  low: 'Низкий', medium: 'Средний', high: 'Высокий', urgent: 'Срочный',
};

const CSS = `
.pts-root{--pts-bg1:#f0fdf4;--pts-bg2:#f8fafc;--pts-card:#ffffff;--pts-text:#0f172a;--pts-muted:#64748b;--pts-line:#e2e8f0;--pts-shadow:rgba(2,44,34,.12);--pts-btn:#ffffff;--pts-btn-text:#0f172a}
.pts-root[data-theme="dark"]{--pts-bg1:#07120d;--pts-bg2:#0b1220;--pts-card:rgba(255,255,255,.06);--pts-text:#f1f5f9;--pts-muted:#8b93a1;--pts-line:rgba(255,255,255,.10);--pts-shadow:rgba(0,0,0,.55);--pts-btn:rgba(255,255,255,.12);--pts-btn-text:#e5e7eb}
.pts-root *{margin:0;box-sizing:border-box}
.pts-root{font-family:Inter,'Segoe UI',system-ui,sans-serif;background:linear-gradient(180deg,var(--pts-bg1) 0%,var(--pts-bg2) 60%);min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;color:var(--pts-text);transition:background .5s,color .5s;overflow-x:hidden}
.pts-blob{position:fixed;border-radius:50%;filter:blur(90px);opacity:.35;pointer-events:none;animation:pts-float 14s ease-in-out infinite}
.pts-b1{width:420px;height:420px;background:#22c55e;top:-120px;left:-120px}
.pts-b2{width:360px;height:360px;background:#0ea5e9;bottom:-140px;right:-100px;animation-delay:-7s}
.pts-root[data-theme="dark"] .pts-blob{opacity:.22}
@keyframes pts-float{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(40px,-30px) scale(1.12)}}
.pts-toggle svg{width:22px;height:22px;display:block;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.pts-toggle{width:52px;height:52px;border-radius:50%;border:1px solid var(--pts-line);background:var(--pts-btn);color:var(--pts-btn-text);cursor:pointer;box-shadow:0 8px 24px var(--pts-shadow);transition:transform .3s,background .3s;padding:0;display:flex;align-items:center;justify-content:center;text-decoration:none}
.pts-toggle:hover{transform:rotate(25deg) scale(1.08)}
.pts-stage{perspective:1200px;width:100%;max-width:520px}
.pts-card{background:var(--pts-card);border-radius:22px;box-shadow:0 25px 70px var(--pts-shadow);border:1px solid var(--pts-line);padding:38px 34px;transform-style:preserve-3d;transition:transform .35s ease,background .5s,border-color .5s;backdrop-filter:blur(14px);position:relative;overflow:hidden}
.pts-card::before{content:'';position:absolute;inset:0;background:radial-gradient(600px circle at var(--mx,50%) var(--my,50%),rgba(34,197,94,.10),transparent 45%);opacity:0;transition:opacity .3s;pointer-events:none}
.pts-card:hover::before{opacity:1}
.pts-logoimg{display:block;margin:0 auto 22px;height:65px;transform:translateZ(30px)}
.pts-actions{position:fixed;top:18px;right:18px;z-index:5;display:flex;gap:12px}
.pts-actions .pts-toggle{position:static}
.pts-link{color:inherit;text-decoration:none;border-bottom:1px dashed var(--pts-muted);transition:color .2s}
.pts-link:hover{color:var(--pts-text)}
.pts-h1{text-align:center;font-size:24px;margin-bottom:4px;transform:translateZ(45px)}
.pts-sub{text-align:center;color:var(--pts-muted);font-size:14px;margin-bottom:30px;transform:translateZ(35px)}
.pts-track{display:flex;align-items:flex-start;margin-bottom:34px;transform:translateZ(40px)}
.pts-step{flex:1;text-align:center;position:relative;opacity:0;animation:pts-rise .7s cubic-bezier(.2,.9,.3,1.4) forwards}
.pts-step:nth-child(1){animation-delay:.15s}.pts-step:nth-child(2){animation-delay:.4s}.pts-step:nth-child(3){animation-delay:.65s}
.pts-step:nth-child(4){animation-delay:.9s}.pts-step:nth-child(5){animation-delay:1.15s}.pts-step:nth-child(6){animation-delay:1.4s}
@keyframes pts-rise{from{opacity:0;transform:translateY(18px) scale(.7)}to{opacity:1;transform:translateY(0) scale(1)}}
.pts-ic{width:40px;height:40px;border-radius:50%;margin:0 auto 8px;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:700;background:var(--pts-line);color:var(--pts-muted);border:3px solid var(--pts-card);position:relative;z-index:1;transition:transform .3s}
.pts-step.done .pts-ic{background:var(--sc,#16a34a);color:var(--stc,#fff);box-shadow:0 0 0 2px var(--sc,#16a34a)}
.pts-step.current .pts-ic{animation:pts-glow 2.6s ease-in-out infinite,pts-bounce 2.6s ease-in-out infinite}
@keyframes pts-glow{0%,100%{box-shadow:0 0 0 2px var(--sc,#16a34a),0 8px 18px color-mix(in srgb,var(--sc,#16a34a) 45%,transparent)}50%{box-shadow:0 0 0 6px color-mix(in srgb,var(--sc,#16a34a) 25%,transparent),0 8px 26px color-mix(in srgb,var(--sc,#16a34a) 65%,transparent)}}
@keyframes pts-bounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
.pts-step:hover .pts-ic{transform:scale(1.15)}
.pts-step:not(:last-child)::after{content:'';position:absolute;top:20px;left:calc(50% + 24px);right:calc(-50% + 24px);height:3px;background:var(--pts-line);z-index:0;transform-origin:left;animation:pts-draw .9s ease forwards;transform:scaleX(0)}
.pts-step.done:not(:last-child)::after{background:var(--sc,#16a34a)}
.pts-step.done:nth-child(1)::after{animation-delay:.55s}.pts-step.done:nth-child(2)::after{animation-delay:.8s}
.pts-step.done:nth-child(3)::after{animation-delay:1.05s}.pts-step.done:nth-child(4)::after{animation-delay:1.3s}
.pts-step.done:nth-child(5)::after{animation-delay:1.55s}
@keyframes pts-draw{to{transform:scaleX(1)}}
.pts-t{font-size:11.5px;color:var(--pts-muted);line-height:1.25}
.pts-step.done .pts-t{color:var(--sc,#16a34a);font-weight:600}
.pts-rows{border-top:1px solid var(--pts-line);transform:translateZ(25px)}
.pts-row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:13px 2px;border-bottom:1px solid var(--pts-line);font-size:14.5px}
.pts-k{color:var(--pts-muted)}
.pts-v{font-weight:500;text-align:right}
.pts-chip{display:inline-block;font-weight:600;font-size:13px;padding:4px 12px;border-radius:999px}
.pts-foot{text-align:center;color:var(--pts-muted);font-size:12.5px;margin-top:26px;opacity:.75;transform:translateZ(20px)}
.pts-skel{border-radius:10px;background:linear-gradient(90deg,var(--pts-line) 25%,color-mix(in srgb,var(--pts-line) 55%,transparent) 50%,var(--pts-line) 75%);background-size:200% 100%;animation:pts-shimmer 1.4s infinite;height:16px;margin:14px 0}
@keyframes pts-shimmer{to{background-position:-200% 0}}
.pts-input{width:100%;padding:14px 16px;border-radius:12px;border:1px solid var(--pts-line);background:var(--pts-bg2);color:var(--pts-text);font-size:16px;outline:none;text-align:center;margin-bottom:14px}
.pts-input:focus{border-color:#16a34a}
.pts-btn{width:100%;padding:14px 16px;border-radius:12px;border:none;background:#16a34a;color:#fff;font-size:16px;font-weight:600;cursor:pointer;transition:transform .2s,box-shadow .2s}
.pts-btn:hover{transform:translateY(-2px);box-shadow:0 10px 24px rgba(22,163,74,.4)}
.pts-err{color:#ef4444;font-size:15px;text-align:center;margin-bottom:16px}
.pts-back{display:block;margin:16px auto 0;background:none;border:none;color:var(--pts-muted);cursor:pointer;font-size:13px;text-decoration:underline}
.pts-modal-overlay{position:fixed;inset:0;background:rgba(2,6,23,.55);backdrop-filter:blur(4px);z-index:50;display:flex;align-items:center;justify-content:center;padding:20px;animation:pts-fade .25s ease}
@keyframes pts-fade{from{opacity:0}to{opacity:1}}
.pts-modal{background:var(--pts-card);border:1px solid var(--pts-line);border-radius:18px;box-shadow:0 30px 80px var(--pts-shadow);max-width:380px;width:100%;padding:30px 28px;backdrop-filter:blur(16px);animation:pts-rise .35s cubic-bezier(.2,.9,.3,1.3)}
.pts-modal h2{font-size:19px;margin-bottom:4px;text-align:center}
.pts-modal .pts-msub{color:var(--pts-muted);font-size:13px;text-align:center;margin-bottom:20px}
.pts-mfield{margin-bottom:14px}
.pts-mlabel{display:block;font-size:11px;color:var(--pts-muted);text-transform:uppercase;letter-spacing:.05em;margin-bottom:5px}
.pts-minput{width:100%;padding:12px 14px;border-radius:10px;border:1px solid var(--pts-line);background:var(--pts-bg2);color:var(--pts-text);font-size:15px;outline:none}
.pts-minput:focus{border-color:#16a34a}
.pts-merr{color:#ef4444;font-size:13.5px;text-align:center;margin-bottom:12px}
.pts-mclose{position:absolute;top:10px;right:12px;background:none;border:none;color:var(--pts-muted);font-size:20px;cursor:pointer;line-height:1;padding:4px}
.pts-mwrap{position:relative}
.pts-avatarbtn{overflow:hidden;padding:0;border-radius:50%}
.pts-divider{display:flex;align-items:center;gap:12px;margin:18px 0 14px;color:var(--pts-muted);font-size:12.5px}
.pts-divider::before,.pts-divider::after{content:'';flex:1;height:1px;background:var(--pts-line)}
.pts-btn-vk{width:100%;display:flex;align-items:center;justify-content:center;gap:10px;padding:13px 16px;border-radius:12px;border:none;background:#0077FF;color:#fff;font-size:15px;font-weight:600;cursor:pointer;transition:transform .2s,box-shadow .2s}
.pts-btn-vk:hover{transform:translateY(-2px);box-shadow:0 10px 24px rgba(0,119,255,.4)}
.pts-btn-vk svg{width:20px;height:20px;fill:currentColor}
@media (prefers-reduced-motion: reduce){.pts-root *{animation:none!important;transition:none!important}}
`;

type StatusItem = { name: string; label: string; color: string; textColor: string };

export function PublicTaskStatus({ ticketNumber }: { ticketNumber: string }) {
  const navigate = useNavigate();
  const [state, setState] = useState<'loading' | 'error' | 'ok'>('loading');
  const [error, setError] = useState('');
  const [task, setTask] = useState<any>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const param = new URLSearchParams(window.location.search).get('theme');
    if (param === 'light' || param === 'dark') return param;
    const saved = localStorage.getItem('wecrm-status-theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const cardRef = useRef<HTMLDivElement>(null);
  // Брендинг тенанта: логотип из системных настроек (фолбэк — логотип проекта)
  useEffect(() => { loadBranding(); }, []);
  const brandLogo = useBrandLogo(theme === 'dark');
  const [user, setUser] = useState<any>(null);
  const [authOpen, setAuthOpen] = useState(false);

  // Возврат из VK OAuth: токен в fragment (#vk_token=) или обмен ?vk_state через API
  useEffect(() => {
    if (window.location.hash.startsWith('#vk_token=')) {
      localStorage.setItem('token', window.location.hash.slice('#vk_token='.length));
      window.location.replace(window.location.pathname);
      return;
    }
    const vkState = new URLSearchParams(window.location.search).get('vk_state');
    if (vkState) {
      fetch('/api/vk/exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: vkState }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.token) {
            localStorage.setItem('token', data.token);
            window.location.href = window.location.pathname;
          } else {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        })
        .catch(() => window.history.replaceState({}, document.title, window.location.pathname));
    }
  }, []);

  // Авторизация: если в localStorage есть токен — показываем аватар пользователя
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch('/api/auth/me', { headers: { 'X-Auth-Token': token } })
      .then(async (r) => {
        if (r.status === 401) { localStorage.removeItem('token'); return; }
        if (r.ok) setUser(await r.json());
      })
      .catch(() => {});
  }, []);
  const reducedMotion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);

  useEffect(() => {
    if (!ticketNumber) { setState('error'); setError(''); return; }
    setState('loading');
    fetch(`/api/public/task-status/${ticketNumber}`)
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || 'Ошибка загрузки');
        setTask(data);
        setState('ok');
      })
      .catch((e) => { setError(e.message || 'Ошибка загрузки'); setState('error'); });
  }, [ticketNumber]);

  const toggleTheme = () => {
    setTheme((t) => {
      const next = t === 'dark' ? 'light' : 'dark';
      localStorage.setItem('wecrm-status-theme', next);
      return next;
    });
  };

  // 3D-наклон карточки за курсором
  const onMove = (e: React.MouseEvent) => {
    const card = cardRef.current;
    if (!card || reducedMotion) return;
    const r = card.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    card.style.transform = `rotateY(${x * 14}deg) rotateX(${-y * 12}deg) translateZ(10px)`;
    card.style.setProperty('--mx', `${(x + 0.5) * 100}%`);
    card.style.setProperty('--my', `${(y + 0.5) * 100}%`);
  };
  const onLeave = () => {
    if (cardRef.current) cardRef.current.style.transform = 'rotateY(0) rotateX(0)';
  };

  const fmt = (d?: string) => (d ? new Date(d).toLocaleString('ru-RU') : '—');

  const statuses: StatusItem[] = useMemo(() => {
    const list: StatusItem[] = task?.statuses || [];
    // Текущий статус неактивен (нет в списке активных) — показываем его в конце шкалы
    if (task && task.currentStatus && !list.some((s) => s.name === task.status)) {
      return [...list, task.currentStatus];
    }
    return list;
  }, [task]);
  const currentIdx = statuses.findIndex((s) => s.name === task?.status);
  const currentStatus: StatusItem | undefined = currentIdx >= 0 ? statuses[currentIdx] : undefined;
  const chipColor = currentStatus?.color || '#16a34a';
  const chipText = currentStatus?.textColor || '#ffffff';

  return (
    <div className="pts-root" data-theme={theme}>
      <style>{CSS}</style>
      <div className="pts-blob pts-b1" /><div className="pts-blob pts-b2" />
      <div className="pts-actions">
        <a className="pts-toggle" href={`${window.location.origin}/shop`} target="_blank" rel="noreferrer" title="Витрина" aria-label="Витрина">
          <svg viewBox="0 0 24 24"><path d="M4 9 5.5 4h13L20 9"/><path d="M4 9a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0"/><path d="M5 11.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8.5"/><path d="M9.5 21v-5h5v5"/></svg>
        </a>
        {user ? (
          <a className="pts-toggle pts-avatarbtn" href="/" title={user.name || 'В CRM'} aria-label="Личный кабинет">
            <Avatar name={user.name || 'U'} avatar={user.avatar} size={52} />
          </a>
        ) : (
          <button className="pts-toggle" onClick={() => setAuthOpen(true)} title="Войти" aria-label="Войти">
            <svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          </button>
        )}
        <button className="pts-toggle" onClick={toggleTheme} title="Сменить тему" aria-label="Сменить тему">
          {theme === 'dark' ? (
            <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
          ) : (
            <svg viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>
          )}
        </button>
      </div>
      <div className="pts-stage">
        <div className="pts-card" ref={cardRef} onMouseMove={onMove} onMouseLeave={onLeave}>
          <img className="pts-logoimg" src={brandLogo} alt="WeLANS" />
          {!ticketNumber ? (
            <TicketForm onSubmit={(n) => navigate(`/status/${n}`)} />
          ) : (
            <>
              <h1 className="pts-h1">Заявка №{ticketNumber}</h1>
              <div className="pts-sub">{state === 'ok' ? task.title : ' '}</div>
              {state === 'loading' && (
                <div aria-label="Загрузка">
                  <div className="pts-skel" style={{ height: 46, marginBottom: 30 }} />
                  <div className="pts-skel" /><div className="pts-skel" /><div className="pts-skel" />
                </div>
              )}
              {state === 'error' && (
                <div>
                  <div className="pts-err">{error || 'Введите номер заявки'}</div>
                  <TicketForm onSubmit={(n) => navigate(`/status/${n}`)} />
                </div>
              )}
              {state === 'ok' && (
                <>
                  {statuses.length > 0 && currentIdx >= 0 && (
                    <div className="pts-track">
                      {statuses.map((s, i) => (
                        <div key={s.name} className={`pts-step${i <= currentIdx ? ' done' : ''}${i === currentIdx ? ' current' : ''}`}
                          style={{ ['--sc' as any]: s.color || '#16a34a', ['--stc' as any]: s.textColor || '#fff' }}>
                          <div className="pts-ic">{i < currentIdx ? '✓' : i + 1}</div>
                          <div className="pts-t">{s.label}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="pts-rows">
                    <div className="pts-row">
                      <span className="pts-k">Статус</span>
                      <span className="pts-v"><span className="pts-chip" style={{ background: chipColor, color: chipText }}>{task.statusLabel || STATUS_LABELS[task.status] || task.status}</span></span>
                    </div>
                    <div className="pts-row"><span className="pts-k">Приоритет</span><span className="pts-v">{PRIORITY_LABELS[task.priority] || task.priority}</span></div>
                    <div className="pts-row"><span className="pts-k">Принята</span><span className="pts-v">{fmt(task.createdAt)}</span></div>
                    <div className="pts-row"><span className="pts-k">Плановая дата</span><span className="pts-v">{fmt(task.dueDate)}</span></div>
                  </div>
                </>
              )}
              <div className="pts-foot"><a className="pts-link" href="https://welans.cc/present/" target="_blank" rel="noreferrer">WeLANS CRM</a> · страница статуса заявки</div>
            </>
          )}
        </div>
      </div>
      {authOpen && !user && (
        <div className="pts-modal-overlay" onClick={() => setAuthOpen(false)}>
          <div className="pts-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pts-mwrap">
              <button className="pts-mclose" onClick={() => setAuthOpen(false)} aria-label="Закрыть">×</button>
              <h2>Вход в WeLANS</h2>
              <div className="pts-msub">Авторизуйтесь, чтобы перейти в CRM</div>
              <LoginForm onSuccess={() => window.location.reload()} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Форма авторизации в модальном окне страницы статуса
function LoginForm({ onSuccess }: { onSuccess: () => void }) {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [vkConfig, setVkConfig] = useState<{ appId: number; active?: boolean } | null>(null);
  const [vkLoading, setVkLoading] = useState(false);

  // Кнопка «Войти через VK» — только если плагин VK-авторизации настроен/активирован
  useEffect(() => {
    fetch('/api/vk/config')
      .then((r) => r.json())
      .then((data) => { if (data?.appId) setVkConfig(data); })
      .catch(() => {});
  }, []);

  const handleVKLogin = async () => {
    if (!vkConfig) return;
    setVkLoading(true);
    setErr('');
    try {
      // returnHost = текущая страница: после callback вернёмся на неё же
      const res = await fetch(`/api/vk/login-url?host=${encodeURIComponent(window.location.origin + window.location.pathname)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) throw new Error(data.error || 'VK ID не настроен');
      window.location.href = data.url;
    } catch (e: any) {
      setErr(e.message || 'VK ID не настроен');
      setVkLoading(false);
    }
  };

  const submit = async () => {
    if (!login || !password || busy) return;
    setBusy(true);
    setErr('');
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login, password }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.token) throw new Error(data.error || 'Ошибка входа');
      localStorage.setItem('token', data.token);
      onSuccess();
    } catch (e: any) {
      setErr(e.message || 'Ошибка входа');
      setBusy(false);
    }
  };

  return (
    <div>
      {err && <div className="pts-merr">{err}</div>}
      <div className="pts-mfield">
        <label className="pts-mlabel">Email или логин</label>
        <input className="pts-minput" value={login} autoFocus onChange={(e) => setLogin(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      </div>
      <div className="pts-mfield">
        <label className="pts-mlabel">Пароль</label>
        <input className="pts-minput" type="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      </div>
      <button className="pts-btn" disabled={busy || !login || !password} style={{ opacity: login && password ? 1 : 0.6 }} onClick={submit}>
        {busy ? 'Вход…' : 'Войти'}
      </button>
      {vkConfig && (
        <>
          <div className="pts-divider"><span>или</span></div>
          <button type="button" className="pts-btn-vk" onClick={handleVKLogin} disabled={vkLoading}>
            <svg viewBox="0 0 24 24"><path d="M15.684 0H8.316C1.592 0 0 1.592 0 8.316v7.368C0 22.408 1.592 24 8.316 24h7.368C22.408 24 24 22.408 24 15.684V8.316C24 1.592 22.408 0 15.684 0zm3.692 17.123h-1.744c-.66 0-.864-.525-2.05-1.727-1.033-1-1.49-1.135-1.744-1.135-.356 0-.458.102-.458.593v1.575c0 .424-.135.678-1.253.678-1.846 0-3.896-1.118-5.335-3.202C4.624 10.857 4 8.57 4 8.098c0-.254.102-.491.593-.491h1.744c.44 0 .61.203.78.678.863 2.49 2.303 4.675 2.896 4.675.22 0 .322-.102.322-.66V9.721c-.068-1.186-.695-1.287-.695-1.71 0-.203.17-.407.44-.407h2.744c.373 0 .508.203.508.643v3.473c0 .372.17.508.271.508.22 0 .407-.136.814-.542 1.254-1.406 2.151-3.574 2.151-3.574.119-.254.322-.491.763-.491h1.744c.525 0 .644.27.525.643-.22 1.017-2.354 4.031-2.354 4.031-.186.305-.254.44 0 .78.186.254.796.779 1.203 1.253.745.847 1.32 1.558 1.473 2.05.17.49-.085.744-.576.744z"/></svg>
            {vkLoading ? 'Перенаправление…' : 'Войти через VK'}
          </button>
        </>
      )}
    </div>
  );
}

// Экран ввода номера заявки (/status/ без номера или заявка не найдена)
function TicketForm({ onSubmit }: { onSubmit: (n: string) => void }) {
  const [val, setVal] = useState('');
  return (
    <div>
      <h1 className="pts-h1" style={{ fontSize: 21, marginBottom: 10 }}>Проверка статуса заявки</h1>
      <div className="pts-sub">Введите номер заявки</div>
      <input
        className="pts-input"
        type="text"
        inputMode="numeric"
        value={val}
        autoFocus
        placeholder="Номер заявки, напр. 1059"
        onChange={(e) => setVal(e.target.value.replace(/\D/g, ''))}
        onKeyDown={(e) => { if (e.key === 'Enter' && val) onSubmit(val); }}
      />
      <button className="pts-btn" disabled={!val} style={{ opacity: val ? 1 : 0.6 }} onClick={() => val && onSubmit(val)}>
        Показать статус
      </button>
    </div>
  );
}
