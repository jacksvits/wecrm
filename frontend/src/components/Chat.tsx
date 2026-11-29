import { useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useIsMobile } from '../hooks/useIsMobile';
import { api } from '../api/client';
import { GlobalChat } from './GlobalChat';
import type { ChatMessage } from '../types';

// Пока в CRM один общий чат — карточка статичная, превью берём из последнего сообщения
const CHAT_TITLE = 'Общий чат';

// «1 участник» / «3 участника» / «8 участников»
function pluralParticipants(n: number) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} участник`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${n} участника`;
  return `${n} участников`;
}

// Время для превью в списке: «18:27» / «Вчера» / «12.11»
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

export function Chat() {
  const { user } = useAuth();
  const isMobile = useIsMobile();
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');
  const [lastMessage, setLastMessage] = useState<ChatMessage | null>(null);
  const [participantCount, setParticipantCount] = useState<number | null>(null);
  const [search, setSearch] = useState('');

  const userRole = typeof user?.role === 'string' ? null : user?.role;
  const canAccessChat = userRole?.canAccessChat !== false;

  // Последнее видимое сообщение — превью карточки чата в левой панели
  const refreshPreview = () => {
    if (!canAccessChat) return;
    api.chat.listPage()
      .then(({ messages }) => {
        const visible = messages.filter(m => !m.deletedAt);
        setLastMessage(visible[visible.length - 1] || null);
      })
      .catch(() => {});
  };

  useEffect(() => {
    refreshPreview();
    const interval = setInterval(refreshPreview, 30000);
    const onFocus = () => refreshPreview();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAccessChat]);

  // Число участников — пользователи с включённым доступом к чату
  useEffect(() => {
    if (!canAccessChat) return;
    api.users.list()
      .then(all => {
        setParticipantCount(all.filter(u => {
          const role = typeof u.role === 'string' ? null : u.role;
          return role?.canAccessChat !== false;
        }).length);
      })
      .catch(() => {});
  }, [canAccessChat]);

  if (!canAccessChat) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
        <GlobalChat />
      </div>
    );
  }

  const authorFirstName = lastMessage?.author?.name?.split(' ')[0] || '';
  const previewText = lastMessage
    ? `${authorFirstName ? `${authorFirstName}: ` : ''}${lastMessage.content}`
    : 'Нет сообщений. Напишите первое!';

  const query = search.trim().toLowerCase();
  const chatVisible = !query
    || CHAT_TITLE.toLowerCase().includes(query)
    || previewText.toLowerCase().includes(query);

  return (
    <div style={{ display: 'flex', height: '100%', minHeight: 0, background: 'var(--bg-body)' }}>
      {/* Левая панель — список чатов (на десктопе всегда видна, на мобильном — до выбора чата) */}
      {(!isMobile || mobileView === 'list') && (
        <aside
          style={{
            width: isMobile ? '100%' : 340,
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            background: 'var(--bg-sidebar)',
            borderRight: isMobile ? 'none' : '1px solid var(--border-color)',
          }}
        >
          <div
            style={{
              padding: '18px 18px 10px',
              fontSize: 22,
              fontWeight: 700,
              color: 'var(--text-primary)',
            }}
          >
            Чаты
          </div>
          <div style={{ padding: '0 12px 10px' }}>
            <input
              type='text'
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder='Найти'
              style={{
                width: '100%',
                padding: '9px 14px',
                borderRadius: 10,
                border: '1px solid var(--border-color)',
                background: 'var(--bg-input)',
                color: 'var(--text-primary)',
                fontSize: 14,
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '0 8px 12px' }} className='no-scrollbar'>
            {chatVisible && (
              <div
                onClick={() => isMobile && setMobileView('chat')}
                style={{
                  display: 'flex',
                  gap: 12,
                  alignItems: 'center',
                  padding: '12px 12px',
                  borderRadius: 12,
                  background: 'var(--bg-hover)',
                  cursor: isMobile ? 'pointer' : 'default',
                }}
              >
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: '50%',
                    flexShrink: 0,
                    background: 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 20,
                    boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
                  }}
                >
                  👥
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'baseline',
                      gap: 8,
                    }}
                  >
                    <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
                      {CHAT_TITLE}
                    </span>
                    {lastMessage && (
                      <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>
                        {formatPreviewTime(lastMessage.createdAt)}
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      marginTop: 3,
                      fontSize: 13,
                      color: 'var(--text-secondary)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {previewText}
                  </div>
                </div>
              </div>
            )}
            {!chatVisible && (
              <div style={{ padding: '24px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                Ничего не найдено
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Правая часть — шапка чата и переписка */}
      {(!isMobile || mobileView === 'chat') && (
        <section
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '10px 16px',
              background: 'var(--bg-header)',
              borderBottom: '1px solid var(--border-color)',
              flexShrink: 0,
            }}
          >
            {isMobile && (
              <button
                onClick={() => setMobileView('list')}
                aria-label='Назад к списку чатов'
                style={{
                  background: 'none',
                  border: 'none',
                  fontSize: 22,
                  lineHeight: 1,
                  cursor: 'pointer',
                  color: 'var(--text-primary)',
                  padding: '4px 6px',
                }}
              >
                ←
              </button>
            )}
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: '50%',
                flexShrink: 0,
                background: 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 17,
              }}
            >
              👥
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
                {CHAT_TITLE}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {participantCount !== null ? pluralParticipants(participantCount) : '...'}
              </div>
            </div>
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <GlobalChat wallpaper />
          </div>
        </section>
      )}
    </div>
  );
}
