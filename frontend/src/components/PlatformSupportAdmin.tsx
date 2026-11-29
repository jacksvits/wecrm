import { useEffect, useState, useCallback, useRef } from 'react';
import { api } from '../api/client';
import { Avatar } from './Avatar';
import type { ChatMessage } from '../types';

interface TenantInfo { slug: string; name: string; status: string; url: string }

const formatTime = (date: string) => {
  const d = new Date(date);
  return d.toLocaleDateString('ru') + ' ' + d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
};

// Админка платформы: переписка с организациями в чатах поддержки WeLANS
export function PlatformSupportAdmin() {
  const [tenants, setTenants] = useState<TenantInfo[]>([]);
  const [slug, setSlug] = useState<string | null>(null);
  const [tenantName, setTenantName] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadTenants = useCallback(async () => {
    try {
      const list = await api.platformSupport.tenants();
      setTenants(list);
      setSlug(prev => (prev && list.some(t => t.slug === prev) ? prev : list[0]?.slug || null));
    } catch { setError('Не удалось загрузить список организаций'); }
  }, []);

  const loadThread = useCallback(async (s: string) => {
    try {
      const data = await api.platformSupport.thread(s);
      setMessages(data.messages);
      setTenantName(data.tenantName || s);
      setError('');
    } catch (err: any) {
      setError(err.message || 'Не удалось загрузить переписку');
    }
  }, []);

  useEffect(() => { loadTenants(); }, [loadTenants]);

  useEffect(() => {
    if (!slug) return;
    loadThread(slug);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => loadThread(slug), 15000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [slug, loadThread]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages.length]);

  const send = async () => {
    if (!slug || !text.trim()) return;
    setSending(true);
    try {
      await api.platformSupport.reply(slug, text.trim());
      setText('');
      await loadThread(slug);
    } catch (err: any) {
      setError(err.message || 'Не удалось отправить ответ');
    }
    setSending(false);
  };

  return (
    <div style={{ display: 'flex', height: '100%', minHeight: 0 }}>
      {/* Список организаций */}
      <aside style={{
        width: 280, flexShrink: 0, borderRight: '1px solid var(--border-color)',
        background: 'var(--bg-sidebar)', overflowY: 'auto', padding: 8,
      }} className='no-scrollbar'>
        <div style={{ fontSize: 18, fontWeight: 700, padding: '10px 10px 12px', color: 'var(--text-primary)' }}>
          Поддержка организаций
        </div>
        {tenants.map(t => (
          <div key={t.slug} onClick={() => setSlug(t.slug)}
            style={{
              padding: '10px 12px', borderRadius: 10, cursor: 'pointer', marginBottom: 2,
              background: t.slug === slug ? 'var(--bg-hover)' : 'transparent',
            }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{t.name || t.slug}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {t.slug}.welans.cc{t.status !== 'active' ? ` · ${t.status}` : ''}
            </div>
          </div>
        ))}
      </aside>

      {/* Переписка */}
      <section style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div style={{
          padding: '12px 16px', borderBottom: '1px solid var(--border-color)',
          fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', flexShrink: 0,
        }}>
          {tenantName || 'Выберите организацию'}
        </div>
        {error && (
          <div style={{ padding: '8px 16px', fontSize: 13, color: '#ff9f0a', flexShrink: 0 }}>{error}</div>
        )}
        <div ref={scrollRef} style={{ flex: 1, overflowY: 'auto', padding: 16 }} className='no-scrollbar'>
          {messages.length === 0 && (
            <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, padding: 24 }}>
              Обращений нет
            </div>
          )}
          {messages.map(m => {
            const fromSupport = m.author?.name === 'Поддержка WeLANS';
            return (
              <div key={m.id} style={{ display: 'flex', justifyContent: fromSupport ? 'flex-end' : 'flex-start', marginBottom: 10 }}>
                <div style={{
                  maxWidth: '70%', background: fromSupport
                    ? 'linear-gradient(135deg, #34c759 0%, #248a3d 100%)'
                    : 'var(--bg-card)',
                  color: fromSupport ? '#fff' : 'var(--text-primary)',
                  borderRadius: 12, padding: '8px 12px 6px',
                }}>
                  {!fromSupport && (
                    <div style={{ fontSize: 11, fontWeight: 600, opacity: 0.75, marginBottom: 2 }}>{m.author?.name}</div>
                  )}
                  <div style={{ fontSize: 14, lineHeight: 1.45, wordBreak: 'break-word' }}>{m.content}</div>
                  <div style={{ fontSize: 11, opacity: 0.65, marginTop: 2, textAlign: 'right' }}>{formatTime(m.createdAt)}</div>
                </div>
              </div>
            );
          })}
        </div>
        <div style={{ display: 'flex', gap: 8, padding: 10, borderTop: '1px solid var(--border-color)', flexShrink: 0 }}>
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
            placeholder='Ответить от имени поддержки…'
            rows={Math.min(4, Math.max(1, text.split('\n').length))}
            style={{
              flex: 1, resize: 'none', padding: '10px 14px', borderRadius: 18,
              border: '1px solid var(--border-color)', background: 'var(--bg-input)',
              color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', outline: 'none',
              boxSizing: 'border-box', maxHeight: 100,
            }}
          />
          <button onClick={send} disabled={sending || !text.trim()}
            style={{
              background: 'var(--accent-color)', border: 'none', borderRadius: '50%', width: 38, height: 38,
              cursor: 'pointer', fontSize: 16, color: '#fff', alignSelf: 'flex-end',
              opacity: sending || !text.trim() ? 0.5 : 1,
            }}>
            ➤
          </button>
        </div>
      </section>
    </div>
  );
}
