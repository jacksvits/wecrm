// Публичный блок авторизации для шапок страниц витрины, файлов и новостей.
// Гостю — кнопка «Войти»: на welans-доменах — https://welans.cc, на домене tenant'а
// (сторонние домены вроде stihlpsk.ru) — на страницу авторизации tenant'а
// (поле loginUrl публичного /api/branding → https://<slug>.welans.cc/login). Авторизованному —
// его аватарка (как на главной welans.ru: круглая, зелёный контур, инициалы при
// отсутствии фото), клик ведёт на страницу профиля https://welans.cc/profile.
// На домене welans.cc сессия известна сразу (useAuth — общий localStorage токена).
// На сторонних доменах (welans.ru, welans.click) токен недоступен — состояние узнаём
// через редирект-мост welans.cc/auth-bridge.html, результат кэшируется в localStorage
// страницы на сутки (тот же механизм, что на главной welans.ru). Ботов не редиректим.
import { useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth';

export type PublicUser = { name?: string; avatar?: string | null; token?: string } | null;

const BRIDGE_URL = 'https://welans.cc/auth-bridge.html';
const LS_KEY = 'wecrm_auth';
const TTL = 24 * 60 * 60 * 1000;
const CRM_HOST = 'welans.cc';

const vkModalIcon = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M15.684 0H8.316C1.592 0 0 1.592 0 8.316v7.368C0 22.408 1.592 24 8.316 24h7.368C22.408 24 24 22.408 24 15.684V8.316C24 1.592 22.408 0 15.684 0zm3.692 17.123h-1.744c-.66 0-.864-.525-2.05-1.727-1.033-1-1.49-1.135-1.744-1.135-.356 0-.458.102-.458.593v1.575c0 .424-.135.678-1.253.678-1.846 0-3.896-1.118-5.335-3.202C4.624 10.857 4 8.57 4 8.098c0-.254.102-.491.593-.491h1.744c.44 0 .61.203.78.678.863 2.49 2.303 4.675 2.896 4.675.22 0 .322-.102.322-.66V9.721c-.068-1.186-.695-1.287-.695-1.71 0-.203.17-.407.44-.407h2.744c.373 0 .508.203.508.643v3.473c0 .372.17.508.271.508.22 0 .407-.136.814-.542 1.254-1.406 2.151-3.574 2.151-3.574.119-.254.322-.491.763-.491h1.744c.525 0 .644.27.525.643-.22 1.017-2.354 4.031-2.354 4.031-.186.305-.254.44 0 .78.186.254.796.779 1.203 1.253.745.847 1.32 1.558 1.473 2.05.17.49-.085.744-.576.744z"/></svg>
);

function isCrmHost(): boolean {
  const h = window.location.hostname;
  return h === CRM_HOST || h.endsWith('.' + CRM_HOST);
}

function isBot(): boolean {
  return /bot|crawler|spider|slurp|yandex|duckduck|baidu|curl|wget|python|headless|lighthouse/i.test(navigator.userAgent || '');
}

function cacheAuth(rec: { ts: number; user: PublicUser }) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(rec)); } catch { /* ignore */ }
}

// Публичная авторизация: мост отдаёт профиль И токен — витринные домены сохраняют
// токен в localStorage, авторизованные запросы (комментарии) работают отовсюду
export function usePublicUser(): PublicUser | undefined {
  const [bridgeUser, setBridgeUser] = useState<PublicUser | undefined>(undefined);
  const crmHost = isCrmHost();
  const { user } = useAuth();
  useEffect(() => {
    if (crmHost) return; // сессия известна из useAuth
    // 1) вернулись с моста — ответ в хэше адреса
    if (window.location.hash.indexOf('#wecrm-user=') === 0) {
      let u: PublicUser = null;
      try {
        u = JSON.parse(decodeURIComponent(escape(atob(window.location.hash.substring(12)))));
      } catch { u = null; }
      // Токен — в стандартное место api-клиента; в кэш профиля не кладём
      if (u && typeof u.token === 'string' && u.token) {
        localStorage.setItem('token', u.token);
        const { token: _t, ...profile } = u;
        u = profile;
      }
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      cacheAuth({ ts: Date.now(), user: u });
      setBridgeUser(u);
      return;
    }
    if (window.location.hash === '#wecrm-guest') {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      cacheAuth({ ts: Date.now(), user: null });
      setBridgeUser(null);
      return;
    }
    // 2) свежий кэш — работаем без редиректа
    try {
      const c = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
      if (c && Date.now() - c.ts < TTL) { setBridgeUser(c.user ?? null); return; }
    } catch { /* ignore */ }
    // 3) ботов не трогаем — им всегда обычная страница
    if (isBot()) { setBridgeUser(null); return; }
    // 4) состояние неизвестно — один редирект на мост и обратно
    window.location.replace(BRIDGE_URL + '?back=' + encodeURIComponent(window.location.href.split('#')[0]));
  }, [crmHost]);
  if (crmHost) return user ?? null;
  return bridgeUser;
}

export default function PublicAuthArea({ mobile = false, avatarModal = false }: { mobile?: boolean; avatarModal?: boolean }) {
  const user = usePublicUser();
  const crmHost = isCrmHost();
  const { refreshUser } = useAuth();
  const [loginOpen, setLoginOpen] = useState(false);
  const [loginVal, setLoginVal] = useState('');
  const [passVal, setPassVal] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginErr, setLoginErr] = useState('');
  const [vkActive, setVkActive] = useState(false);
  const [vkLoading, setVkLoading] = useState(false);
  // Пока окно входа открыто — проверяем, активирован ли у текущего тенанта плагин «ВК авторизация»
  useEffect(() => {
    if (!loginOpen) return;
    fetch('/api/vk/config')
      .then(r => (r.ok ? r.json() : null))
      .then(d => setVkActive(!!(d && d.appId && d.active === true)))
      .catch(() => setVkActive(false));
  }, [loginOpen]);
  // URL авторизации tenant'а со сторонних доменов (кнопка «Войти») — из публичного брендинга
  const [tenantLoginUrl, setTenantLoginUrl] = useState<string | null>(null);
  useEffect(() => {
    if (crmHost) return;
    fetch('/api/branding', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => setTenantLoginUrl(b && b.loginUrl ? String(b.loginUrl) : null))
      .catch(() => { /* остаётся дефолт https://welans.cc */ });
  }, [crmHost]);
  // Состояние сессии ещё неизвестно — готовится редирект на мост
  if (user === undefined) return null;
  const submitModalLogin = async (e: any) => {
    e.preventDefault();
    if (!loginVal.trim() || !passVal) { setLoginErr('Введите логин/email и пароль'); return; }
    setLoginBusy(true); setLoginErr('');
    try {
      // Прямой запрос без общего перехватчика 401 (иначе неверный пароль перезагружал бы страницу)
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: loginVal.trim(), password: passVal }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) {
        setLoginErr(!res.ok && data?.error && data.error !== 'Invalid credentials' ? data.error : 'Неверный логин или пароль');
        return;
      }
      localStorage.setItem('token', data.token);
      setLoginOpen(false); setPassVal(''); setLoginVal('');
      try { await refreshUser(); } catch { window.location.reload(); }
    } catch {
      setLoginErr('Ошибка соединения. Попробуйте ещё раз');
    } finally { setLoginBusy(false); }
  };

  const handleModalVKLogin = async () => {
    setVkLoading(true); setLoginErr('');
    try {
      const res = await fetch('/api/vk/login-url?host=' + encodeURIComponent(window.location.origin));
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setLoginErr(data.error || 'Вход через VK временно недоступен');
        setVkLoading(false);
        return;
      }
      window.location.href = data.url;
    } catch (err: any) {
      setLoginErr(err?.message || 'Ошибка входа через VK');
      setVkLoading(false);
    }
  };

  const loginModal = loginOpen && (
    <div onClick={() => !loginBusy && setLoginOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18 }}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 380, background: 'var(--bg-card, #fff)', color: 'var(--text-primary, #111)', borderRadius: 20, padding: 22, boxShadow: '0 24px 60px rgba(0,0,0,0.35)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <div style={{ fontSize: 20, fontWeight: 800 }}>Вход</div>
          <button type="button" onClick={() => setLoginOpen(false)} style={{ border: 'none', background: 'transparent', fontSize: 20, cursor: 'pointer', color: 'var(--text-muted)', lineHeight: 1 }}>✕</button>
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>Войдите, чтобы видеть баланс баллов и оформлять заказы быстрее</div>
        <form onSubmit={submitModalLogin}>
          <div style={{ marginBottom: 12 }}>
            <label style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 5 }}>Логин или email</label>
            <input value={loginVal} onChange={e => setLoginVal(e.target.value)} autoComplete="username" autoFocus placeholder="Введите логин или email" style={{ width: '100%', padding: '11px 12px', borderRadius: 10, border: '1px solid var(--border-color)', fontSize: 15, boxSizing: 'border-box', background: 'var(--bg-card)', color: 'var(--text-primary)' }} />
          </div>
          <div style={{ marginBottom: 14 }}>
            <label style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 5 }}>Пароль</label>
            <div style={{ position: 'relative' }}>
              <input value={passVal} onChange={e => setPassVal(e.target.value)} type={showPass ? 'text' : 'password'} autoComplete="current-password" placeholder="Введите пароль" style={{ width: '100%', padding: '11px 44px 11px 12px', borderRadius: 10, border: '1px solid var(--border-color)', fontSize: 15, boxSizing: 'border-box', background: 'var(--bg-card)', color: 'var(--text-primary)' }} />
              <button type="button" onClick={() => setShowPass(p => !p)} aria-label="Показать пароль" style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 15, color: 'var(--text-muted)' }}>{showPass ? '🙈' : '👁'}</button>
            </div>
          </div>
          {loginErr && <div style={{ color: '#dc2626', fontSize: 13, marginBottom: 12 }}>{loginErr}</div>}
          <button type="submit" disabled={loginBusy} style={{ width: '100%', padding: '12px 16px', borderRadius: 12, border: 'none', background: 'linear-gradient(135deg, #007aff 0%, #5856d6 50%, #af52de 100%)', color: '#fff', fontSize: 15, fontWeight: 700, cursor: loginBusy ? 'default' : 'pointer', opacity: loginBusy ? 0.7 : 1, boxShadow: '0 4px 16px rgba(0,122,255,0.3)' }}>
            {loginBusy ? 'Вход...' : 'Войти'}
          </button>
        </form>
        {vkActive && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '14px 0 12px', color: 'var(--text-muted)', fontSize: 12 }}>
              <span style={{ flex: 1, height: 1, background: 'var(--border-color)' }} />или<span style={{ flex: 1, height: 1, background: 'var(--border-color)' }} />
            </div>
            <button type="button" onClick={handleModalVKLogin} disabled={vkLoading} className="login-btn-vk"
              style={{ marginTop: 0, padding: '12px 14px', borderRadius: 12, justifyContent: 'center', gap: 8, boxShadow: '0 4px 14px rgba(0,119,255,0.22)' }}>
              {vkModalIcon}
              <span>{vkLoading ? 'Перенаправление...' : 'Войти через VK'}</span>
            </button>
          </>
        )}
        <div style={{ textAlign: 'center', marginTop: 14, fontSize: 13 }}>
          <a href="/?register=1" style={{ color: '#007aff', textDecoration: 'none' }}>Создать аккаунт</a>
        </div>
      </div>
    </div>
  );

  if (!user) {
    // На мобильной витрине — круглая аватарка с открытием модального окна авторизации поверх страницы
    if ((avatarModal || mobile) && crmHost) {
      return (
        <>
          <button type="button" onClick={() => { setLoginErr(''); setLoginOpen(true); }} aria-label="Войти" title="Войти" style={{
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            width: 40, height: 40, borderRadius: '50%', border: '2px solid #cbd5e1',
            background: 'var(--bg-secondary, #f1f5f9)', cursor: 'pointer', padding: 0, flexShrink: 0, boxSizing: 'border-box',
          }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
          </button>
          {loginModal}
        </>
      );
    }
    // Кнопка «Войти» — в стиле кнопки «Войти» на публичной странице каталога
    const loginBtnStyle: React.CSSProperties = {
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: mobile ? '8px 16px' : '10px 20px', borderRadius: 12, whiteSpace: 'nowrap',
      border: '1px solid rgba(120,180,255,0.40)',
      background: 'linear-gradient(135deg, #007aff 0%, #5856d6 50%, #af52de 100%)',
      color: '#fff', fontSize: 14, fontWeight: 600, textDecoration: 'none',
      boxShadow: '0 4px 20px rgba(0,122,255,0.35), inset 0 1px 0 rgba(255,255,255,0.25)',
    };
    const loginHref = crmHost || !tenantLoginUrl ? 'https://welans.cc/' : tenantLoginUrl;
    return <a href={loginHref} style={loginBtnStyle}>Войти</a>;
  }
  const avatarUrl = user.avatar
    ? (String(user.avatar).indexOf('http') === 0 ? user.avatar : 'https://welans.cc' + user.avatar)
    : '';
  const initials = (user.name || 'U').trim().split(/\s+/).map((w) => w.charAt(0)).slice(0, 2).join('').toUpperCase();
  return (
    <a
      href="https://welans.cc/profile"
      title={(user.name ? user.name + ' — ' : '') + 'Профиль'}
      aria-label="Профиль"
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 40, height: 40, borderRadius: '50%', border: '2px solid #22c55e',
        overflow: 'hidden', background: '#00b300', textDecoration: 'none',
        boxSizing: 'border-box', flexShrink: 0,
      }}
    >
      {avatarUrl
        ? <img src={avatarUrl} alt={user.name || 'Профиль'} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        : <span style={{ color: '#fff', fontSize: 14, fontWeight: 700, lineHeight: 1 }}>{initials}</span>}
    </a>
  );
}
