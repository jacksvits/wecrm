/**
 * Серверный слушатель MTProto: держит подключение Telegram для каждого
 * залогиненного пользователя CRM и отправляет Web Push (VAPID) о новых
 * сообщениях — работает даже когда CRM закрыта.
 */
import { prisma } from './prisma.js';
import { sendPushToUser } from './push.js';

const listeners = new Map<string, any>();

async function loadGram(): Promise<any> {
  const mod = await import('teleproto');
  const sess = await import('teleproto/sessions');
  return { TelegramClient: mod.TelegramClient, StringSession: sess.StringSession };
}

function proxyTransport() {
  const raw = process.env.TELEGRAM_PROXY_URL || '';
  try {
    if (raw) {
      const u = new URL(raw);
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { HttpProxyTransport } = require('teleproto/network/transport/HttpProxyTransport.js');
      return new HttpProxyTransport({ host: u.hostname, port: Number(u.port || 80) });
    }
  } catch { /* прямое подключение */ }
  return undefined;
}

export async function ensureTelegramListener(userId: string) {
  if (listeners.has(userId)) return;
  const session = await prisma.telegramClientSession.findUnique({ where: { userId } });
  if (!session) return;
  const settings = await prisma.telegramClientSettings.findFirst();
  if (!settings) return;
  const g = await loadGram();
  const t = proxyTransport();
  const client = new g.TelegramClient(new g.StringSession(session.sessionString), settings.apiId, settings.apiHash, {
    connectionRetries: 3,
    ...(t ? { transport: t } : {}),
  });
  await client.connect();
  client.addEventHandler(async (event: any) => {
    try {
      const upd = event?.update || event;
      if (!upd || upd.className !== 'UpdateNewMessage') return;
      const m = upd.message;
      if (!m || m.out || m.service) return;
      let name = 'Telegram';
      try {
        const ent = await client.getEntity(m.fromId || m.peerId);
        name = ent?.title || [ent?.firstName, ent?.lastName].filter(Boolean).join(' ') || ent?.username || 'Telegram';
      } catch { /* имя не критично */ }
      const media: any = m.media;
      const text = m.text || m.caption || (media ? (media.photo ? '📷 Фото' : media.document ? '📄 Файл' : '[вложение]') : 'Новое сообщение');
      await sendPushToUser(userId, { title: name, body: String(text).slice(0, 140), kind: 'chat', url: '/chat' });
    } catch (e: any) {
      console.log('[TG Push] handler error:', e?.errorMessage || e?.toString());
    }
  });
  listeners.set(userId, client);
  console.log(`[TG Push] Listener started for user ${userId}`);
}

export async function stopTelegramListener(userId: string) {
  const c = listeners.get(userId);
  if (c) { try { await c.disconnect(); } catch { /* ignore */ } listeners.delete(userId); }
}

export async function initTelegramListeners() {
  try {
    const sessions = await prisma.telegramClientSession.findMany({ select: { userId: true } });
    for (const s of sessions) {
      try { await ensureTelegramListener(s.userId); } catch (e: any) { console.log('[TG Push] init listener failed:', s.userId, e?.message); }
    }
    console.log(`[TG Push] Init done: ${listeners.size} listeners`);
  } catch (e: any) {
    console.log('[TG Push] Init error:', e?.message);
  }
}
