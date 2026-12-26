// Публичная страница входа в групповой чат по ссылке-приглашению (/join/<code>).
// Вход либо по имени без регистрации в CRM, либо через «ВК» (если плагин ВК авторизации активен у тенанта).
// После входа рендерит полноценный ChatRoom в standalone-режиме (без CRM-меню и Layout).
import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ChatRoom } from './ChatRoom';
import { useAuth } from '../hooks/useAuth';
import type { ChatSummary } from '../types';

interface InviteInfo {
  chatId: string;
  title: string;
  avatar?: string | null;
  memberCount: number;
}

const GREEN = '#2e7d6b';
const VK_BLUE = '#0077ff';

export function GroupInvitePage() {
  const location = useLocation();
  const code = decodeURIComponent(location.pathname.replace(/^\/join\/?/, '').split('/')[0] || '');
  const { user, refreshUser } = useAuth();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loadError, setLoadError] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [chat, setChat] = useState<ChatSummary | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [vkAvailable, setVkAvailable] = useState(false);
  const [vkBusy, setVkBusy] = useState(false);
  const [exiting, setExiting] = useState(false);

  const loadMyGroupChat = useCallback(async (token: string, groupId: string): Promise<ChatSummary | null> => {
    const r = await fetch('/api/chat/chats', { headers: { 'X-Auth-Token': token } });
    if (!r.ok) return null;
    const list = await r.json();
    if (!Array.isArray(list)) return null;
    return list.find((c: ChatSummary) => c.id === groupId) || null;
  }, []);

  // Загрузка карточки группы + обработка возврата из VK OAuth + авто-вход действующего участника
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // 1. Если пришли обратно от VK OAuth — достаём токен из #vk_token или меняем ?vk_state через /api/vk/exchange
        const hash = window.location.hash || '';
        const qs = new URLSearchParams(window.location.search);
        const vkState = qs.get('vk_state');
        const vkErr = qs.get('vk_error');
        let vkToken: string | null = hash.startsWith('#vk_token=') ? hash.slice('#vk_token='.length) : null;
        if (vkToken || vkState || vkErr) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
        if (!vkToken && vkState) {
          try {
            const er = await fetch('/api/vk/exchange', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ state: vkState }),
            });
            const ed = await er.json();
            if (er.ok && ed.token) vkToken = ed.token;
            else if (!cancelled) setError('Сессия входа через ВК устарела — попробуйте ещё раз');
          } catch {
            if (!cancelled) setError('Ошибка завершения входа через ВК — попробуйте ещё раз');
          }
        }

        // 2. Карточка группы
        const r = await fetch(`/api/public/chat-invite/${encodeURIComponent(code)}`);
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Приглашение недействительно');
        if (cancelled) return;
        setInfo(d);

        // 3. Кнопка «Войти через ВК» — только если плагин ВК авторизации активен у тенанта
        fetch('/api/vk/config')
          .then(rr => (rr.ok ? rr.json() : null))
          .then(v => { if (!cancelled && v && v.appId && v.active === true) setVkAvailable(true); })
          .catch(() => {});

        // 4. Возврат из ВК: вступаем в эту группу под VK-профилем и сразу открываем чат
        if (vkToken && !cancelled) {
          try {
            const jr = await fetch(`/api/public/chat-invite/${encodeURIComponent(code)}/join`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Auth-Token': vkToken },
              body: JSON.stringify({ name: '' }),
            });
            const jd = await jr.json();
            if (!jr.ok) throw new Error(jd.error || 'Не удалось вступить в группу');
            const useToken = jd.token || vkToken;
            localStorage.setItem('token', useToken);
            try { await refreshUser(); } catch { /* профиль подгрузится при рендере */ }
            const ch = await loadMyGroupChat(useToken, d.chatId);
            if (ch && !cancelled) setChat(ch);
            else if (!cancelled) setError('Не удалось открыть групповой чат — попробуйте войти по имени');
          } catch (e: any) {
            if (!cancelled) setError(e.message || 'Не удалось войти в группу через ВК');
          }
          return;
        }
        if (vkErr && !cancelled) setError('Не удалось войти через ВК — попробуйте ещё раз или укажите имя ниже');

        // 5. Обычный авто-вход: если этот браузер уже состоит в группе
        const tok = localStorage.getItem('token');
        if (tok) {
          const existing = await loadMyGroupChat(tok, d.chatId);
          if (existing && !cancelled) {
            try { await refreshUser(); } catch { /* ignore */ }
            if (!cancelled) setChat(existing);
          }
        }
      } catch (e: any) {
        if (!cancelled) setLoadError(e.message || 'Не удалось загрузить приглашение');
      } finally {
        if (!cancelled) setCheckingSession(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, loadMyGroupChat]);

  const handleJoin = async () => {
    const clean = name.trim();
    if (!clean) { setError('Укажите ваше имя'); return; }
    setBusy(true);
    setError('');
    try {
      const tok = localStorage.getItem('token');
      const r = await fetch(`/api/public/chat-invite/${encodeURIComponent(code)}/join`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(tok ? { 'X-Auth-Token': tok } : {}),
        },
        body: JSON.stringify({ name: clean }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Не удалось войти в группу');
      if (d.existingAccount) {
        window.location.href = '/chat';
        return;
      }
      localStorage.setItem('token', d.token);
      await refreshUser();
      const ch = await loadMyGroupChat(d.token, d.chatId);
      if (!ch) throw new Error('Чат группы не найден после входа — откройте ссылку ещё раз');
      setChat(ch);
    } catch (e: any) {
      setError(e.message || 'Ошибка входа');
    } finally {
      setBusy(false);
    }
  };

  const handleVkLogin = async () => {
    setVkBusy(true);
    setError('');
    try {
      const r = await fetch(`/api/vk/login-url?host=${encodeURIComponent(window.location.origin)}&invite=${encodeURIComponent(code)}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.url) {
        setError(d.error || 'Вход через ВК сейчас недоступен');
        setVkBusy(false);
        return;
      }
      window.location.href = d.url;
    } catch (e: any) {
      setError(e.message || 'Ошибка VK авторизации');
      setVkBusy(false);
    }
  };

  // «Выйти» для гостя: выходит из состава участников группы на сервере и очищает гостевую сессию
  const handleExitGuest = async () => {
    setExiting(true);
    try {
      const tok = localStorage.getItem('token');
      if (tok && chat) {
        await fetch(`/api/chat/chats/${chat.id}/leave`, {
          method: 'POST',
          headers: { 'X-Auth-Token': tok },
        });
      }
    } catch { /* даже при ошибке сети сбрасываем локальную сессию */ } finally {
      localStorage.removeItem('token');
      window.location.href = `/join/${encodeURIComponent(code)}`;
    }
  };

  const isExternal = !!user?.isExternalGuest || (user?.email || '').endsWith('@group-invite.local');
  const memberCountLabel = info ? `${info.memberCount} ${pluralParticipants(info.memberCount)}` : '';

  // Экран самого группового чата
  if (chat && info) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh', minHeight: 0, background: 'var(--bg-primary, #f5f8f6)' }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px',
          background: 'var(--bg-card)', borderBottom: '1px solid var(--border-color)', flexShrink: 0,
        }}>
          {chat.avatar ? (
            <img src={chat.avatar} alt='' style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
          ) : (
            <div style={{
              width: 40, height: 40, borderRadius: '50%', color: '#fff', flexShrink: 0,
              background: 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 19,
            }}>👥</div>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {chat.title || info.title}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {isExternal ? `Гостевой вход · вы: ${user?.name || ''}` : 'Групповой чат WeLANS'}
            </div>
          </div>
          {isExternal ? (
            <button onClick={handleExitGuest} disabled={exiting} title='Покинуть группу и выйти'
              style={{
                background: 'none', border: '1px solid var(--border-color)', borderRadius: 10, padding: '7px 11px',
                fontSize: 12, color: 'var(--text-muted)', cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0,
                opacity: exiting ? 0.6 : 1,
              }}>
              {exiting ? 'Выход…' : 'Выйти'}
            </button>
          ) : (
            <button onClick={() => { window.location.href = '/chat'; }}
              style={{
                background: 'var(--accent-color)', border: 'none', borderRadius: 10, padding: '7px 12px',
                fontSize: 12, color: '#fff', cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0,
              }}>
              Открыть в CRM
            </button>
          )}
        </div>
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <ChatRoom key={chat.id} chat={chat} wallpaper isStaff={false} />
        </div>
      </div>
    );
  }

  // Экран вступления: имя обязательно перед попаданием в группу (или вход через ВК)
  return (
    <div style={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      background: 'var(--bg-primary, #f3f7f4)', padding: '24px 16px', fontFamily: 'inherit',
    }}>
      <div style={{ marginBottom: 20, textAlign: 'center' }}>
        <span style={{ fontSize: 26, fontWeight: 800, color: GREEN, letterSpacing: 0.5 }}>WeLANS</span>
        <div style={{ height: 2, background: '#8bc34a', width: 90, margin: '4px auto 0', borderRadius: 2 }} />
      </div>
      <div style={{
        width: '100%', maxWidth: 420, background: 'var(--bg-card, #fff)', borderRadius: 20,
        border: '1px solid var(--border-color, #e5ece8)', boxShadow: '0 16px 48px rgba(0,0,0,0.08)',
        padding: '28px 24px 24px', boxSizing: 'border-box', textAlign: 'center',
      }}>
        {checkingSession || (!info && !loadError) ? (
          <div style={{ padding: '40px 0', color: 'var(--text-muted)' }}>Загрузка приглашения…</div>
        ) : loadError || !info ? (
          <>
            <div style={{ fontSize: 40, marginBottom: 10 }}>🔗</div>
            <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 8 }}>Приглашение недоступно</div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{loadError || 'Ссылка недействительна'}</div>
          </>
        ) : (
          <>
            {info.avatar ? (
              <img src={info.avatar} alt='' style={{ width: 88, height: 88, borderRadius: '50%', objectFit: 'cover', margin: '0 auto 14px', display: 'block' }} />
            ) : (
              <div style={{
                width: 88, height: 88, borderRadius: '50%', color: '#fff', margin: '0 auto 14px',
                background: 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 38,
              }}>👥</div>
            )}
            <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 4 }}>Приглашение в групповой чат</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 6, wordBreak: 'break-word' }}>{info.title}</div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 24 }}>{memberCountLabel}</div>

            <div style={{ textAlign: 'left', marginBottom: 14 }}>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>
                Ваше имя <span style={{ color: '#d33' }}>*</span>
              </label>
              <input
                autoFocus
                value={name}
                maxLength={60}
                onChange={e => { setName(e.target.value); setError(''); }}
                onKeyDown={e => { if (e.key === 'Enter' && !busy) handleJoin(); }}
                placeholder='Как вас подписать в чате'
                style={{
                  width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 12,
                  border: '1px solid var(--border-color, #d7e2dc)', background: 'var(--bg-hover, #f5f8f6)',
                  color: 'var(--text-primary)', fontSize: 16, outline: 'none', fontFamily: 'inherit',
                }}
              />
            </div>
            {error && <div style={{ fontSize: 13, color: '#d33', marginBottom: 12 }}>{error}</div>}
            <button onClick={handleJoin} disabled={busy || !name.trim()}
              style={{
                width: '100%', padding: '13px 16px', borderRadius: 12, border: 'none',
                background: GREEN, color: '#fff', fontSize: 15, fontWeight: 700, fontFamily: 'inherit',
                cursor: busy || !name.trim() ? 'default' : 'pointer', opacity: busy || !name.trim() ? 0.6 : 1,
              }}>
              {busy ? 'Вход…' : 'Войти в групповой чат'}
            </button>

            {vkAvailable && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '18px 0 14px', color: 'var(--text-muted)', fontSize: 12 }}>
                  <div style={{ flex: 1, height: 1, background: 'var(--border-color)' }} />
                  <span>или</span>
                  <div style={{ flex: 1, height: 1, background: 'var(--border-color)' }} />
                </div>
                <button onClick={handleVkLogin} disabled={vkBusy}
                  style={{
                    width: '100%', padding: '12px 16px', borderRadius: 12, border: 'none',
                    background: VK_BLUE, color: '#fff', fontSize: 15, fontWeight: 700, fontFamily: 'inherit',
                    cursor: vkBusy ? 'default' : 'pointer', opacity: vkBusy ? 0.65 : 1,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
                  }}>
                  <span style={{
                    width: 26, height: 26, borderRadius: 8, background: 'rgba(255,255,255,0.2)',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800,
                  }}>VK</span>
                  {vkBusy ? 'Переход во ВК…' : 'Войти через ВК'}
                </button>
              </>
            )}

            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 14, lineHeight: 1.45 }}>
              Регистрация в CRM не требуется. Ваше имя увидят участники группы.
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function pluralParticipants(n: number): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'участник';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'участника';
  return 'участников';
}

export default GroupInvitePage;
