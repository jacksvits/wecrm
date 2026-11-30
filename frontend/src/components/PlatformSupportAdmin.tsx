import { useEffect, useState, useCallback, useRef } from 'react';
import { api } from '../api/client';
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

// Админка платформы: обращения организаций в поддержку (индивидуальный тред на пользователя)
export function PlatformSupportAdmin() {
  const [tenants, setTenants] = useState<TenantInfo[]>([]);
  const [slug, setSlug] = useState<string | null>(null);
  const [tenantName, setTenantName] = useState('');
  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [active, setActive] = useState<SupportThread | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<Array<{ id: string; originalName?: string; mimeType?: string; path: string }>>([]);
  const [uploading, setUploading] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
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

  const loadThread = useCallback(async (s: string, chatId: string) => {
    try {
      const data = await api.platformSupport.thread(s, chatId);
      setMessages(data.messages);
      setError('');
    } catch (err: any) {
      setError(err.message || 'Не удалось загрузить переписку');
    }
  }, []);

  useEffect(() => { loadTenants(); }, [loadTenants]);

  useEffect(() => {
    if (!slug) return;
    loadThreads(slug);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      loadThreads(slug);
      if (active) loadThread(slug, active.chatId);
    }, 15000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [slug, active, loadThreads, loadThread]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages.length]);

  const openThread = (t: SupportThread) => {
    setActive(t);
    if (slug) loadThread(slug, t.chatId);
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    setUploading(true);
    for (const file of Array.from(files)) {
      try {
        const kind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'file';
        const uploaded = await api.uploads.upload(file, 'chat', 'new', kind);
        setPendingAttachments(prev => [...prev, uploaded]);
      } catch { /* тихо */ }
    }
    setUploading(false);
  };

  const toggleRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = e => chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        setRecording(false);
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        if (blob.size < 200) return;
        setUploading(true);
        try {
          const file = new File([blob], `Голосовое сообщение (${new Date().toLocaleString('ru')}).webm`, { type: blob.type });
          const uploaded = await api.uploads.upload(file, 'chat', 'new', 'file');
          setPendingAttachments(prev => [...prev, uploaded]);
        } catch { /* тихо */ }
        setUploading(false);
      };
      mediaRecorderRef.current = rec;
      rec.start();
      setRecording(true);
      setRecordingSec(0);
      recordTimerRef.current = setInterval(() => setRecordingSec(x => x + 1), 1000);
    } catch { /* нет доступа к микрофону */ }
  };

  const send = async () => {
    if (!slug || !active || (!text.trim() && !pendingAttachments.length)) return;
    setSending(true);
    try {
      await api.platformSupport.reply(slug, active.chatId, text.trim(), pendingAttachments.map(a => a.id), replyTo?.id);
      setText('');
      setPendingAttachments([]);
      setReplyTo(null);
      await loadThread(slug, active.chatId);
      await loadThreads(slug);
    } catch (err: any) {
      setError(err.message || 'Не удалось отправить ответ');
    }
    setSending(false);
  };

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
          <div key={t.slug} onClick={() => { setSlug(t.slug); setActive(null); setMessages([]); }}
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
          <div key={t.chatId} onClick={() => openThread(t)}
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

      {/* Переписка */}
      <section style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div style={{
          padding: '12px 16px', borderBottom: '1px solid var(--border-color)', flexShrink: 0,
        }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
            {active ? (active.user?.name || 'Пользователь') : (tenantName || 'Выберите обращение')}
          </div>
          {active && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{tenantName} · {active.user?.email || ''}</div>}
        </div>
        {error && (
          <div style={{ padding: '8px 16px', fontSize: 13, color: '#ff9f0a', flexShrink: 0 }}>{error}</div>
        )}
        <div ref={scrollRef} style={{ flex: 1, overflowY: 'auto', padding: 16 }} className='no-scrollbar'>
          {!active && (
            <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, padding: 24 }}>
              Выберите обращение слева
            </div>
          )}
          {active && messages.length === 0 && (
            <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, padding: 24 }}>
              Сообщений нет
            </div>
          )}
          {messages.map(m => {
            const fromSupport = m.author?.name === 'Поддержка WeLANS';
            return (
              <div key={m.id} style={{ display: 'flex', justifyContent: fromSupport ? 'flex-end' : 'flex-start', marginBottom: 10 }}>
                <div
                  onClick={() => !fromSupport && setReplyTo(m)}
                  title={fromSupport ? undefined : 'Ответить на это сообщение'}
                  style={{
                    maxWidth: '70%', background: fromSupport
                      ? 'linear-gradient(135deg, #34c759 0%, #248a3d 100%)'
                      : 'var(--bg-card)',
                    color: fromSupport ? '#fff' : 'var(--text-primary)',
                    borderRadius: 12, padding: '8px 12px 6px',
                    cursor: fromSupport ? 'default' : 'pointer',
                  }}>
                  {m.replyTo && (
                    <div style={{
                      background: fromSupport ? 'rgba(255,255,255,0.18)' : 'var(--bg-input)',
                      borderRadius: 10, padding: '4px 10px', marginBottom: 6, fontSize: 12, opacity: 0.9,
                    }}>
                      <b>{m.replyTo.author?.name}</b>: {(m.replyTo.content || '').replace(/<[^>]+>/g, ' ').slice(0, 80)}
                    </div>
                  )}
                  <div style={{ fontSize: 14, lineHeight: 1.45, wordBreak: 'break-word' }}>{m.content}</div>
                  {(m.attachments || []).length > 0 && (
                    <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {(m.attachments || []).filter(a => (a.mimeType || '').startsWith('image/')).map(a => (
                        <a key={a.id} href={a.path} target='_blank' rel='noopener noreferrer'>
                          <img src={a.path} alt={a.originalName} style={{ maxWidth: 260, maxHeight: 260, borderRadius: 10, display: 'block' }} />
                        </a>
                      ))}
                      {(m.attachments || []).filter(a => (a.mimeType || '').startsWith('video/')).map(a => (
                        <video key={a.id} src={a.path} controls style={{ maxWidth: '100%', borderRadius: 10 }} />
                      ))}
                      {(m.attachments || []).filter(a => (a.mimeType || '').startsWith('audio/')).map(a => (
                        <audio key={a.id} src={a.path} controls style={{ maxWidth: '100%', minWidth: 200 }} />
                      ))}
                      {(m.attachments || []).filter(a => !(a.mimeType || '').startsWith('image/') && !(a.mimeType || '').startsWith('video/') && !(a.mimeType || '').startsWith('audio/')).map(a => (
                        <a key={a.id} href={a.path} target='_blank' rel='noopener noreferrer'
                          style={{ color: fromSupport ? '#fff' : 'var(--accent-color)', fontSize: 13, wordBreak: 'break-all' }}>
                          📎 {a.originalName || a.filename}
                        </a>
                      ))}
                    </div>
                  )}
                  <div style={{ fontSize: 11, opacity: 0.65, marginTop: 2, textAlign: 'right' }}>{formatTime(m.createdAt)}</div>
                </div>
              </div>
            );
          })}
        </div>
        {replyTo && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', flexShrink: 0,
            borderTop: '1px solid var(--border-color)', background: 'var(--bg-hover)',
          }}>
            <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
              <b>Ответить: {(replyTo.author?.name || '')}</b>
              <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{(replyTo.content || '').replace(/<[^>]+>/g, ' ')}</div>
            </div>
            <button onClick={() => setReplyTo(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 15 }}>✕</button>
          </div>
        )}
        {pendingAttachments.length > 0 && (
          <div style={{ display: 'flex', gap: 6, padding: '6px 12px 0', flexWrap: 'wrap', flexShrink: 0 }}>
            {pendingAttachments.map(a => (
              <div key={a.id} style={{ position: 'relative' }}>
                {(a.mimeType || '').startsWith('image/') ? (
                  <img src={a.path} alt='' style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 8 }} />
                ) : (
                  <div style={{ padding: '5px 9px', background: 'var(--bg-input)', borderRadius: 8, fontSize: 12, maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    📎 {a.originalName}
                  </div>
                )}
                <button onClick={() => setPendingAttachments(prev => prev.filter(x => x.id !== a.id))}
                  style={{ position: 'absolute', top: -6, right: -6, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '50%', width: 18, height: 18, fontSize: 10, cursor: 'pointer', lineHeight: 1 }}>✕</button>
              </div>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, padding: 10, borderTop: '1px solid var(--border-color)', flexShrink: 0, alignItems: 'flex-end' }}>
          <label title='Прикрепить файл'
            style={{ fontSize: 22, fontWeight: 300, cursor: 'pointer', color: 'var(--text-muted)', padding: '4px 4px 0', userSelect: 'none' }}>
            +
            <input type='file' multiple style={{ display: 'none' }} onChange={e => { handleFiles(e.target.files); e.target.value = ''; }} />
          </label>
          <button title={recording ? 'Остановить запись' : 'Голосовое сообщение'} onClick={toggleRecording}
            style={{
              background: 'none', border: 'none', cursor: 'pointer', fontSize: 16, padding: '6px 4px 0',
              color: recording ? '#ff3b30' : 'var(--text-muted)',
            }}>
            {recording ? `⏺ ${recordingSec}с` : '🎤'}
          </button>
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
            placeholder='Ответить от имени поддержки…'
            rows={Math.min(4, Math.max(1, text.split('\n').length))}
            disabled={!active}
            style={{
              flex: 1, resize: 'none', padding: '10px 14px', borderRadius: 18,
              border: '1px solid var(--border-color)', background: 'var(--bg-input)',
              color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', outline: 'none',
              boxSizing: 'border-box', maxHeight: 100,
            }}
          />
          <button onClick={send} disabled={sending || !text.trim() || !active}
            style={{
              background: 'var(--accent-color)', border: 'none', borderRadius: '50%', width: 38, height: 38,
              cursor: 'pointer', fontSize: 16, color: '#fff', alignSelf: 'flex-end',
              opacity: sending || !text.trim() || !active ? 0.5 : 1,
            }}>
            ➤
          </button>
        </div>
      </section>
    </div>
  );
}
