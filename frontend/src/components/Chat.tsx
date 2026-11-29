import { useEffect, useState, useCallback } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useIsMobile } from '../hooks/useIsMobile';
import { api } from '../api/client';
import { Avatar } from './Avatar';
import { ChatRoom } from './ChatRoom';
import { useRealtime } from '../hooks/useRealtime';
import type { ChatSummary, ChatMessage, User } from '../types';

// Отображаемое имя чата: личный — имя собеседника
export function chatDisplayName(chat: ChatSummary, myId?: string): string {
  if (chat.type === 'global') return 'Общий чат';
  if (chat.type === 'support') return 'Поддержка WeLANS';
  if (chat.type === 'group') return chat.title || 'Группа';
  const peer = chat.members.find(m => m.user.id !== myId)?.user;
  return peer?.name || 'Личный чат';
}

// «1 участник» / «3 участника» / «8 участников»
function pluralParticipants(n: number) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} участник`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${n} участника`;
  return `${n} участников`;
}

// Время превью: «18:27» / «Вчера» / «12.11»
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

const MUTE_PRESETS: Array<{ label: string; until: () => Date }> = [
  { label: 'На 1 час', until: () => new Date(Date.now() + 3600e3) },
  { label: 'На 8 часов', until: () => new Date(Date.now() + 8 * 3600e3) },
  { label: 'На неделю', until: () => new Date(Date.now() + 7 * 86400e3) },
  { label: 'Всегда', until: () => new Date('2099-01-01') },
];

export function Chat() {
  const { user } = useAuth();
  const isMobile = useIsMobile();
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');
  const [search, setSearch] = useState('');
  const [plusOpen, setPlusOpen] = useState(false);
  const [newMode, setNewMode] = useState<'direct' | 'group' | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [groupTitle, setGroupTitle] = useState('');
  const [muteFor, setMuteFor] = useState<string | null>(null);

  const userRole = typeof user?.role === 'string' ? null : user?.role;
  const canAccessChat = userRole?.canAccessChat !== false;

  const loadChats = useCallback(async () => {
    try {
      const list = await api.chat.chats();
      setChats(list);
      setSelectedId(prev => (prev && list.some(c => c.id === prev) ? prev : list[0]?.id || null));
    } catch { /* тихо */ }
  }, []);

  useEffect(() => {
    if (!canAccessChat) return;
    loadChats();
  }, [canAccessChat, loadChats]);

  // Обновление списка при изменениях в чатах
  const handleListSse = useCallback((event: any) => {
    if (['chats_changed', 'new_message', 'edit_message', 'chat_pinned'].includes(event.action)) {
      loadChats();
    }
  }, [loadChats]);
  useRealtime(['chat'], handleListSse);

  const openNew = async (mode: 'direct' | 'group') => {
    setPlusOpen(false);
    setNewMode(mode);
    setPicked([]);
    setGroupTitle('');
    try {
      const all = await api.users.list();
      setUsers(all.filter(u => {
        const role = typeof u.role === 'string' ? null : u.role;
        return role?.canAccessChat !== false && u.id !== user?.id;
      }));
    } catch { setUsers([]); }
  };

  const createChat = async () => {
    if (!newMode || !picked.length) return;
    try {
      const chat = await api.chat.createChat(newMode, picked, newMode === 'group' ? groupTitle.trim() : undefined);
      setNewMode(null);
      await loadChats();
      setSelectedId(chat.id);
      if (isMobile) setMobileView('chat');
    } catch { /* тихо */ }
  };

  const setMute = async (chatId: string, until: Date | null) => {
    setMuteFor(null);
    try {
      await api.chat.muteChat(chatId, until ? until.toISOString() : null);
      setChats(prev => prev.map(c => c.id === chatId ? { ...c, myMutedUntil: until ? until.toISOString() : null } : c));
    } catch { /* тихо */ }
  };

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

  if (!canAccessChat) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-muted)' }}>
        Доступ к чату запрещён
      </div>
    );
  }

  const selected = chats.find(c => c.id === selectedId) || null;
  const query = search.trim().toLowerCase();
  const visibleChats = query
    ? chats.filter(c => chatDisplayName(c, user?.id).toLowerCase().includes(query))
    : chats;

  const previewText = (chat: ChatSummary): string => {
    const m = chat.lastMessage;
    if (!m) return 'Нет сообщений';
    const plain = (m.content || '').replace(/<[^>]+>/g, ' ').trim();
    const author = m.author?.id === user?.id ? 'Вы' : (m.author?.name?.split(' ')[0] || '');
    const body = m.poll ? `📊 Опрос: ${m.poll.question}` : plain || '📎 Вложение';
    return `${author ? author + ': ' : ''}${body}`;
  };

  return (
    <div style={{ display: 'flex', height: '100%', minHeight: 0, background: 'var(--bg-body)' }}>
      {/* Левая панель — список чатов */}
      {(!isMobile || mobileView === 'list') && (
        <aside style={{
          width: isMobile ? '100%' : 340, flexShrink: 0, display: 'flex', flexDirection: 'column',
          minHeight: 0, background: 'var(--bg-sidebar)',
          borderRight: isMobile ? 'none' : '1px solid var(--border-color)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 12px 10px' }}>
            <span style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', paddingLeft: 6 }}>Чаты</span>
            <div style={{ position: 'relative' }}>
              <button onClick={() => setPlusOpen(o => !o)} title='Новый чат'
                style={{
                  width: 34, height: 34, borderRadius: '50%', border: 'none', cursor: 'pointer',
                  background: 'var(--accent-color)', color: '#fff', fontSize: 22, fontWeight: 300, lineHeight: 1,
                }}>+</button>
              {plusOpen && (
                <div style={{
                  position: 'absolute', right: 0, top: '110%', zIndex: 40, background: 'var(--bg-card)',
                  border: '1px solid var(--border-color)', borderRadius: 12, padding: '6px 0', minWidth: 180,
                  boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
                }}>
                  <div onClick={() => openNew('direct')} style={plusItem}>💬 Новый чат</div>
                  <div onClick={() => openNew('group')} style={plusItem}>👥 Новая группа</div>
                </div>
              )}
            </div>
          </div>
          <div style={{ padding: '0 12px 10px' }}>
            <input type='text' value={search} onChange={e => setSearch(e.target.value)} placeholder='Найти'
              style={{
                width: '100%', padding: '9px 14px', borderRadius: 10, border: '1px solid var(--border-color)',
                background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 14, outline: 'none', boxSizing: 'border-box',
              }} />
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '0 8px 12px' }} className='no-scrollbar'>
            {visibleChats.length === 0 && (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                {query ? 'Ничего не найдено' : 'Чатов пока нет'}
              </div>
            )}
            {visibleChats.map(chat => {
              const active = chat.id === selectedId;
              const name = chatDisplayName(chat, user?.id);
              return (
                <div key={chat.id}
                  onClick={() => { setSelectedId(chat.id); if (isMobile) setMobileView('chat'); }}
                  style={{
                    display: 'flex', gap: 12, alignItems: 'center', padding: '11px 12px',
                    borderRadius: 12, marginBottom: 2, cursor: 'pointer',
                    background: active ? 'var(--bg-hover)' : 'transparent',
                  }}>
                  {chat.type === 'direct' ? (
                    <Avatar name={chat.members.find(m => m.user.id !== user?.id)?.user.name || '?'}
                      avatar={chat.members.find(m => m.user.id !== user?.id)?.user.avatar} size={48} />
                  ) : (
                    <div style={{
                      width: 48, height: 48, borderRadius: '50%', flexShrink: 0, color: '#fff',
                      background: chat.type === 'support'
                        ? 'linear-gradient(135deg, #34c759 0%, #248a3d 100%)'
                        : 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20,
                    }}>
                      {chat.type === 'support' ? '🛟' : '👥'}
                    </div>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                      <span style={{
                        fontSize: 15, fontWeight: 600, color: 'var(--text-primary)',
                        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                      }}>
                        {name}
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
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 3 }}>
                      <span style={{
                        fontSize: 13, color: 'var(--text-secondary)',
                        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                      }}>
                        {previewText(chat)}
                      </span>
                      {chat.unreadCount > 0 && (
                        <span style={{
                          background: 'var(--accent-color)', color: '#fff', borderRadius: 10,
                          padding: '1px 7px', fontSize: 11, flexShrink: 0, fontWeight: 600,
                        }}>
                          {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                  <div style={{ position: 'relative' }}>
                    <button onClick={e => { e.stopPropagation(); setMuteFor(muteFor === chat.id ? null : chat.id); }}
                      title='Уведомления'
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13, padding: '4px 2px' }}>
                      ⋯
                    </button>
                    {muteFor === chat.id && (
                      <div style={{
                        position: 'absolute', right: 0, top: '100%', zIndex: 40, background: 'var(--bg-card)',
                        border: '1px solid var(--border-color)', borderRadius: 12, padding: '6px 0', minWidth: 160,
                        boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
                      }}
                        onClick={e => e.stopPropagation()}>
                        <div style={{ padding: '6px 14px', fontSize: 12, color: 'var(--text-muted)' }}>Не беспокоить</div>
                        {MUTE_PRESETS.map(p => (
                          <div key={p.label} onClick={() => setMute(chat.id, p.until())} style={plusItem}>🔕 {p.label}</div>
                        ))}
                        <div onClick={() => setMute(chat.id, null)} style={plusItem}>🔔 Включить звук</div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* Правая колонка — выбранный чат */}
      {(!isMobile || mobileView === 'chat') && (
        <section style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {selected ? (
            <>
              <div style={{
                display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px',
                background: 'var(--bg-header)', borderBottom: '1px solid var(--border-color)', flexShrink: 0,
              }}>
                {isMobile && (
                  <button onClick={() => setMobileView('list')} aria-label='Назад к списку чатов'
                    style={{ background: 'none', border: 'none', fontSize: 22, lineHeight: 1, cursor: 'pointer', color: 'var(--text-primary)', padding: '4px 6px' }}>
                    ←
                  </button>
                )}
                {selected.type === 'direct' ? (
                  <Avatar name={selected.members.find(m => m.user.id !== user?.id)?.user.name || '?'}
                    avatar={selected.members.find(m => m.user.id !== user?.id)?.user.avatar} size={40} />
                ) : (
                  <div style={{
                    width: 40, height: 40, borderRadius: '50%', flexShrink: 0, color: '#fff',
                    background: selected.type === 'support'
                      ? 'linear-gradient(135deg, #34c759 0%, #248a3d 100%)'
                      : 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 17,
                  }}>
                    {selected.type === 'support' ? '🛟' : '👥'}
                  </div>
                )}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
                    {chatDisplayName(selected, user?.id)}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {selected.type === 'direct'
                      ? 'личный чат'
                      : selected.type === 'support'
                        ? 'ответим в ближайшее время'
                        : pluralParticipants(selected.members.length)}
                  </div>
                </div>
              </div>
              <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                <ChatRoom chat={selected} wallpaper onChatEvent={handleRoomEvent} />
              </div>
            </>
          ) : (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
              Выберите чат слева
            </div>
          )}
        </section>
      )}

      {/* Модалка создания чата / группы */}
      {newMode && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 100,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
        }} onClick={() => setNewMode(null)}>
          <div style={{
            background: 'var(--bg-card)', borderRadius: 14, padding: 18, width: '100%', maxWidth: 420,
            boxShadow: '0 16px 48px rgba(0,0,0,0.35)', maxHeight: '80vh', display: 'flex', flexDirection: 'column',
          }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>
              {newMode === 'direct' ? 'Новый чат' : 'Новая группа'}
            </div>
            {newMode === 'group' && (
              <input autoFocus value={groupTitle} onChange={e => setGroupTitle(e.target.value)} placeholder='Название группы'
                style={{
                  width: '100%', padding: '9px 12px', borderRadius: 8, marginBottom: 10,
                  border: '1px solid var(--border-color)', background: 'var(--bg-input)',
                  color: 'var(--text-primary)', fontSize: 14, outline: 'none', boxSizing: 'border-box',
                }} />
            )}
            <div style={{ flex: 1, overflowY: 'auto', minHeight: 120 }} className='no-scrollbar'>
              {users.length === 0 && (
                <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: 8 }}>Нет доступных пользователей</div>
              )}
              {users.map(u => (
                <label key={u.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 4px', cursor: 'pointer', fontSize: 14 }}>
                  <input
                    type={newMode === 'direct' ? 'radio' : 'checkbox'}
                    name='chat-member'
                    checked={picked.includes(u.id)}
                    onChange={() => {
                      if (newMode === 'direct') setPicked([u.id]);
                      else setPicked(prev => prev.includes(u.id) ? prev.filter(x => x !== u.id) : [...prev, u.id]);
                    }}
                  />
                  <Avatar name={u.name} avatar={u.avatar} size={32} />
                  <span style={{ color: 'var(--text-primary)' }}>{u.name}</span>
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button onClick={() => setNewMode(null)}
                style={{
                  background: 'var(--bg-input)', color: 'var(--text-primary)', border: '1px solid var(--border-color)',
                  borderRadius: 8, padding: '8px 16px', cursor: 'pointer', fontSize: 14,
                }}>
                Отмена
              </button>
              <button onClick={createChat}
                disabled={!picked.length || (newMode === 'group' && !groupTitle.trim())}
                style={{
                  background: 'var(--accent-color)', color: '#fff', border: 'none', borderRadius: 8,
                  padding: '8px 16px', cursor: 'pointer', fontSize: 14,
                }}>
                {newMode === 'direct' ? 'Начать чат' : 'Создать группу'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const plusItem: React.CSSProperties = {
  padding: '9px 16px', fontSize: 14, cursor: 'pointer', whiteSpace: 'nowrap', color: 'var(--text-primary)',
};
