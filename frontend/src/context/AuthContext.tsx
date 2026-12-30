import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { User } from '../types';
import { api } from '../api/client';
import { setSystemTimezone } from '../lib/formatDate';
import { fetchBrandingData } from '../lib/branding';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (login: string, password: string) => Promise<User>;
  guestLogin: () => Promise<User>;
  register: (email: string, password: string, name: string, username?: string) => Promise<User>;
  logout: () => void;
  switchUser: (userId: string) => Promise<User>;
  switchBack: () => Promise<User>;
  refreshUser: () => Promise<User>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Единый вход (SSO) с портала welans.click: ссылка https://welans.cc/#sso_token=<JWT>
  // передаёт токен той же учётной записи в localStorage до первичной загрузки профиля.
  useState(() => {
    try {
      const m = (window.location.hash || '').match(/(?:^#|&)sso_token=([^&]+)/);
      if (m) {
        const tok = decodeURIComponent(m[1]);
        if (tok.split('.').length === 3) {
          localStorage.setItem('token', tok);
          localStorage.removeItem('platformTenantSwitch');
          try { sessionStorage.setItem('sso_bridge_checked', '1'); } catch { /* ignore */ }
          const u = new URL(window.location.href);
          u.hash = '';
          u.searchParams.delete('sso_bridge');
          window.history.replaceState({}, document.title, u.pathname + u.search);
        }
      }
    } catch { /* ignore invalid sso hash */ }
    // Возврат из VK OAuth: сохраняем НОВЫЙ JWT из fragment до любых запросов /api/auth/me.
    // Иначе AuthContext уходил на /me со СТАРЫМ токеном из localStorage, получал 401 и
    // перезагружал страницу — вход через VK уходил в цикл перезагрузок. Публичные
    // /join и /status обрабатывают свой OAuth-возврат самостоятельно.
    try {
      const isPublicOAuthPath = window.location.pathname.startsWith('/join/') || window.location.pathname.startsWith('/status');
      const vm = (window.location.hash || '').match(/(?:^#|&)vk_token=([^&]+)/);
      if (vm && !isPublicOAuthPath) {
        const tok = decodeURIComponent(vm[1]);
        if (tok) {
          localStorage.setItem('token', tok);
          localStorage.removeItem('platformTenantSwitch');
          const u = new URL(window.location.href);
          u.hash = '';
          u.searchParams.delete('vk_state');
          window.history.replaceState({}, document.title, u.pathname + u.search);
        }
      }
    } catch { /* ignore invalid vk hash */ }
    return true;
  });
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // «Сменить тенант»: главный админ платформы переходит в организацию по ссылке
  // вида https://<slug>.welans.cc/?switch_token=<JWT>. Сохраняем токен и метку сессии
  // до первичной загрузки пользователя, затем подчищаем адресную строку.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const switchToken = params.get('switch_token');
    if (!switchToken) return;
    localStorage.setItem('token', switchToken);
    localStorage.setItem('platformTenantSwitch', '1');
    window.history.replaceState({}, document.title, window.location.pathname);
  }, []);

  useEffect(() => {
    // Возврат с моста welans.click/sso-bridge, когда на портале сессии нет
    try {
      const p = new URLSearchParams(window.location.search);
      if (p.get('sso_bridge') === 'none') {
        sessionStorage.setItem('sso_bridge_checked', '1');
        p.delete('sso_bridge');
        const qs = p.toString();
        window.history.replaceState({}, document.title, window.location.pathname + (qs ? '?' + qs : ''));
      }
    } catch { /* sessionStorage недоступен */ }

    // Фолбэк VK ID (?vk_state=... без fragment): обмениваем state на JWT ДО запроса /me
    // со старым токеном и держим экран загрузки до завершения входа.
    const vkParams = new URLSearchParams(window.location.search);
    const vkState = vkParams.get('vk_state');
    if (vkState && !window.location.pathname.startsWith('/join/') && !window.location.pathname.startsWith('/status')) {
      let cancelled = false;
      (async () => {
        let newToken = '';
        for (let attempt = 0; attempt < 3 && !newToken; attempt++) {
          try {
            const r = await fetch('/api/vk/exchange', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ state: vkState }),
            });
            if (r.ok) {
              const d = await r.json();
              if (d?.token) newToken = String(d.token);
            }
          } catch { /* сетевой сбой — повторим */ }
          if (!newToken && attempt < 2) await new Promise((r) => setTimeout(r, 1200));
        }
        if (cancelled) return;
        if (newToken) {
          localStorage.setItem('token', newToken);
          localStorage.removeItem('platformTenantSwitch');
        } else {
          try { sessionStorage.setItem('vk_login_error', 'Сессия входа через VK устарела. Попробуйте ещё раз.'); } catch { /* ignore */ }
        }
        const clean = new URL(window.location.href);
        clean.searchParams.delete('vk_state');
        clean.hash = '';
        window.history.replaceState({}, document.title, clean.pathname + clean.search);
        if (!newToken) { setLoading(false); return; }
        api.auth.me()
          .then(setUser)
          .catch(() => {})
          .finally(() => setLoading(false));
        fetchBrandingData().then((b) => setSystemTimezone(b?.timezone || null)).catch(() => {});
      })();
      return () => { cancelled = true };
    }

    const token = localStorage.getItem('token');
    if (!token) {
      // Бесшовный вход welans.click -> welans.cc: если на портале уже открыта сессия,
      // однократно за сессию вкладки забираем её через мост, не показывая лишний раз форму входа.
      let bridged = false;
      try {
        const hostOk = window.location.hostname === 'welans.cc'; // только главный домен, поддомены организаций не трогаем
        const alreadyChecked = sessionStorage.getItem('sso_bridge_checked') === '1';
        const path = window.location.pathname;
        const skipPath =
          path.startsWith('/join/') || path.startsWith('/status') ||
          ['/register', '/org-login', '/presentation', '/tariffs', '/shop', '/vitrine', '/offer', '/privacy', '/cookies'].includes(path);
        const params = new URLSearchParams(window.location.search);
        const skipParams =
          params.has('switch_token') || params.has('token') || params.has('vk_state') || params.has('vk_error') ||
          (window.location.hash || '').includes('vk_token');
        const ssoBridgeParam = params.get('sso_bridge');
        if (hostOk && !alreadyChecked && !skipPath && !skipParams && !ssoBridgeParam) {
          sessionStorage.setItem('sso_bridge_checked', '1');
          const backUrl = 'https://welans.cc' + window.location.pathname + window.location.search;
          bridged = true;
          window.location.replace('https://welans.click/sso-bridge?back=' + encodeURIComponent(backUrl));
        }
      } catch { /* sessionStorage заблокирован — показываем обычный вход */ }
      if (!bridged) setLoading(false);
      return;
    }
    // Таймаут против «вечной загрузки» при зависшем запросе после смены сети (VPN/Wi-Fi/LTE).
    // Токен при сетевом сбое не удаляем (при 401 его очищает api-клиент).
    const timeout = setTimeout(() => setLoading(false), 10_000);
    api.auth.me()
      .then(setUser)
      .catch(() => {})
      .finally(() => {
        clearTimeout(timeout);
        setLoading(false);
      });
    // Системный часовой пояс организации — для форматирования дат/времени
    fetchBrandingData()
      .then((b) => setSystemTimezone(b?.timezone || null))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const vkToken = params.get('token');
    const vkUser = params.get('user');
    if (vkToken && vkUser) {
      try {
        const parsedUser = JSON.parse(vkUser);
        localStorage.setItem('token', vkToken);
        setUser(parsedUser);
        window.history.replaceState({}, document.title, window.location.pathname);
      } catch {
        /* ignore invalid data */
      }
    }
  }, []);

  // Сигнал видео-заставке: приложение прошло инициализацию и готово к показу
  useEffect(() => {
    if (!loading) {
      (window as any).__wecrmTrace?.('auth-ready', 'hasUser=' + !!user);
      (window as any).__wecrmAppReady = true;
      (window as any).__wecrmSplashCheck?.();
    }
  }, [loading]);

  const login = useCallback(async (login: string, password: string) => {
    const res = await api.auth.login(login, password);
    localStorage.setItem('token', res.token);
    setUser(res.user);
    return res.user;
  }, []);

  // Гостевой вход: демо-режим с правами обычного пользователя
  const guestLogin = useCallback(async () => {
    const res = await api.auth.guest();
    localStorage.setItem('token', res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (email: string, password: string, name: string, username?: string) => {
    // Реферальный код из ?ref= (сохранён на странице входа) уходит в регистрацию
    let refCode: string | undefined;
    try { refCode = localStorage.getItem('ref') || undefined; } catch { /* ignore */ }
    const res = await api.auth.register(email, password, name, username, refCode);
    localStorage.setItem('token', res.token);
    try { if (refCode) localStorage.removeItem('ref'); } catch { /* ignore */ }
    setUser(res.user);
    return res.user;
  }, []);

  // Реферальная атрибуция для потоков, где регистрация прошла не через форму
  // (VK ID, SSO-мост): после установки пользователя отправляем сохранённый ?ref=
  // на /api/referral/claim. Сервер начислит 25/25, только если аккаунт свежий
  // и ещё без пригласившего; повторы защищены advisory-lock на бэкенде.
  useEffect(() => {
    if (!user) return;
    let refCode: string | null = null;
    try { refCode = localStorage.getItem('ref'); } catch { /* ignore */ }
    if (!refCode || sessionStorage.getItem('ref_claimed') === '1') return;
    try { sessionStorage.setItem('ref_claimed', '1'); } catch { /* ignore */ }
    api.referral.claim(refCode)
      .then(() => { try { localStorage.removeItem('ref'); } catch { /* ignore */ } })
      .catch(() => {});
  }, [user]);

  const logout = useCallback(() => {
    localStorage.removeItem('token');
    setUser(null);
    window.location.href = '/';
  }, []);

  // Мультиаккаунтность: переход администратора под другой аккаунт
  const switchUser = useCallback(async (userId: string) => {
    const res = await api.auth.impersonate(userId);
    localStorage.setItem('token', res.token);
    setUser(res.user);
    window.location.href = '/';
    return res.user;
  }, []);

  // Мультиаккаунтность: возврат в свой аккаунт
  const switchBack = useCallback(async () => {
    const res = await api.auth.stopImpersonation();
    localStorage.setItem('token', res.token);
    setUser(res.user);
    window.location.href = '/';
    return res.user;
  }, []);

  // Обновление данных текущего пользователя без перезагрузки страницы
  const refreshUser = useCallback(async () => {
    const u = await api.auth.me();
    setUser(u);
    return u;
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, guestLogin, register, logout, switchUser, switchBack, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
