/**
 * Единый менеджер MTProto-подключений Telegram (teleproto/GramJS).
 * У каждого пользователя CRM — строго ОДНО подключение на процесс:
 * его совместно используют Telegram Web и слушатель push-уведомлений.
 * Параллельные подключения с одним sessionString вызывают AUTH_KEY_DUPLICATED.
 */
import { prisma } from './prisma.js';
import { sendPushToUser } from './push.js';

const clients = new Map<string, any>();
const inflight = new Map<string, Promise<any>>();
const pushAttached = new WeakSet<object>();

/** Живой кэш статусов «в сети» собеседников (UpdateUserStatus), актуален 10 минут */
const userStatusCache = new Map<string, Map<string, { online: boolean; until: number | null; lastSeen: number | null; approx?: string; at: number }>>();

function toTsLocal(v: any): number | null {
  if (!v) return null;
  if (v instanceof Date) return Math.floor(v.getTime() / 1000);
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 1e12 ? Math.floor(n / 1000) : n;
}

function statusFromUpdate(s: any) {
  switch (s?.className) {
    case 'UserStatusOnline': return { online: true, until: toTsLocal(s.expires), lastSeen: null };
    case 'UserStatusOffline': return { online: false, until: null, lastSeen: toTsLocal(s.was) };
    case 'UserStatusRecently': return { online: false, until: null, lastSeen: null, approx: 'recently' };
    case 'UserStatusLastWeek': return { online: false, until: null, lastSeen: null, approx: 'week' };
    case 'UserStatusLastMonth': return { online: false, until: null, lastSeen: null, approx: 'month' };
    default: return null;
  }
}

/** Статус из живого кэша; null если нет данных или кэш устарел */
export function getLiveUserStatus(userId: string, entityId: string) {
  const e = userStatusCache.get(userId)?.get(entityId);
  if (!e || Date.now() - e.at > 10 * 60_000) return null;
  const { at, ...rest } = e;
  return rest;
}


async function loadGram(): Promise<any> {
  const mod = await import('teleproto');
  const sess = await import('teleproto/sessions');
  return { TelegramClient: mod.TelegramClient, StringSession: sess.StringSession };
}

async function proxyTransport() {
  const raw = process.env.TELEGRAM_PROXY_URL || '';
  try {
    if (raw) {
      const u = new URL(raw);
      const mod: any = await import('teleproto/network/transport/HttpProxyTransport.js');
      return new mod.HttpProxyTransport({ host: u.hostname, port: Number(u.port || 80) });
    }
  } catch { /* прямое подключение */ }
  return undefined;
}

function attachPushHandler(client: any, userId: string) {
  if (pushAttached.has(client)) return;
  pushAttached.add(client);
  client.addEventHandler(async (event: any) => {
    try {
      const upd = event?.update || event;
      if (!upd) return;
      if (upd.className === 'UpdateUserStatus') {
        const st = statusFromUpdate(upd.status);
        const uid = upd.userId?.toString?.() || upd.userId?.value?.toString?.();
        if (!st || !uid) return;
        let cacheMap = userStatusCache.get(userId);
        if (!cacheMap) { cacheMap = new Map(); userStatusCache.set(userId, cacheMap); }
        cacheMap.set(uid, { ...st, at: Date.now() });
        return;
      }
      if (upd.className !== 'UpdateNewMessage') return;
      const m = upd.message;
      if (!m || m.out || m.service) return;
      let name = 'Telegram';
      try {
        const ent = await client.getEntity(m.fromId || m.peerId);
        name = ent?.title || [ent?.firstName, ent?.lastName].filter(Boolean).join(' ') || ent?.username || 'Telegram';
      } catch { /* имя не критично */ }
      const media: any = m.media;
      const text = m.text || m.caption || (media ? (media.photo ? '📷 Фото' : media.document ? '📄 Файл' : '[вложение]') : 'Новое сообщение');
      await sendPushToUser(userId, { title: 'Новое сообщение из Telegram', body: `${name}: ${String(text).slice(0, 130)}`, kind: 'chat', url: '/chat' });
    } catch (e: any) {
      console.log('[TG Push] handler error:', e?.errorMessage || e?.toString());
    }
  });
}

export async function getSharedTelegramClient(userId: string): Promise<any> {
  const existing = clients.get(userId);
  if (existing) {
    try { if (existing.connected) return existing; } catch { /* переподключим */ }
    clients.delete(userId);
    // Обязательно останавливаем фоновый reconnect старого клиента, иначе два
    // подключения с одним auth_key снова вызовут AUTH_KEY_DUPLICATED
    try { await existing.disconnect(); } catch { /* ignore */ }
  }
  const running = inflight.get(userId);
  if (running) return running;

  const init = (async () => {
    const session = await prisma.telegramClientSession.findUnique({ where: { userId } });
    if (!session) {
      const err: any = new Error('Вы не авторизованы в Telegram');
      err.status = 401;
      throw err;
    }
    const settings = await prisma.telegramClientSettings.findFirst();
    if (!settings) {
      const err: any = new Error('Клиент Telegram не настроен. Администратору: укажите API ID и API Hash (my.telegram.org) в настройках Telegram Web.');
      err.status = 400;
      throw err;
    }
    const g = await loadGram();
    const t = await proxyTransport();
    const client = new g.TelegramClient(new g.StringSession(session.sessionString), settings.apiId, settings.apiHash, {
      connectionRetries: 3,
      useWSS: false,
      ...(t ? { transport: t } : {}),
    });
    await client.connect();
    attachPushHandler(client, userId);
    clients.set(userId, client);
    return client;
  })();
  inflight.set(userId, init);
  try {
    return await init;
  } finally {
    inflight.delete(userId);
  }
}

export function registerSharedTelegramClient(userId: string, client: any) {
  clients.set(userId, client);
  attachPushHandler(client, userId);
}

export async function disconnectSharedTelegramClient(userId: string) {
  const c = clients.get(userId);
  clients.delete(userId);
  if (c) { try { await c.disconnect(); } catch { /* ignore */ } }
}

export async function ensureTelegramListener(userId: string) {
  await getSharedTelegramClient(userId);
}

export async function stopTelegramListener(userId: string) {
  await disconnectSharedTelegramClient(userId);
}

export async function initTelegramListeners() {
  try {
    const sessions = await prisma.telegramClientSession.findMany({ select: { userId: true } });
    for (const s of sessions) {
      try { await ensureTelegramListener(s.userId); } catch (e: any) { console.log('[TG Push] init listener failed:', s.userId, e?.message); }
    }
    console.log(`[TG Push] Init done: ${clients.size} listeners`);
  } catch (e: any) {
    console.log('[TG Push] Init error:', e?.message);
  }
}
