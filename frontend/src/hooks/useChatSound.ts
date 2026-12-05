import { useEffect, useRef } from 'react';
import { playMessageSound } from '../lib/sound';
import { loadSoundSettings, getSoundSettings } from '../lib/soundSettings';
import { isGlobalChatOpen, isViewingChatRoom } from '../lib/notificationSuppress';

// Звук новых сообщений общего чата на ЛЮБОЙ странице. Компонент GlobalChat
// смонтирован только когда чат открыт (страница /chat или плавающее окно) и
// играет звук сам — пока он открыт, здесь молчим, чтобы не было дубля.
// Чат закрыт — новые сообщения звенят везде, как уведомления о сообщениях.
export function useChatSound(user: any) {
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    let es: EventSource | null = null;
    let stopped = false;
    // Антидубль: при повторном подключении SSE может повторить свежие события —
    // звук играем только для сообщений, которых ещё не было в этой сессии
    loadSoundSettings().catch(() => {});
    const seen = new Set<string>();
    const connect = () => {
      if (stopped) return;
      es = new EventSource(`/api/events?channels=chat&token=${token}`);
      es.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          if (data.channel !== 'chat' || data.action !== 'new_message') return;
          const msg = data.message;
          if (!msg || !msg.id) return;
          if (seen.has(msg.id)) return;
          seen.add(msg.id);
          if (msg.authorId && msg.authorId === userRef.current?.id) return;
          // Чат открыт на экране — звук играет GlobalChat, здесь дубль не нужен
          if (isGlobalChatOpen()) return;
          // Комната этого чата открыта на странице /chat или в панели поддержки —
          // сообщение и так видно в ленте, звук не нужен
          if (isViewingChatRoom(msg.chatId)) return;
          // Этот же чат открыт у меня на ДРУГОМ устройстве/вкладке (heartbeat
          // на сервере) — звук там не нужен, сообщение падает в открытую комнату
          if ((data as any).viewing) return;
          playMessageSound((userRef.current as any)?.soundEnabled, getSoundSettings()?.message ?? null);
        } catch {
          // некорректный кадр — игнорируем
        }
      };
      es.onerror = () => {
        es?.close();
        es = null;
        if (!stopped) setTimeout(connect, 5000);
      };
    };
    connect();
    return () => {
      stopped = true;
      es?.close();
    };
  }, [user?.id]);
}
