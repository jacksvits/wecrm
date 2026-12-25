import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useAuth } from './useAuth';
import { api } from '../api/client';
import { updateAppBadge } from '../lib/appBadge';
import { playMessageSound, playTaskSound } from '../lib/sound';
import { loadSoundSettings, getSoundSettings } from '../lib/soundSettings';
import { isNotificationSuppressed } from '../lib/notificationSuppress';

/**
 * Единое хранилище уведомлений на всё приложение (singleton).
 * Раньше каждый вызов useNotifications() (Layout, колокольчик Notifications,
 * страница /notifications) открывал свой EventSource /api/notifications/stream
 * и загружал список limit=9999 — отсюда двойные SSE-потоки, двойная загрузка и
 * повторный звук уведомлений. Теперь: 1 SSE-поток, 1 общий список, дебаунс обновлений.
 */
type Snapshot = { items: any[]; unreadCount: number };

let snapshot: Snapshot = { items: [], unreadCount: 0 };
const listeners = new Set<() => void>();
let mounts = 0;
let activeUserId: string | null = null;
let es: EventSource | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let fetching = false;
let refetchAfterCurrent = false;
let maxRequestedLimit = 200;

const emit = () => {
  for (const cb of listeners) cb();
};

const setSnapshot = (next: Snapshot) => {
  snapshot = next;
  emit();
};

const runLoad = () => {
  if (fetching) {
    refetchAfterCurrent = true;
    return;
  }
  fetching = true;
  const limitAtStart = maxRequestedLimit;
  api.notifications.list(limitAtStart).then((data: any) => {
    const nextItems = Array.isArray(data?.items) ? data.items : [];
    // Если запросили список на 200, а подписчик с limit=9999 обновится своим запросом — ок;
    // защищаемся от перезаписи большего списка меньшим от ответа с меньшим лимитом:
    if (limitAtStart >= maxRequestedLimit || nextItems.length >= snapshot.items.length) {
      setSnapshot({ items: nextItems, unreadCount: data?.unreadCount || 0 });
    }
  }).catch(() => {}).finally(() => {
    fetching = false;
    if (refetchAfterCurrent) {
      refetchAfterCurrent = false;
      scheduleRefresh(50);
    }
  });
};

const scheduleRefresh = (delay = 250) => {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    runLoad();
  }, delay);
};

const handleSseMessage = (e: MessageEvent) => {
  try {
    const msg = JSON.parse(e.data);
    if (msg.type === 'connected') return;
    if (msg.type === 'notification' && msg.notification && isNotificationSuppressed(msg.notification)) {
      return;
    }
    scheduleRefresh(250);
    const notifType = msg.notification?.type;
    if (activeSoundEnabled && msg.type === 'notification') {
      if (notifType === 'task') {
        playTaskSound(true, getSoundSettings()?.task ?? null);
      } else if (notifType === 'comment') {
        playMessageSound(true, getSoundSettings()?.message ?? null);
      }
    }
  } catch { /* повреждённое SSE-сообщение игнорируем */ }
};

let activeSoundEnabled = true;

const openStream = (userId: string) => {
  if (es) {
    es.close();
    es = null;
  }
  activeUserId = userId;
  const token = localStorage.getItem('token');
  if (!token) return;
  es = new EventSource('/api/notifications/stream?token=' + encodeURIComponent(token));
  es.onmessage = handleSseMessage;
  es.onerror = () => {};
};

const closeStreamIfIdle = () => {
  if (mounts > 0) return;
  if (es) {
    es.close();
    es = null;
  }
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => snapshot;

export function useNotifications(options?: { limit?: number }) {
  const { user } = useAuth();
  const requestedLimit = Math.max(1, options?.limit ?? 200);
  const soundEnabled = (user as any)?.soundEnabled !== false;
  activeSoundEnabled = soundEnabled;

  // Увеличиваем общий лимит, если открыта полная страница уведомлений
  useEffect(() => {
    if (requestedLimit > maxRequestedLimit) {
      maxRequestedLimit = requestedLimit;
      if (activeUserId) scheduleRefresh(10);
    }
  }, [requestedLimit]);

  useEffect(() => {
    if (!user) return;
    mounts += 1;
    loadSoundSettings().catch(() => {});
    if (!activeUserId || !es) {
      openStream(user.id);
      runLoad();
    }
    return () => {
      mounts = Math.max(0, mounts - 1);
      closeStreamIfIdle();
    };
  }, [user?.id]);

  const localSnapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // Сброс бейджа при выходе из аккаунта
  useEffect(() => {
    if (user) return;
    mounts = 0;
    if (es) { es.close(); es = null; }
    activeUserId = null;
    maxRequestedLimit = 200;
    snapshot = { items: [], unreadCount: 0 };
    emit();
    updateAppBadge(0);
  }, [user]);

  // Бейдж PWA-иконки (наклейка) и счётчик в заголовке вкладки — обновляем централизованно
  useEffect(() => {
    updateAppBadge(localSnapshot.unreadCount);
  }, [localSnapshot.unreadCount]);

  const markRead = useCallback((id: string) => {
    api.notifications.markRead(id).then(() => {
      setSnapshot({
        items: snapshot.items.map(n => n.id === id ? { ...n, readAt: new Date() } : n),
        unreadCount: Math.max(0, snapshot.unreadCount - 1),
      });
    }).catch(() => {});
  }, []);

  const markAllRead = useCallback(() => {
    api.notifications.markAllRead().then(() => {
      setSnapshot({
        items: snapshot.items.map(n => ({ ...n, readAt: new Date() })),
        unreadCount: 0,
      });
    }).catch(() => {});
  }, []);

  const deleteAll = useCallback(() => {
    api.notifications.deleteAll().then(() => {
      setSnapshot({ items: [], unreadCount: 0 });
    }).catch(() => {});
  }, []);

  return { items: localSnapshot.items, unreadCount: localSnapshot.unreadCount, markRead, markAllRead, deleteAll };
}
