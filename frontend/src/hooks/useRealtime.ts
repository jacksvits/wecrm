import { useEffect, useRef, useCallback } from 'react';

const API_URL = '';
let globalEs: EventSource | null = null;
let globalChannels: string = '';
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectDelay = 5000; // Начальная задержка 5с
const MAX_RECONNECT_DELAY = 60000; // Максимум 60с
const listeners = new Set<(data: any) => void>();

function getToken() {
  return localStorage.getItem('token');
}

// Реестр каналов: SSE ведётся по ОБЪЕДИНЕНИЮ всех подписок —
// иначе последний подписчик вытесняет каналы остальных (задачи/почта не обновлялись вживую).
const channelRegistry = new Map<string, number>();
function currentUnionChannels(): string[] {
  return Array.from(channelRegistry.keys());
}

function connect(channels: string[]) {
  const token = getToken();
  if (!token) return null;

  const chKey = channels.join(',');
  if (globalEs && globalChannels === chKey && globalEs.readyState !== EventSource.CLOSED) {
    return globalEs;
  }
  if (globalEs) {
    globalEs.close();
    globalEs = null;
  }

  globalChannels = chKey;
  const es = new EventSource(
    `${API_URL}/api/events?channels=${encodeURIComponent(chKey)}&token=${encodeURIComponent(token)}`
  );

  es.onopen = () => {
    console.log('[SSE] Connected to channels:', chKey);
    reconnectDelay = 5000; // Сброс задержки при успешном подключении
  };

  es.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data.type === 'connected') return;
      for (const cb of listeners) {
        try {
          cb(data);
        } catch (e) {
          console.error('[SSE] Listener error:', e);
        }
      }
    } catch (e) {
      console.error('[SSE] Parse error:', e);
    }
  };

  es.onerror = () => {
    console.warn(`[SSE] Connection error, reconnecting in ${reconnectDelay}ms...`);
    es.close();
    globalEs = null;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      connect(currentUnionChannels());
    }, reconnectDelay);
    // Экспоненциальный рост задержки: 5с -> 10с -> 20с -> 40с -> 60с
    reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);
  };

  globalEs = es;
  return es;
}

export function useRealtime(channels: string[], onMessage: (data: any) => void) {
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  const wrappedCallback = useCallback((data: any) => {
    onMessageRef.current(data);
  }, []);

  useEffect(() => {
    for (const ch of channels) channelRegistry.set(ch, (channelRegistry.get(ch) || 0) + 1);
    listeners.add(wrappedCallback);
    const es = connect(currentUnionChannels());
    return () => {
      for (const ch of channels) {
        const n = (channelRegistry.get(ch) || 1) - 1;
        if (n <= 0) channelRegistry.delete(ch); else channelRegistry.set(ch, n);
      }
      listeners.delete(wrappedCallback);
      if (listeners.size === 0) {
        // подписчиков не осталось — закрываем соединение совсем
        if (es) es.close();
        if (globalEs) { globalEs.close(); globalEs = null; }
        globalChannels = '';
      } else if (globalEs) {
        // Переподключаемся ТОЛЬКО если объединение каналов реально изменилось —
        // иначе каждое монтирование/размонтирование компонента рвёт живое
        // SSE-соединение (churn в логах: subscribed → disconnected каждую
        // навигацию) и пилюли/события теряются на время реконнекта.
        const nextKey = currentUnionChannels().join(',');
        if (nextKey !== globalChannels) {
          globalEs.close();
          globalEs = null;
          connect(currentUnionChannels());
        }
      }
    };
  }, [channels.join(','), wrappedCallback]);
} 