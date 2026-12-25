import { useState, useEffect, useRef, useCallback } from 'react';
import { api } from '../api/client';
import { LinkifyText } from './LinkifyText';
import { EmojiPicker } from './EmojiPicker';
import { VideoNotePlayer } from './GlobalChat';
import type { ChatMessage } from '../types';
import { useRealtime } from '../hooks/useRealtime';
import { startViewingSupportRoom } from '../lib/notificationSuppress';
import { isMobileKeyboard } from '../lib/keyboard';

interface ThreadData {
  chatId: string;
  user: { id: string; name: string; email?: string } | null;
  pinnedMessage: { id: string; content: string; createdAt: string; author?: { id: string; name: string } } | null;
  messages: ChatMessage[];
  supportUserId: string | null;
  reads: Array<{ userId: string; lastReadAt: string }>;
}

interface SupportThreadRoomProps {
  slug: string;
  chatId: string;
  onError?: (msg: string) => void;
}

const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

const formatTime = (date: string) => {
  const d = new Date(date);
  return `${d.toLocaleDateString('ru')} ${d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })}`;
};

const formatDayLabel = (date: string) => {
  const d = new Date(date);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(d, today)) return 'Сегодня';
  if (sameDay(d, yesterday)) return 'Вчера';
  return d.toLocaleDateString('ru', { day: 'numeric', month: 'long' });
};

// Полноценная комната обращения в поддержку — тот же дизайн и функции, что и в обычном чате

// Иконки композера — как в глобальном чате (акцентный цвет)
const svgIcon = (path: React.ReactNode) => (
  <svg width='20' height='20' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>{path}</svg>
);
const IconSmile = () => svgIcon(<><circle cx='12' cy='12' r='10'/><path d='M8 14s1.5 2 4 2 4-2 4-2'/><line x1='9' y1='9' x2='9.01' y2='9'/><line x1='15' y1='9' x2='15.01' y2='9'/></>);
const IconMic = () => svgIcon(<><path d='M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z'/><path d='M19 10v2a7 7 0 0 1-14 0v-2'/><line x1='12' y1='19' x2='12' y2='23'/><line x1='8' y1='23' x2='16' y2='23'/></>);
export function SupportThreadRoom({ slug, chatId, onError }: SupportThreadRoomProps) {
  const [data, setData] = useState<ThreadData | null>(null);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [pendingAttachments, setPendingAttachments] = useState<ChatMessage['attachments']>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [showReactsFor, setShowReactsFor] = useState<string | null>(null);
  const [reminderFor, setReminderFor] = useState<ChatMessage | null>(null);
  const [reminderAt, setReminderAt] = useState('');
  const [recording, setRecording] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [pinnedDismissed, setPinnedDismissed] = useState(false);
  const lastReadMessageRef = useRef('');

  const load = useCallback(async () => {
    try {
      const d = await api.platformSupport.thread(slug, chatId);
      setData(prev => {
        if (prev && prev.messages.length && document.visibilityState === 'visible' && scrollRef.current) {
          const el = scrollRef.current;
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          if (atBottom) setTimeout(() => { el.scrollTop = el.scrollHeight; }, 50);
        }
        return { ...d, messages: d.messages || [] };
      });
      const latestId = d.messages?.[d.messages.length - 1]?.id || chatId;
      if (document.visibilityState === 'visible' && lastReadMessageRef.current !== latestId) {
        lastReadMessageRef.current = latestId;
        api.platformSupport.markRead(slug, chatId).catch(() => {});
      }
    } catch (e: any) {
      onError?.(e?.message || 'Не удалось загрузить переписку');
    }
    setLoading(false);
  }, [slug, chatId]);

  useEffect(() => {
    setLoading(true);
    setData(null);
    setReplyTo(null);
    setEditing(null);
    setText('');
    setPendingAttachments([]);
    setPinnedDismissed(false);
    lastReadMessageRef.current = '';
    load();
    const t = setInterval(load, 8000);
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [slug, chatId, load]);

  useEffect(() => startViewingSupportRoom(slug, chatId), [slug, chatId]);

  useRealtime(['chat'], (event: any) => {
    if (event.message?.chatId === chatId && ['new_message', 'edit_message', 'delete_message'].includes(event.action)) load();
  });

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [data?.messages.length, loading]);

  // закрытие меню/реакций по клику вне
  useEffect(() => {
    if (!menuFor && !showReactsFor) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest?.('[data-msg-actions]')) {
        setMenuFor(null);
        setShowReactsFor(null);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuFor, showReactsFor]);

  const supportUserId = data?.supportUserId || null;
  const clientReadAt = data?.reads.find(r => r.userId !== supportUserId)?.lastReadAt;
  const pinned = !pinnedDismissed && (data?.pinnedMessage || null) ? {
    ...data!.pinnedMessage!,
  } : null;

  const jumpToMessage = (m: { id: string }) => {
    const el = document.getElementById(`sup-msg-${m.id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.style.background = 'var(--bg-hover)';
      setTimeout(() => { el.style.background = ''; }, 1200);
    } else {
      setReplyTo(m as ChatMessage);
    }
  };

  const handleReact = async (messageId: string, emoji: string) => {
    setShowReactsFor(null);
    try {
      await api.platformSupport.react(slug, { chatId, messageId, emoji });
      await load();
    } catch { /* тихо */ }
  };

  const handlePin = async (msg: ChatMessage) => {
    setMenuFor(null);
    try {
      await api.platformSupport.pinMessage(slug, { chatId, messageId: msg.id });
      setPinnedDismissed(false);
      await load();
    } catch { /* тихо */ }
  };

  const handleEditStart = (msg: ChatMessage) => {
    setMenuFor(null);
    setEditing(msg);
    setText(msg.content);
  };

  const handleEditSave = async () => {
    if (!editing || !text.trim()) return;
    try {
      await api.platformSupport.editMessage(slug, { chatId, messageId: editing.id, content: text.trim() });
      setEditing(null);
      setText('');
      await load();
    } catch { /* тихо */ }
  };

  const handleDelete = async (msg: ChatMessage) => {
    setMenuFor(null);
    try {
      await api.platformSupport.deleteMessage(slug, { chatId, messageId: msg.id });
      await load();
    } catch { /* тихо */ }
  };

  const doTask = async (msg: ChatMessage) => {
    setMenuFor(null);
    try {
      await api.platformSupport.messageToTask(slug, { chatId, messageId: msg.id });
      onError?.('Задача создана в CRM организации');
    } catch { /* тихо */ }
  };

  const openReminder = (msg: ChatMessage) => {
    setMenuFor(null);
    setReminderFor(msg);
    const d = new Date(Date.now() + 3600e3);
    d.setMinutes(0, 0, 0);
    setReminderAt(d.toISOString().slice(0, 16));
  };

  const doReminder = async () => {
    if (!reminderFor || !reminderAt) return;
    try {
      await api.platformSupport.messageToReminder(slug, { chatId, messageId: reminderFor.id, remindAt: new Date(reminderAt).toISOString() });
      setReminderFor(null);
    } catch { /* тихо */ }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    setUploading(true);
    for (const file of Array.from(files)) {
      try {
        const kind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'file';
        const uploaded = await api.uploads.upload(file, 'chat', 'new', kind);
        setPendingAttachments(prev => [...prev!, uploaded]);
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
          setPendingAttachments(prev => [...prev!, uploaded]);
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

  const doSend = async () => {
    const content = text.trim();
    const attachIds = (pendingAttachments || []).map(a => a!.id);
    if (!content && !attachIds.length) return;
    setSending(true);
    try {
      if (editing) {
        await handleEditSave();
      } else {
        await api.platformSupport.reply(slug, chatId, content || '📎 Вложение', attachIds, replyTo?.id);
        setText('');
        setReplyTo(null);
        setPendingAttachments([]);
        await load();
        api.platformSupport.markRead(slug, chatId).catch(() => {});
      }
    } catch (e: any) {
      onError?.(e?.message || 'Не удалось отправить');
    }
    setSending(false);
  };

  const renderReceipts = (msg: ChatMessage) => {
    if (msg.authorId !== supportUserId || msg.deletedAt) return null;
    const readByClient = clientReadAt && new Date(clientReadAt) >= new Date(msg.createdAt);
    return (
      <span title={readByClient ? 'Клиент прочитал' : 'Отправлено'} style={{ color: readByClient ? 'var(--accent-color)' : 'inherit', fontSize: 11 }}>
        {readByClient ? '✓✓' : '✓'}
      </span>
    );
  };

  const messages = data?.messages || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Панель закреплённого */}
      {pinned && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', flexShrink: 0,
          background: 'var(--bg-hover)', borderBottom: '1px solid var(--border-color)', cursor: 'pointer',
        }} onClick={() => jumpToMessage(pinned)}>
          <span>📌</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 11, color: 'var(--accent-color)' }}>{pinned.author?.name || 'Закреплено'}</div>
            <div style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {(pinned.content || '').replace(/<[^>]+>/g, ' ')}
            </div>
          </div>
          <button onClick={e => { e.stopPropagation(); setPinnedDismissed(true); }}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14 }}>✕</button>
        </div>
      )}

      {/* Сообщения */}
      <div ref={scrollRef} className='no-scrollbar chat-wallpaper'
        style={{ flex: 1, overflowY: 'auto', padding: '8px 16px' }}>
        {loading && (
          <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, padding: 20 }}>Загрузка…</div>
        )}
        {!loading && messages.length === 0 && (
          <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, padding: 24 }}>Нет сообщений</div>
        )}
        {messages.map((msg, idx) => {
          const isMe = msg.authorId === supportUserId;
          const bubbleBg = msg.deletedAt
            ? 'var(--bg-input)'
            : isMe
              ? 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)'
              : 'linear-gradient(135deg, #4ec93c 0%, #2c9c1f 100%)';
          const textColor = msg.deletedAt ? 'var(--text-primary)' : '#fff';
          const showDateChip = idx === 0
            || new Date(messages[idx - 1].createdAt).toDateString() !== new Date(msg.createdAt).toDateString();
          const showName = !isMe && (idx === 0 || messages[idx - 1].authorId !== msg.authorId);

          return (
            <div key={msg.id} id={`sup-msg-${msg.id}`}
              style={{ display: 'flex', flexDirection: 'column', alignItems: isMe ? 'flex-end' : 'flex-start', marginBottom: 10, position: 'relative', zIndex: (menuFor === msg.id || showReactsFor === msg.id) ? 30 : undefined }}>
              {showDateChip && (
                <div style={{ display: 'flex', justifyContent: 'center', width: '100%', margin: '8px 0 4px' }}>
                  <span style={{
                    background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 8,
                    padding: '4px 14px', fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.10)',
                  }}>
                    {formatDayLabel(msg.createdAt)}
                  </span>
                </div>
              )}
              {showName && (
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 2, color: 'var(--text-secondary)', paddingLeft: 2 }}>
                  {msg.author?.name || 'Пользователь'}
                </div>
              )}
              <div style={{ maxWidth: '75%' }}>
                <div style={{ background: bubbleBg, color: textColor, borderRadius: 12, padding: '8px 12px 6px', boxShadow: '0 1px 2px rgba(0,0,0,0.12)', minWidth: 60 }}>
                  {msg.replyTo && (
                    <div style={{ background: 'rgba(255,255,255,0.18)', borderRadius: 10, padding: '5px 10px', marginBottom: 6, fontSize: 12, opacity: 0.95, color: '#fff' }}>
                      <b>{msg.replyTo.author?.name}</b>: {(msg.replyTo.content || '').replace(/<[^>]+>/g, ' ').slice(0, 80)}
                    </div>
                  )}
                  {msg.deletedAt ? (
                    <div style={{ fontStyle: 'italic', opacity: 0.6, fontSize: 13 }}>Сообщение удалено</div>
                  ) : (
                    <>
                      {(msg.content || '').trim() && (
                        <LinkifyText text={msg.content} style={{ fontSize: 14, lineHeight: 1.45, wordBreak: 'break-word' }} />
                      )}
                      {msg.poll && (
                        <div style={{ minWidth: 200, maxWidth: 300 }}>
                          <div style={{ fontWeight: 600, marginBottom: 6 }}>📊 {msg.poll.question}</div>
                          {msg.poll.options.map(o => (
                            <div key={o.id} style={{ fontSize: 13, padding: '4px 8px', background: 'rgba(255,255,255,0.15)', borderRadius: 8, marginBottom: 4 }}>
                              {o.text} · {o.votes.length}
                            </div>
                          ))}
                        </div>
                      )}
                      {(msg.attachments || []).length > 0 && (
                        <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {(msg.attachments || []).filter(a => (a.mimeType || '').startsWith('image/')).map(a => (
                            <a key={a.id} href={a.path} target='_blank' rel='noopener noreferrer'>
                              <img src={a.path} alt={a.originalName} style={{ maxWidth: 220, maxHeight: 220, borderRadius: 10, display: 'block' }} />
                            </a>
                          ))}
                          {(msg.attachments || []).filter(a => (a.path || '').includes('/video_notes/') || ((a.originalName || a.filename || '') as string).startsWith('video_note')).map(a => (
                        <VideoNotePlayer key={a.id} src={a.path} />
                      ))}
                      {(msg.attachments || []).filter(a => (a.mimeType || '').startsWith('video/') && !(a.path || '').includes('/video_notes/') && !((a.originalName || a.filename || '') as string).startsWith('video_note')).map(a => (
                        <video key={a.id} src={a.path} controls style={{ maxWidth: '100%', borderRadius: 10 }} />
                      ))}
                          {(msg.attachments || []).filter(a => (a.mimeType || '').startsWith('audio/')).map(a => (
                            <audio key={a.id} src={a.path} controls style={{ maxWidth: '100%', minWidth: 200 }} />
                          ))}
                          {(msg.attachments || []).filter(a => !(a.mimeType || '').startsWith('image/') && !(a.mimeType || '').startsWith('video/') && !(a.mimeType || '').startsWith('audio/')).map(a => (
                            <a key={a.id} href={a.path} target='_blank' rel='noopener noreferrer' style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#fff', textDecoration: 'none', fontSize: 13, wordBreak: 'break-all' }}>
                              📎 {a.originalName || a.filename}
                            </a>
                          ))}
                        </div>
                      )}
                      {msg.reactions && msg.reactions.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                          {msg.reactions.map((r: any, i: number) => (
                            <span key={i} title={r.users?.join(', ')}
                              style={{ background: 'rgba(255,255,255,0.18)', borderRadius: 10, padding: '1px 7px', fontSize: 12, cursor: 'pointer' }}
                              onClick={() => handleReact(msg.id, r.emoji)}>
                              {r.emoji} {r.users?.length > 1 ? r.users.length : ''}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 4, fontSize: 11, opacity: 0.65, marginTop: 2 }}>
                    {msg.editedAt && !msg.deletedAt && <span>ред. ·</span>}
                    {formatTime(msg.createdAt)}
                    {renderReceipts(msg)}
                  </div>
                </div>
              </div>

              {/* Кнопки под сообщением — как в обычном чате */}
              {!msg.deletedAt && (
                <div data-msg-actions style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4, flexWrap: 'wrap', position: 'relative', alignSelf: isMe ? 'flex-end' : 'flex-start' }}>
                  <button onClick={() => { setReplyTo(msg); setEditing(null); }} style={underBtn}>Ответить</button>
                  <button title='Реакция' onClick={() => setShowReactsFor(showReactsFor === msg.id ? null : msg.id)} style={underBtn}>🙂</button>
                  <button title='Ещё' onClick={() => setMenuFor(menuFor === msg.id ? null : msg.id)} style={underBtn}>⋯</button>

                  {showReactsFor === msg.id && (
                    <div style={{ position: 'absolute', bottom: '110%', left: 0, zIndex: 25, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 14, padding: '4px 8px', display: 'flex', gap: 4, boxShadow: '0 6px 20px rgba(0,0,0,0.25)' }}>
                      {REACTION_EMOJIS.map(e => (
                        <span key={e} onClick={() => handleReact(msg.id, e)} style={{ cursor: 'pointer', fontSize: 17, padding: '0 3px' }}>{e}</span>
                      ))}
                    </div>
                  )}

                  {menuFor === msg.id && (
                    <div style={{ position: 'absolute', bottom: '110%', left: 0, zIndex: 26, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 10, padding: '6px 0', minWidth: 190, boxShadow: '0 8px 24px rgba(0,0,0,0.25)' }}>
                      {isMe && (
                        <div onClick={() => handleEditStart(msg)} style={menuItemStyle}>✏️ Редактировать</div>
                      )}
                      <div onClick={() => handlePin(msg)} style={menuItemStyle}>📌 Закрепить / открепить</div>
                      <div onClick={() => doTask(msg)} style={menuItemStyle}>✅ Сделать задачей</div>
                      <div onClick={() => openReminder(msg)} style={menuItemStyle}>⏰ Напомнить</div>
                      <div onClick={() => {
                        setMenuFor(null);
                        navigator.clipboard?.writeText(msg.content.replace(/<[^>]+>/g, ' ')).catch(() => {});
                      }} style={menuItemStyle}>📋 Копировать текст</div>
                      {isMe && (
                        <div onClick={() => handleDelete(msg)} style={{ ...menuItemStyle, color: '#ff3b30' }}>🗑 Удалить</div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Панель ответа/редактирования */}
      {(replyTo || editing) && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', flexShrink: 0,
          borderTop: '1px solid var(--border-color)', background: 'var(--bg-hover)',
        }}>
          <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
            <b>{editing ? 'Редактирование сообщения' : `Ответить ${replyTo?.author?.name || ''}`}</b>
            {!editing && <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{(replyTo?.content || '').replace(/<[^>]+>/g, ' ')}</div>}
          </div>
          <button onClick={() => { setReplyTo(null); setEditing(null); setText(''); }}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 15 }}>✕</button>
        </div>
      )}

      {/* Предпросмотр вложений */}
      {(pendingAttachments || []).length > 0 && (
        <div style={{ display: 'flex', gap: 6, padding: '6px 12px', flexWrap: 'wrap', flexShrink: 0 }}>
          {pendingAttachments!.map(a => (
            <div key={a!.id} style={{ position: 'relative' }}>
              {(a!.mimeType || '').startsWith('image/') ? (
                <img src={a!.path} alt='' style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 8 }} />
              ) : (
                <div style={{ padding: '5px 9px', background: 'var(--bg-card)', borderRadius: 8, fontSize: 12, maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  📎 {a!.originalName}
                </div>
              )}
              <button onClick={() => setPendingAttachments(prev => (prev || []).filter(x => x!.id !== a!.id))}
                style={{ position: 'absolute', top: -6, right: -6, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '50%', width: 18, height: 18, fontSize: 10, cursor: 'pointer', lineHeight: 1 }}>✕</button>
            </div>
          ))}
        </div>
      )}

      {/* Композер — как в обычном чате */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', flexShrink: 0 }}>
        <div style={{
          flex: 1, display: 'flex', alignItems: 'center', gap: 4,
          border: '1px solid var(--border-color)', borderRadius: 22,
          background: 'var(--bg-input)', padding: '4px 8px 4px 12px', minWidth: 0,
        }}>
          <label title='Прикрепить файл'
            style={{ fontSize: 19, fontWeight: 300, lineHeight: 1, cursor: 'pointer', color: 'var(--text-muted)', padding: '0 2px', userSelect: 'none' }}>
            +
            <input type='file' multiple style={{ display: 'none' }}
              onChange={e => { handleFiles(e.target.files); e.target.value = ''; }} />
          </label>
          <div style={{ position: 'relative', flexShrink: 0 }}>
            <button type='button' title='Эмодзи' onClick={() => setShowEmoji(v => !v)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--accent-color)', padding: '0 4px', display: 'flex', alignItems: 'center' }}><IconSmile /></button>
            {showEmoji && (
              <div style={{ position: 'absolute', bottom: 36, left: 0, zIndex: 60 }}>
                <EmojiPicker onEmoji={t => { setText(v => v + t); setShowEmoji(false); }} />
              </div>
            )}
          </div>
          <button title={recording ? 'Остановить запись' : 'Голосовое сообщение'} onClick={toggleRecording}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px', color: recording ? '#ff3b30' : 'var(--accent-color)', display: 'flex', alignItems: 'center' }}>
            {recording ? `⏺ ${recordingSec}с` : <IconMic />}
          </button>
          <div style={{ flex: 1, position: 'relative', minWidth: 0 }}>
            <textarea
              ref={textareaRef}
              value={text}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => {
                // На телефоне Enter переносит строку, отправка только кнопкой
                if (e.key === 'Enter' && !e.shiftKey && !isMobileKeyboard()) {
                  e.preventDefault();
                  if (editing) handleEditSave(); else doSend();
                }
                if (e.key === 'Escape' && editing) { setEditing(null); setText(''); }
              }}
              enterKeyHint="enter"
              placeholder={editing ? 'Отредактируйте сообщение…' : 'Написать сообщение…'}
              rows={Math.min(4, Math.max(1, text.split('\n').length))}
              style={{
                width: '100%', resize: 'none', padding: '4px 2px', border: 'none', background: 'transparent',
                color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', outline: 'none',
                boxSizing: 'border-box', maxHeight: 110, lineHeight: 1.4,
              }}
            />
          </div>
          <button onClick={() => (editing ? handleEditSave() : doSend())}
            disabled={sending || uploading || (!text.trim() && !(pendingAttachments || []).length)}
            title={editing ? 'Сохранить' : 'Отправить'}
            style={{
              background: 'none', border: 'none', cursor: 'pointer', fontSize: 17,
              color: 'var(--text-muted)', flexShrink: 0, padding: '0 4px',
              opacity: sending || uploading ? 0.5 : 1,
            }}>
            ➤
          </button>
        </div>
      </div>

      {/* Модалка напоминания */}
      {reminderFor && (
        <div style={modalOverlay} onClick={() => setReminderFor(null)}>
          <div style={{ ...modalBox, maxWidth: 360 }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Напомнить об обращении</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12, wordBreak: 'break-word' }}>
              {(reminderFor.content || '').replace(/<[^>]+>/g, ' ').slice(0, 120)}
            </div>
            <input type='datetime-local' value={reminderAt} onChange={e => setReminderAt(e.target.value)} style={modalInput} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button onClick={() => setReminderFor(null)} style={modalBtnSecondary}>Отмена</button>
              <button onClick={doReminder} disabled={!reminderAt} style={modalBtnPrimary}>Создать</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const underBtn: React.CSSProperties = {
  background: 'var(--bg-input)', border: '1px solid var(--border-color)', borderRadius: 14,
  padding: '4px 12px', fontSize: 13, cursor: 'pointer', color: 'var(--text-primary)',
};

const menuItemStyle: React.CSSProperties = {
  padding: '8px 14px', fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap', color: 'var(--text-primary)',
};

const modalOverlay: React.CSSProperties = {
  position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 100,
  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
};
const modalBox: React.CSSProperties = {
  background: 'var(--bg-card)', borderRadius: 14, padding: 18, width: '100%', maxWidth: 400,
  boxShadow: '0 16px 48px rgba(0,0,0,0.35)',
};
const modalInput: React.CSSProperties = {
  width: '100%', padding: '9px 12px', borderRadius: 8, marginBottom: 8,
  border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)',
  fontSize: 14, outline: 'none', boxSizing: 'border-box',
};
const modalBtnPrimary: React.CSSProperties = {
  background: 'var(--accent-color)', color: '#fff', border: 'none', borderRadius: 8, padding: '8px 16px',
  cursor: 'pointer', fontSize: 14,
};
const modalBtnSecondary: React.CSSProperties = {
  background: 'var(--bg-input)', color: 'var(--text-primary)', border: '1px solid var(--border-color)',
  borderRadius: 8, padding: '8px 16px', cursor: 'pointer', fontSize: 14,
};
