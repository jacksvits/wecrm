import { useEffect, useState, useCallback, useRef } from 'react';
import { api } from '../api/client';
import { SupportThreadRoom } from './SupportThreadRoom';
import { useRealtime } from '../hooks/useRealtime';
import type { ChatMessage } from '../types';

interface TenantInfo {
  slug: string; name: string; status: string; url: string;
  logoPath?: string | null; usersCount?: number; unread?: number;
}
interface SupportThread {
  chatId: string;
  user: { id: string; name: string; email?: string } | null;
  lastMessage: ChatMessage | null;
}

const formatTime = (date: string) => {
  const d = new Date(date);
  return d.toLocaleDateString('ru') + ' ' + d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
};

// Админка платформы: обращения организаций в поддержку — полноценный чат внутри
export function PlatformSupportAdmin() {
  const [tenants, setTenants] = useState<TenantInfo[]>([]);
  const [slug, setSlug] = useState<string | null>(() => new URLSearchParams(window.location.search).get('tenant'));
  const [tenantName, setTenantName] = useState('');
  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [active, setActive] = useState<SupportThread | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const initialChatIdRef = useRef(new URLSearchParams(window.location.search).get('chatId'));

  const loadTenants = useCallback(async () => {
    try {
      const list = await api.platformSupport.tenants();
      setTenants(list);
      setSlug(prev => (prev && list.some(t => t.slug === prev) ? prev : list[0]?.slug || null));
    } catch { setError('Не удалось загрузить список организаций'); }
  }, []);

  const loadThreads = useCallback(async (s: string) => {
    try {
      const data = await api.platformSupport.threads(s);
      setThreads(data.threads);
      setTenantName(data.tenantName || s);
      setError('');
    } catch (err: any) {
      setError(err.message || 'Не удалось загрузить обращения');
    }
  }, []);

  useEffect(() => { loadTenants(); }, [loadTenants]);

  // Переход из push/колокольчика открывает сразу нужную организацию и тред.
  useEffect(() => {
    const chatId = initialChatIdRef.current;
    if (!chatId || !threads.length) return;
    const target = threads.find(t => t.chatId === chatId);
    if (target) {
      setActive(target);
      initialChatIdRef.current = null;
    }
  }, [threads]);

  // Обращения и пилюли обновляются по realtime-событиям чата
  useRealtime(['chat'], () => { if (slug) loadThreads(slug); loadTenants(); })

  useEffect(() => {
    if (!slug) return;
    loadThreads(slug);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => loadThreads(slug), 15000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [slug, loadThreads]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  // URL картинки организации: /api/... — с платформы (иконки тенантов), иначе с домена тенанта
  const orgImage = (t: TenantInfo) => t.logoPath?.startsWith('/api') ? t.logoPath : (t.logoPath ? `${orgImage(t)}` : null);

  // Текущий tenant: логотип из брендинга + базовый URL для картинок
  const currentTenant = tenants.find(t => t.slug === slug);
  const tenantLogo = currentTenant?.logoPath || null;

  return (
    <div
      className={`spa-root ${active ? 'spa-m-room' : slug ? 'spa-m-threads' : 'spa-m-orgs'}`}
      style={{ display: 'flex', height: '100%', minHeight: 0 }}>
      {/* Мобильная адаптация: одна колонка за раз */}
      <style>{`
        @media (max-width: 768px) {
          .spa-root > aside.spa-orgs, .spa-root > aside.spa-threads, .spa-root > section.spa-room { width: 100% !important; flex: none !important; border-right: none !important; }
          .spa-root.spa-m-orgs > aside.spa-threads, .spa-root.spa-m-orgs > section.spa-room,
          .spa-root.spa-m-threads > aside.spa-orgs, .spa-root.spa-m-threads > section.spa-room,
          .spa-root.spa-m-room > aside.spa-orgs, .spa-root.spa-m-room > aside.spa-threads { display: none !important; }
        }
      `}</style>
      {/* Список организаций */}
      <aside className='spa-orgs no-scrollbar' style={{
        width: 260, flexShrink: 0, borderRight: '1px solid var(--border-color)',
        background: 'var(--bg-sidebar)', overflowY: 'auto', padding: '0 4px',
      }}>
        <div style={{ fontSize: 16, fontWeight: 700, padding: '10px 8px 8px', color: 'var(--text-primary)' }}>
          Организации
        </div>
        {tenants.map(t => (
          <div key={t.slug} onClick={() => { setSlug(t.slug); setActive(null); }}
            style={{
              padding: '7px 8px', borderRadius: 10, cursor: 'pointer', marginBottom: 2,
              display: 'flex', alignItems: 'center', gap: 8,
              background: t.slug === slug ? 'var(--bg-hover)' : 'transparent',
            }}>
            {/* Логотип организации; без логотипа — первая буква названия */}
            {t.logoPath ? (
              <img src={`${orgImage(t)}`} alt='' onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                style={{ width: 30, height: 30, borderRadius: '50%', objectFit: 'contain', flexShrink: 0, background: '#fff', padding: 2, border: '1px solid var(--border-color)' }} />
            ) : (
              <span style={{
                width: 30, height: 30, borderRadius: '50%', flexShrink: 0, background: 'var(--accent)',
                color: '#111', fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>{(t.name || t.slug || '?')[0].toUpperCase()}</span>
            )}
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'flex', alignItems: 'baseline', gap: 4, minWidth: 0 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {t.name || t.slug}
                </span>
                {/* Число пользователей (без системных обработчиков) */}
                <span style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>({t.usersCount ?? 0})</span>
              </span>
              <span style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)' }}>{t.slug}.welans.cc</span>
            </span>
            {/* Пилюля непрочитанных обращений */}
            {!!t.unread && (
              <span style={{
                minWidth: 20, height: 20, padding: '0 6px', borderRadius: 10, background: 'var(--accent)',
                color: '#fff', fontSize: 11, fontWeight: 700, flexShrink: 0,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>{t.unread}</span>
            )}
          </div>
        ))}
      </aside>

      {/* Список обращений */}
      <aside className='spa-threads no-scrollbar' style={{
        width: 300, flexShrink: 0, borderRight: '1px solid var(--border-color)',
        background: 'var(--bg-sidebar)', overflowY: 'auto', padding: '0 4px',
      }}>
        <div style={{ fontSize: 14, fontWeight: 700, padding: '10px 8px 8px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <button type='button' onClick={() => setSlug(null)} title='К организациям'
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: '0 4px' }}>←</button>
          Обращения в поддержку
        </div>
        {threads.length === 0 && (
          <div style={{ padding: 12, fontSize: 12, color: 'var(--text-muted)' }}>Обращений нет</div>
        )}
        {threads.map(t => (
          <div key={t.chatId} onClick={() => setActive(t)}
            style={{
              padding: '9px 12px', borderRadius: 10, cursor: 'pointer', marginBottom: 2,
              background: active?.chatId === t.chatId ? 'var(--bg-hover)' : 'transparent',
            }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{t.user?.name || 'Пользователь'}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 2 }}>
              {t.lastMessage
                ? `${t.lastMessage.author?.name === 'Поддержка WeLANS' ? 'Поддержка' : t.lastMessage.author?.name}: ${(t.lastMessage.content || '').slice(0, 60)}`
                : 'Нет сообщений'}
            </div>
            {t.lastMessage && (
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{formatTime(t.lastMessage.createdAt)}</div>
            )}
          </div>
        ))}
      </aside>

      {/* Переписка — полноценный чат */}
      <section className='spa-room' style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0, padding: 0 }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-color)', flexShrink: 0 }}>
          {active && (
            <button type='button' onClick={() => setActive(null)} title='К обращениям'
              style={{ float: 'left', margin: '0 8px 0 0', border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: '2px 4px' }}>←</button>
          )}
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 8 }}>
            {/* Логотип организации-тенанта (из настроек брендинга) */}
            {tenantLogo && (
              <img src={`${orgImage(currentTenant!)}`} alt='' onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'contain', background: '#fff', padding: 2, border: '1px solid var(--border-color)', flexShrink: 0 }} />
            )}
            {active ? (active.user?.name || 'Пользователь') : (tenantName || 'Выберите обращение')}
          </div>
          {active && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{tenantName} · {active.user?.email || ''}</div>}
        </div>
        {error && (
          <div style={{ padding: '8px 16px', fontSize: 13, color: '#ff9f0a', flexShrink: 0 }}>{error}</div>
        )}
        {notice && (
          <div style={{ padding: '8px 16px', fontSize: 13, color: 'var(--accent-color)', flexShrink: 0 }}>{notice}</div>
        )}
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {active && slug ? (
            <SupportThreadRoom slug={slug} chatId={active.chatId} onError={msg => { setNotice(msg); }} />
          ) : (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
              Выберите обращение слева
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
