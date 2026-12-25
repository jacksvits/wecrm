// Страница «Центр уведомлений»: полная лента уведомлений.
// Колокольчик в шапке ограничен выпадающей панелью — здесь вся история на весь экран.
import { useNotifications } from '../hooks/useNotifications';
import { NotificationRow } from './Notifications';

export default function NotificationsPage() {
  const { items, unreadCount, markRead, markAllRead } = useNotifications({ limit: 9999 });

  return (
    <div style={{ maxWidth: 720, margin: '0 auto', padding: '20px 16px 40px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h1 style={{ fontSize: 20, margin: 0 }}>Уведомления</h1>
        {unreadCount > 0 && (
          <button
            onClick={markAllRead}
            style={{ background: 'none', border: 'none', color: '#007AFF', fontSize: 13, cursor: 'pointer', fontWeight: 500 }}
          >
            Прочитать все
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)', fontSize: 14 }}>Нет уведомлений</div>
      ) : (
        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 16, overflow: 'hidden' }}>
          {items.map((n) => (
            <NotificationRow key={n.id} n={n} markRead={markRead} />
          ))}
        </div>
      )}
    </div>
  );
}
