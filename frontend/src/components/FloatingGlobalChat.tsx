import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useIsMobile } from '../hooks/useIsMobile';
import { useRealtime } from '../hooks/useRealtime';
import { api } from '../api/client';
import { Avatar } from './Avatar';
import { ChatRoom } from './ChatRoom';
import { chatDisplayName } from './Chat';
import type { ChatSummary, ChatMessage, User } from '../types';

const CHAT_SVG = (
  <svg width='26' height='26' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
    <path d='M21 11.5a8.38 8.38 0 0 1-8.5 8.5c-1.5 0-2.9-.36-4.1-1L3 20l1.1-5.4A8.5 8.5 0 1 1 21 11.5z' />
    <path d='M8.5 10.5h7' />
    <path d='M8.5 13.5h4' />
  </svg>
);

// «1 участник» / «3 участника» / «8 участников» (как на странице /chat)
function pluralParticipants(n: number) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} участник`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${n} участника`;
  return `${n} участников`;
}

// «был(а) в сети …» для шапки личного чата (как на странице /chat)
function formatLastSeen(date: string | null | undefined): string {
  if (!date) return 'давно не был в сети';
  const d = new Date(date);
  const now = new Date();
  const diffMin = (now.getTime() - d.getTime()) / 60000;
  if (diffMin < 2) return 'онлайн';
  const hm = d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(d, today)) return `был в сети сегодня в ${hm}`;
  if (sameDay(d, yesterday)) return `был в сети вчера в ${hm}`;
  return `был в сети ${d.toLocaleDateString('ru', { day: 'numeric', month: 'numeric' })} в ${hm}`;
}

function formatPreviewTime(date: string) {
  const d = new Date(date);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(d, today)) return d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  if (sameDay(d, yesterday)) return 'Вчера';
  return d.toLocaleDateString('ru', { day: 'numeric', month: 'numeric' });
}

// Сортировка списка: глобальный → поддержка → остальные по времени последнего сообщения
function sortChats(list: ChatSummary[]): ChatSummary[] {
  return [...list].sort((a, b) => {
    const rank = (t: string) => (t === 'global' ? 0 : t === 'support' ? 1 : 2);
    if (rank(a.type) !== rank(b.type)) return rank(a.type) - rank(b.type);
    const ta = a.lastMessage?.createdAt ? new Date(a.lastMessage.createdAt).getTime() : 0;
    const tb = b.lastMessage?.createdAt ? new Date(b.lastMessage.createdAt).getTime() : 0;
    return tb - ta;
  });
}

const GRADIENT = 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)';

export function FloatingGlobalChat() {
  const { user } = useAuth();
  const location = useLocation();
  const isMobile = useIsMobile();
  const [isOpen, setIsOpen] = useState(() => localStorage.getItem('floatingGlobalChatOpen') === 'true');
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  const [typingByChat, setTypingByChat] = useState<Record<string, Array<{ id: string; name: string; until: number }>>>({});
  const [typingInRoom, setTypingInRoom] = useState<Array<{ id: string; name: string }>>([]);
  const [plusOpen, setPlusOpen] = useState(false);
  // Модалка нового чата/группы
  const [newMode, setNewMode] = useState<'direct' | 'group' | null>(null);
  const [newUsers, setNewUsers] = useState<User[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [groupTitle, setGroupTitle] = useState('');

  const role = typeof user?.role === 'string' ? null : user?.role;
  const canAccessChat = role?.canAccessChat !== false;
  const isAdmin = user?.role === 'admin';
  const allowedPages = (user as any)?.allowedPages || [];
  const canAccessChatPage = isAdmin || allowedPages.includes('/chat');
  const isChatPage = location.pathname === '/chat';
  const meStaff = role?.isEmployee === true;
  const canSeeAllSupport = role?.canSeeAllSupportTickets === true;

  const selected = chats.find(c => c.id === selectedId) || null;

  const loadChats = useCallback(async (q?: string) => {
    try {
      const list = await api.chat.chats(q ?? '');
      setChats(sortChats(list || []));
    } catch { /* тихо */ }
  }, []);

  // Онлайн-статусы: раз в 30 секунд (как на странице /chat)
  useEffect(() => {
    if (!isOpen || !canAccessChatPage || !canAccessChat) return;
    let alive = true;
    const loadOnline = async () => {
      try {
        const list = await api.users.online();
        if (!alive) return;
        setOnlineIds(new Set((list || []).map((u: any) => u.id)));
      } catch { /* тихо */ }
    };
    loadOnline();
    const t = setInterval(loadOnline, 30000);
    return () => { alive = false; clearInterval(t); };
  }, [isOpen, canAccessChatPage, canAccessChat]);

  // Список чатов при открытии виджета
  useEffect(() => {
    if (!isOpen) return;
    loadChats();
  }, [isOpen, loadChats]);

  // При закрытии панели возвращаемся к списку чатов
  useEffect(() => {
    if (!isOpen) setSelectedId(null);
  }, [isOpen]);

  useEffect(() => {
    localStorage.setItem('floatingGlobalChatOpen', isOpen ? 'true' : 'false');
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  // Поиск по именам и тексту сообщений — на сервере, с дебаунсом (как на странице /chat)
  useEffect(() => {
    if (!isOpen || !canAccessChatPage || !canAccessChat) return;
    const t = setTimeout(() => { loadChats(search.trim()); }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, isOpen]);

  // Обновление списка по SSE: сообщения/изменения чатов + «печатает…»
  const handleListSse = useCallback((event: any) => {
    if (['chats_changed', 'new_message', 'edit_message', 'chat_pinned', 'delete_message'].includes(event.action)) {
      loadChats(search.trim());
    }
    if (event.action === 'chat_typing' && event.user && event.user.id !== user?.id) {
      const chatId = event.chatId as string;
      setTypingByChat(prev => {
        const cur = (prev[chatId] || []).filter(u => u.id !== event.user.id);
        return { ...prev, [chatId]: [...cur, { id: event.user.id, name: event.user.name, until: Date.now() + 6000 }] };
      });
    }
    if (event.action === 'new_message' && event.message?.chatId && event.message?.user?.id) {
      const chatId = event.message.chatId as string;
      const authorId = event.message.user.id as string;
      setTypingByChat(prev => {
        const cur = prev[chatId];
        if (!cur) return prev;
        const alive = cur.filter(u => u.id !== authorId);
        if (alive.length === cur.length) return prev;
        const next = { ...prev };
        if (alive.length) next[chatId] = alive;
        else delete next[chatId];
        return next;
      });
    }
  }, [loadChats, search, user?.id]);
  useRealtime(['chat'], handleListSse);

  // События от открытого ChatRoom: обновляем сводку выбранного чата
  const handleRoomEvent = (e: { type: string; chatId: string; message?: ChatMessage; pinnedMessage?: ChatSummary['pinnedMessage'] }) => {
    setChats(prev => prev.map(c => {
      if (c.id !== e.chatId) return c;
      if (e.type === 'message' && e.message) {
        return { ...c, lastMessage: e.message, unreadCount: e.chatId === selectedId ? 0 : c.unreadCount + 1 };
      }
      if ((e.type === 'edited' || e.type === 'poll') && e.message && c.lastMessage?.id === e.message.id) {
        return { ...c, lastMessage: e.message };
      }
      if (e.type === 'pinned') {
        return { ...c, pinnedMessage: e.pinnedMessage ?? null };
      }
      return c;
    }).sort((a, b) => {
      const rank = (t: string) => (t === 'global' ? 0 : t === 'support' ? 1 : 2);
      if (rank(a.type) !== rank(b.type)) return rank(a.type) - rank(b.type);
      const ta = a.lastMessage?.createdAt ? new Date(a.lastMessage.createdAt).getTime() : 0;
      const tb = b.lastMessage?.createdAt ? new Date(b.lastMessage.createdAt).getTime() : 0;
      return tb - ta;
    }));
  };

  // При смене чата старое состояние набора неактуально
  useEffect(() => { setTypingInRoom([]); }, [selectedId]);

  const openNew = async (mode: 'direct' | 'group') => {
    setPlusOpen(false);
    setNewMode(mode);
    setPicked([]);
    setGroupTitle('');
    try {
      const all = await api.users.list();
      setNewUsers(all.filter(u => {
        const r = typeof u.role === 'string' ? null : u.role;
        if (r?.canAccessChat === false) return false;
        if (u.id === user?.id) return false;
        if (u.email === 'support@platform.welans.local') return false;
        // Клиенты (не сотрудники) могут писать только сотрудникам
        if (!meStaff && r?.isEmployee !== true) return false;
        return true;
      }));
    } catch { setNewUsers([]); }
  };

  const createChat = async () => {
    if (!newMode || !picked.length) return;
    try {
      const chat = await api.chat.createChat(newMode, picked, newMode === 'group' ? groupTitle.trim() : undefined);
      setNewMode(null);
      await loadChats();
      setSelectedId(chat.id);
    } catch { /* тихо */ }
  };

  // Превю последнего сообщения в строке чата (как на странице /chat)
  const previewText = (chat: ChatSummary): string => {
    const m = chat.lastMessage;
    if (!m) return 'Нет сообщений';
    const plain = (m.content || '').replace(/<[^>]+>/g, ' ').trim();
    const author = m.author?.id === user?.id ? 'Вы' : (m.author?.name?.split(' ')[0] || '');
    const body = m.poll ? `📊 Опрос: ${m.poll.question}` : plain || '📎 Вложение';
    return `${author ? author + ': ' : ''}${body}`;
  };

  // Суммарный счётчик непрочитанных для бейджа кнопки
  const totalUnread = chats.reduce((sum, c) => sum + (c.unreadCount || 0), 0);

  if (!user || !canAccessChatPage || !canAccessChat || isMobile || isChatPage) return null;

  const squircleBtn: React.CSSProperties = {
    width: 30, height: 30, borderRadius: 11, border: '1px solid rgba(255,255,255,0.4)',
    background: 'rgba(255,255,255,0.22)', color: '#fff', cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 17, fontWeight: 300, lineHeight: 1,
  };

  const listAvatar = (chat: ChatSummary) => {
    if (chat.type === 'direct') {
      const peer = chat.members.find(m => m.user.id !== user?.id)?.user;
      return <Avatar name={peer?.name || '?'} avatar={peer?.avatar} size={46} online={onlineIds.has(peer?.id || '')} />;
    }
    if (chat.avatar) {
      return <img src={chat.avatar} alt='' style={{ width: 46, height: 46, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />;
    }
    return (
      <div style={{
        width: 46, height: 46, borderRadius: '50%', flexShrink: 0, color: '#fff',
        background: chat.type === 'support'
          ? 'linear-gradient(135deg, #34c759 0%, #248a3d 100%)'
          : GRADIENT,
        display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20,
      }}>
        {chat.type === 'support' ? '🛟' : chat.type === 'global' ? '💬' : '👥'}
      </div>
    );
  };

  // Статус в шапке открытого чата
  const headerStatus = (chat: ChatSummary): string => {
    if (typingInRoom.length > 0) {
      return chat.type === 'direct'
        ? 'печатает…'
        : `${typingInRoom.map(t => t.name).join(', ')} ${typingInRoom.length === 1 ? 'печатает' : 'печатают'}…`;
    }
    if (chat.type === 'direct') {
      const peer = chat.members.find(m => m.user.id !== user?.id);
      const roleName = (peer as any)?.roleName || '';
      const lastSeen = onlineIds.has(peer?.user.id || '')
        ? 'онлайн'
        : formatLastSeen((peer?.user as any)?.lastActiveAt);
      return `${roleName ? roleName + ' · ' : ''}${lastSeen}`;
    }
    if (chat.type === 'support') return 'ответим в ближайшее время';
    if (chat.type === 'global') return meStaff ? pluralParticipants(chat.members.length) : 'общий чат';
    return pluralParticipants(chat.members.length);
  };

  return (
    <>
      {isOpen && (
        <section
          aria-label='Чаты'
          style={{
            position: 'fixed',
            right: 24,
            bottom: 96,
            width: 380,
            height: 560,
            maxHeight: 'calc(100vh - 120px)',
            zIndex: 1495,
            background: 'var(--bg-card)',
            borderRadius: 24,
            boxShadow: '0 20px 60px rgba(0,0,0,0.22), 0 4px 12px rgba(0,0,0,0.08)',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Шапка-градиент: список чатов или открытый чат */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', flexShrink: 0,
            background: GRADIENT, color: '#fff',
          }}>
            {selected ? (
              <>
                <button
                  onClick={() => setSelectedId(null)}
                  title='Назад к списку чатов'
                  aria-label='Назад к списку чатов'
                  style={{ ...squircleBtn, fontSize: 18, fontWeight: 400 }}
                >
                  ←
                </button>
                {listAvatar(selected)}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{
                    fontSize: 15, fontWeight: 600, color: '#fff',
                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  }}>
                    {chatDisplayName(selected, user?.id, canSeeAllSupport)}
                  </div>
                  <div style={{
                    fontSize: 12,
                    color: typingInRoom.length > 0 ? '#fff' : 'rgba(255,255,255,0.85)',
                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  }}>
                    {headerStatus(selected)}
                  </div>
                </div>
              </>
            ) : (
              <>
                <span style={{ fontSize: 17, fontWeight: 700, color: '#fff', flex: 1 }}>Чаты</span>
                <div style={{ position: 'relative' }}>
                  <button
                    onClick={() => setPlusOpen(o => !o)}
                    title='Новый чат'
                    aria-label='Новый чат'
                    style={squircleBtn}
                  >
                    +
                  </button>
                  {plusOpen && (
                    <>
                      <div style={{ position: 'fixed', inset: 0, zIndex: 1496 }} onClick={() => setPlusOpen(false)} />
                      <div style={{
                        position: 'absolute', right: 0, top: '110%', zIndex: 1497, background: 'var(--bg-card)',
                        border: '1px solid var(--border-color)', borderRadius: 12, padding: '6px 0', minWidth: 180,
                        boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
                      }}>
                        <div onClick={() => openNew('direct')} style={{ padding: '8px 14px', fontSize: 14, cursor: 'pointer', color: 'var(--text-primary)' }}>💬 Новый чат</div>
                        <div onClick={() => openNew('group')} style={{ padding: '8px 14px', fontSize: 14, cursor: 'pointer', color: 'var(--text-primary)' }}>👥 Новая группа</div>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
            <button
              onClick={() => setIsOpen(false)}
              title='Закрыть чат'
              aria-label='Закрыть чат'
              style={{ ...squircleBtn, fontSize: 19, fontWeight: 400 }}
            >
              ×
            </button>
          </div>

          {/* Тело: список чатов или переписка */}
          {selected ? (
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              <ChatRoom
                key={selected.id + ':' + (selected.members.find(m => m.user.id === user?.id)?.clearedAt || '')}
                chat={selected}
                wallpaper
                isStaff={meStaff}
                onlineIds={onlineIds}
                onChatEvent={handleRoomEvent}
                onTypingChange={setTypingInRoom}
              />
            </div>
          ) : (
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              <div style={{ padding: '10px 12px', flexShrink: 0 }}>
                <input
                  type='text'
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder='Найти'
                  style={{
                    width: '100%', padding: '9px 14px', borderRadius: 12, border: '1px solid var(--border-color)',
                    background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 14, outline: 'none', boxSizing: 'border-box',
                  }}
                />
              </div>
              <div style={{ flex: 1, overflowY: 'auto', padding: '0 8px 12px' }} className='no-scrollbar'>
                {chats.length === 0 && (
                  <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                    {search.trim() ? 'Ничего не найдено' : 'Чатов пока нет'}
                  </div>
                )}
                {chats.map(chat => {
                  const active = chat.id === selectedId;
                  const typers = (typingByChat[chat.id] || []).filter(t => t.until > Date.now());
                  return (
                    <div
                      key={chat.id}
                      onClick={() => setSelectedId(chat.id)}
                      style={{
                        display: 'flex', gap: 12, alignItems: 'center', padding: '11px 12px',
                        borderRadius: 12, marginBottom: 2, cursor: 'pointer',
                        background: active ? 'rgba(0,122,255,0.08)' : 'transparent',
                        border: active ? '1px solid rgba(0,122,255,0.15)' : '1px solid transparent',
                      }}
                    >
                      {listAvatar(chat)}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                          <span style={{
                            fontSize: 15, fontWeight: 600, color: 'var(--text-primary)',
                            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                          }}>
                            {chatDisplayName(chat, user?.id, canSeeAllSupport)}
                            {chat.myMutedUntil && new Date(chat.myMutedUntil) > new Date() && (
                              <span title='Уведомления выключены' style={{ marginLeft: 4, fontSize: 11 }}>🔕</span>
                            )}
                          </span>
                          {chat.lastMessage && (
                            <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>
                              {formatPreviewTime(chat.lastMessage.createdAt)}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 2 }}>
                          <span style={{
                            fontSize: 12, color: 'var(--text-secondary)', flex: 1,
                            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                          }}>
                            {typers.length > 0
                              ? <span style={{ color: 'var(--accent-color)' }}>
                                  {chat.type === 'direct' ? 'печатает…' : `${typers.map(t => t.name).join(', ')} печатает…`}
                                </span>
                              : previewText(chat)}
                          </span>
                          {chat.unreadCount > 0 && (
                            <span style={{
                              background: GRADIENT, color: '#fff', borderRadius: 10,
                              padding: '1px 7px', fontSize: 11, flexShrink: 0, fontWeight: 600,
                            }}>
                              {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Модалка создания чата / группы */}
          {newMode && (
            <div style={{
              position: 'absolute', inset: 0, zIndex: 10, background: 'rgba(0,0,0,0.45)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }} onClick={() => setNewMode(null)}>
              <div style={{
                background: 'var(--bg-card)', borderRadius: 16, padding: 20, width: 'calc(100% - 40px)',
                maxHeight: 'calc(100% - 60px)', overflowY: 'auto', boxSizing: 'border-box',
              }} onClick={e => e.stopPropagation()}>
                <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 12 }}>
                  {newMode === 'direct' ? 'Новый чат' : 'Новая группа'}
                </div>
                {newMode === 'group' && (
                  <input
                    autoFocus
                    value={groupTitle}
                    onChange={e => setGroupTitle(e.target.value)}
                    placeholder='Название группы'
                    style={{
                      width: '100%', padding: '9px 12px', borderRadius: 10, marginBottom: 12,
                      border: '1px solid var(--border-color)', background: 'var(--bg-input)',
                      color: 'var(--text-primary)', fontSize: 14, outline: 'none', boxSizing: 'border-box',
                    }}
                  />
                )}
                <div style={{ maxHeight: 220, overflowY: 'auto', marginBottom: 12 }} className='no-scrollbar'>
                  {newUsers.length === 0 && (
                    <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: 8 }}>Нет доступных пользователей</div>
                  )}
                  {newUsers.map(u => (
                    <label key={u.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 4px', cursor: 'pointer' }}>
                      <input
                        type='checkbox'
                        checked={picked.includes(u.id)}
                        onChange={e => setPicked(prev => e.target.checked ? [...prev, u.id] : prev.filter(x => x !== u.id))}
                      />
                      <Avatar name={u.name} avatar={(u as any).avatar} size={30} />
                      <span style={{ fontSize: 14, color: 'var(--text-primary)' }}>{u.name}</span>
                    </label>
                  ))}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    onClick={() => setNewMode(null)}
                    style={{
                      padding: '8px 16px', borderRadius: 10, border: '1px solid var(--border-color)',
                      background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 14, cursor: 'pointer',
                    }}
                  >
                    Отмена
                  </button>
                  <button
                    onClick={createChat}
                    disabled={!picked.length || (newMode === 'group' && !groupTitle.trim())}
                    style={{
                      padding: '8px 16px', borderRadius: 10, border: 'none',
                      background: GRADIENT, color: '#fff', fontSize: 14, fontWeight: 600,
                      cursor: picked.length && (newMode !== 'group' || groupTitle.trim()) ? 'pointer' : 'default',
                      opacity: picked.length && (newMode !== 'group' || groupTitle.trim()) ? 1 : 0.5,
                    }}
                  >
                    {newMode === 'direct' ? 'Начать чат' : 'Создать группу'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      <button
        onClick={() => setIsOpen(prev => !prev)}
        title={isOpen ? 'Закрыть чат' : 'Открыть чат'}
        aria-expanded={isOpen}
        className='desktop-only'
        style={{
          position: 'fixed',
          right: 24,
          bottom: 24,
          width: 56,
          height: 56,
          borderRadius: 17,
          border: 'none',
          background: GRADIENT,
          color: '#fff',
          cursor: 'pointer',
          zIndex: 1500,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 8px 24px rgba(0,122,255,0.40), inset 0 1px 0 rgba(255,255,255,0.25)',
          transition: 'transform 0.15s ease, box-shadow 0.15s ease',
        }}
      >
        {isOpen ? <span style={{ fontSize: 28, lineHeight: 1, transform: 'translateY(-1px)' }}>×</span> : CHAT_SVG}
        {!isOpen && totalUnread > 0 && (
          <span style={{
            position: 'absolute', top: -5, right: -5, minWidth: 20, height: 20, borderRadius: 10,
            background: '#ff3b30', color: '#fff', fontSize: 11, fontWeight: 700,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 5px',
            border: '2px solid var(--bg-body, #eef1f5)',
            boxSizing: 'border-box',
          }}>
            {totalUnread > 99 ? '99+' : totalUnread}
          </span>
        )}
      </button>
    </>
  );
}
