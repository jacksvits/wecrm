import { useEffect, useState, useCallback, useRef } from 'react';
import { api } from '../api/client';
import { SupportThreadRoom } from './SupportThreadRoom';
import type { ChatMessage } from '../types';

interface TenantInfo { slug: string; name: string; status: string; url: string }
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
  const [slug, setSlug] = useState<string | null>(null);
  const [tenantName, setTenantName] = useState('');
  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [active, setActive] = useState<SupportThread | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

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

  return (
    <div style={{ display: 'flex', height: '100%', minHeight: 0 }}>
      {/* Список организаций */}
      <aside style={{
        width: 240, flexShrink: 0, borderRight: '1px solid var(--border-color)',
        background: 'var(--bg-sidebar)', overflowY: 'auto', padding: 8,
      }} className='no-scrollbar'>
        <div style={{ fontSize: 16, fontWeight: 700, padding: '10px 10px 12px', color: 'var(--text-primary)' }}>
          Организации
        </div>
        {tenants.map(t => (
          <div key={t.slug} onClick={() => { setSlug(t.slug); setActive(null); }}
            style={{
              padding: '9px 12px', borderRadius: 10, cursor: 'pointer', marginBottom: 2,
              background: t.slug === slug ? 'var(--bg-hover)' : 'transparent',
            }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {t.name || t.slug}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t.slug}.welans.cc</div>
          </div>
        ))}
      </aside>

      {/* Список обращений */}
      <aside style={{
        width: 300, flexShrink: 0, borderRight: '1px solid var(--border-color)',
        background: 'var(--bg-sidebar)', overflowY: 'auto', padding: 8,
      }} className='no-scrollbar'>
        <div style={{ fontSize: 14, fontWeight: 700, padding: '10px 10px 12px', color: 'var(--text-primary)' }}>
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
      <section style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-color)', flexShrink: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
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
