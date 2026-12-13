/**
 * Встроенный клиент Telegram (MTProto, teleproto/GramJS).
 * У каждого пользователя CRM — своя сессия и свой личный аккаунт Telegram.
 * App-ключи (apiId/apiHash с my.telegram.org) задаёт администратор один раз.
 * Соединение к Telegram идёт через HTTP CONNECT-туннель (провайдер режет TCP к TG):
 * используем TELEGRAM_PROXY_URL (тот же прокси, что и для Bot API).
 */
import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
const execFileAsync = promisify(execFile);
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { ensureTelegramListener, stopTelegramListener } from '../lib/telegram-listener.js';

const router = Router();

class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

// teleproto тяжёлый — подключаем лениво, чтобы не замедлять старт
let gram: any = null;
async function loadGram(): Promise<any> {
  if (!gram) {
    const mod = await import('teleproto');
    const sess = await import('teleproto/sessions');
    gram = { TelegramClient: mod.TelegramClient, StringSession: sess.StringSession };
  }
  return gram;
}

async function proxyTransport() {
  // TELEGRAM_PROXY_URL вида http://vpn:2080 -> CONNECT-туннель к дата-центрам Telegram
  const raw = process.env.TELEGRAM_PROXY_URL || '';
  try {
    if (raw) {
      const u = new URL(raw);
      const mod: any = await import('teleproto/network/transport/HttpProxyTransport.js');
      return new mod.HttpProxyTransport({ host: u.hostname, port: Number(u.port || 80) });
    }
  } catch (e) {
    console.log('[Telegram Client] Не удалось разобрать TELEGRAM_PROXY_URL, подключаюсь напрямую:', e);
  }
  return undefined; // напрямую (если провайдер не блокирует Telegram)
}

// Клиенты в памяти: userId -> TelegramClient (prisma уже tenant-scoped)
const clients = new Map<string, any>();
// Ожидающие завершения логина: userId -> { client, phone }
const pending = new Map<string, any>();

async function getSettings() {
  return prisma.telegramClientSettings.findFirst();
}

async function buildClient(sessionString: string) {
  const settings = await getSettings();
  if (!settings) {
    throw new HttpError('Клиент Telegram не настроен. Администратору: укажите API ID и API Hash (my.telegram.org) в настройках Telegram Web.', 400);
  }
  const g = await loadGram();
  const t = await proxyTransport();
  const client = new g.TelegramClient(
    new g.StringSession(sessionString),
    settings.apiId,
    settings.apiHash,
    { connectionRetries: 3, useWSS: false, ...(t ? { transport: t } : {}) },
  );
  await client.connect();
  return client;
}

async function cancelPending(userId: string) {
  const p = pending.get(userId);
  if (p) {
    try { await p.client.disconnect(); } catch { /* уже отключён */ }
    pending.delete(userId);
  }
}

async function getClient(req: AuthRequest) {
  if (req.user?.isGuest) throw new HttpError('Гостевой доступ: недоступно', 403);
  const userId = req.user!.id;
  const cached = clients.get(userId);
  if (cached) {
    try { if (cached.connected) return cached; } catch { clients.delete(userId); }
  }
  const session = await prisma.telegramClientSession.findUnique({ where: { userId } });
  if (!session) throw new HttpError('Вы не авторизованы в Telegram', 401);
  const client = await buildClient(session.sessionString);
  clients.set(userId, client);
  return client;
}

// Доступ к клиенту Telegram контролируется флагом роли canAccessTelegramClient
async function roleGate(req: AuthRequest, res: any, next: any) {
  try {
    const u = await prisma.user.findUnique({ where: { id: req.user!.id }, include: { role: true } });
    if (!u?.role?.canAccessTelegramClient) {
      return res.status(403).json({ error: 'Доступ к Telegram Web отключён для вашей роли' });
    }
    next();
  } catch (e) { next(e); }
}

function handleErr(res: any, err: any) {
  const status = err instanceof HttpError ? err.status : 500;
  if (status === 500) console.log('[Telegram Client] Ошибка:', err);
  res.status(status).json({ error: err?.message || 'Внутренняя ошибка' });
}

// --- App-ключи (apiId/apiHash) ---
router.get('/config', authMiddleware, roleGate, async (_req: AuthRequest, res) => {
  try {
    const settings = await getSettings();
    res.json({ configured: !!settings, apiId: settings?.apiId ?? null });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

const configSchema = z.object({ apiId: z.number().int().positive(), apiHash: z.string().min(1) });
router.post('/config', authMiddleware, roleGate, async (req: AuthRequest, res) => {
  try {
    if (req.user?.role !== 'admin') throw new HttpError('Только для администратора', 403);
    const data = configSchema.parse(req.body);
    const existing = await getSettings();
    const settings = existing
      ? await prisma.telegramClientSettings.update({ where: { id: existing.id }, data })
      : await prisma.telegramClientSettings.create({ data });
    res.json({ configured: true, apiId: settings.apiId });
  } catch (err: any) { handleErr(res, err); }
});

// --- Сессия пользователя: статус / логин / выход ---
router.get('/session', authMiddleware, roleGate, async (req: AuthRequest, res) => {
  try {
    const session = await prisma.telegramClientSession.findUnique({ where: { userId: req.user!.id } });
    res.json({
      loggedIn: !!session,
      user: session ? { phone: session.phone, firstName: session.firstName, lastName: session.lastName, username: session.username } : null,
    });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

const loginSchema = z.object({ phone: z.string().min(5) });
router.post('/login', authMiddleware, roleGate, async (req: AuthRequest, res) => {
  try {
    if (req.user?.isGuest) throw new HttpError('Гостевой доступ: недоступно', 403);
    const { phone } = loginSchema.parse(req.body);
    const settings = await getSettings();
    if (!settings) throw new HttpError('Клиент Telegram не настроен (нужны API ID/API Hash)', 400);
    await cancelPending(req.user!.id);
    const g = await loadGram();
    const t = await proxyTransport();
    const client = new g.TelegramClient(new g.StringSession(''), settings.apiId, settings.apiHash, {
      connectionRetries: 3,
      ...(t ? { transport: t } : {}),
    });
    await client.connect();
    const result = await client.sendCode({ apiId: settings.apiId, apiHash: settings.apiHash }, phone);
    pending.set(req.user!.id, { client, phone, phoneCodeHash: result.phoneCodeHash });
    res.json({ phoneCodeHash: result.phoneCodeHash, phone });
  } catch (err: any) { handleErr(res, err); }
});

const verifySchema = z.object({
  phone: z.string().min(5),
  code: z.string().min(3),
  phoneCodeHash: z.string().min(1),
  password: z.string().optional(),
});
router.post('/verify', authMiddleware, roleGate, async (req: AuthRequest, res) => {
  try {
    const data = verifySchema.parse(req.body);
    const p = pending.get(req.user!.id);
    if (!p) throw new HttpError('Сначала запросите код (POST /login)', 400);
    const password = data.password;
    const g2 = await loadGram();
    const Api = (await import('teleproto/tl')).Api;
    let result: any;
    try {
      if (!p.client.connected) await p.client.connect();
      result = await p.client.invoke(new Api.auth.SignIn({
        phoneNumber: p.phone,
        phoneCode: data.code,
        phoneCodeHash: p.phoneCodeHash,
      }));
    } catch (err: any) {
      const msg = err?.errorMessage || String(err?.message || err);
      if (msg === 'SESSION_PASSWORD_NEEDED') {
        if (!password) throw new HttpError('NEED_PASSWORD', 401);
        try {
          const st = await getSettings();
          result = await p.client.signInWithPassword(
            { apiId: st!.apiId, apiHash: st!.apiHash },
            { password: async () => password },
          );
        } catch (e2: any) {
          throw new HttpError(e2?.errorMessage || 'Неверный пароль 2FA', 400);
        }
      } else if (msg === 'PHONE_CODE_INVALID' || msg === 'PHONE_CODE_EXPIRED') {
        throw new HttpError('Неверный или устаревший код. Запросите код заново.', 400);
      } else if (msg.startsWith('FLOOD_WAIT')) {
        const sec = Number(msg.replace('FLOOD_WAIT_', '')) || 300;
        throw new HttpError(`Слишком много попыток входа. Подождите ${Math.ceil(sec / 60)} минут и повторите.`, 429);
      } else {
        throw new HttpError(msg, 400);
      }
    }
    void result;
    const sessionString: string = p.client.session.save();
    const me: any = await p.client.getMe();
    const session = await prisma.telegramClientSession.upsert({
      where: { userId: req.user!.id },
      update: {
        sessionString,
        phone: p.phone,
        firstName: me.firstName || '',
        lastName: me.lastName || '',
        username: me.username || '',
      },
      create: {
        userId: req.user!.id,
        sessionString,
        phone: p.phone,
        firstName: me.firstName || '',
        lastName: me.lastName || '',
        username: me.username || '',
      },
    });
    clients.set(req.user!.id, p.client);
    void ensureTelegramListener(req.user!.id).catch(() => { /* слушатель поднимется позже */ });
    pending.delete(req.user!.id);
    res.json({
      loggedIn: true,
      user: { phone: session.phone, firstName: session.firstName, lastName: session.lastName, username: session.username },
    });
  } catch (err: any) { handleErr(res, err); }
});

router.delete('/session', authMiddleware, roleGate, async (req: AuthRequest, res) => {
  try {
    const cached = clients.get(req.user!.id);
    if (cached) {
      try { await cached.logOut(); } catch { /* сессия могла быть уже недействительна */ }
      try { await cached.disconnect(); } catch { /* игнор */ }
      clients.delete(req.user!.id);
    }
    void stopTelegramListener(req.user!.id);
    await prisma.telegramClientSession.deleteMany({ where: { userId: req.user!.id } });
    res.json({ loggedIn: false });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

// --- Диалоги и переписка ---
router.get('/dialogs', authMiddleware, roleGate, async (req: AuthRequest, res) => {
  try {
    const client = await getClient(req);
    const dialogs = await client.getDialogs({ limit: 100 });
    const items = [] as any[];
    for (const d of dialogs) {
      const entity: any = d.entity || {};
      const name = entity.title
        || [entity.firstName, entity.lastName].filter(Boolean).join(' ')
        || entity.username || 'Чат';
      const last: any = d.message || {};
      items.push({
        id: d.id?.toString(),
        name,
        username: entity.username || null,
        unread: d.unreadCount || 0,
        lastMessage: last.text || last.caption || (last.media ? (last.media.photo ? '📷 Фото' : last.media.document ? `📄 ${last.media.document.attributes?.find((a: any) => a.fileName)?.fileName || 'Файл'}` : '[вложение]') : ''),
        date: toTs(last.date),
        readOutboxMaxId: d.readOutboxMaxId ?? 0,
        photoUrl: entity.photo ? `/api/telegram-client/dialog-photo/${d.id?.toString()}` : null,
      });
    }
    res.json(items);
  } catch (err: any) { handleErr(res, err); }
});

function toTs(v: any): number | null {
  if (!v) return null;
  if (v instanceof Date) return Math.floor(v.getTime() / 1000);
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 1e12 ? Math.floor(n / 1000) : n; // ms -> s
}

function mediaTypeOf(media: any): string | null {
  if (!media) return null;
  if (media.photo) return 'photo';
  if (media.document) return 'document';
  return 'other';
}

router.get('/dialogs/:id/messages', authMiddleware, roleGate, async (req: AuthRequest, res) => {
  try {
    const client = await getClient(req);
    const peer = await client.getEntity(BigInt(req.params.id));
    const messages = await client.getMessages(peer, { limit: 50 });
    const items = [] as any[];
    for (const m of messages) {
      const media = (m as any).media;
      let mediaType: string | null = null;
      let fileName: string | null = null;
      let fileSize: number | null = null;
      let mime: string | null = null;
      if (media) {
        if (media.photo) {
          mediaType = 'photo';
          mime = 'image/jpeg';
        } else if (media.document) {
          const doc = media.document;
          mime = doc.mimeType || null;
          fileName = doc.attributes?.find((a: any) => a.fileName)?.fileName || null;
          fileSize = doc.size ?? null;
          mediaType = mime?.startsWith('video/') ? 'video' : 'file';
        } else {
          mediaType = 'other';
        }
      }
      items.push({
        id: m.id,
        text: (m as any).text || (m as any).caption || '',
        out: !!(m as any).out,
        date: toTs(m.date),
        mediaType,
        fileName,
        fileSize,
        mime,
        mediaUrl: mediaType ? `/api/telegram-client/media/${req.params.id}/${m.id}` : null,
      });
    }
    res.json(items.reverse());
  } catch (err: any) { handleErr(res, err); }
});

router.get('/media/:dialogId/:msgId', authMiddleware, roleGate, async (req: AuthRequest, res) => {
  try {
    const client = await getClient(req);
    const peer = await client.getEntity(BigInt(req.params.dialogId));
    const messages = await client.getMessages(peer, { limit: 1, ids: [Number(req.params.msgId)] });
    const msg: any = messages[0];
    if (!msg || !msg.media) return res.status(404).json({ error: 'Медиа не найдено' });
    const buffer: Buffer = await client.downloadMedia(msg.media);
    const doc: any = msg.media.document;
    const mime = msg.media.photo ? 'image/jpeg' : (doc?.mimeType || 'application/octet-stream');
    const fileName = doc?.attributes?.find((a: any) => a.fileName)?.fileName || null;
    res.set('Content-Type', mime);
    if (fileName) res.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.set('Cache-Control', 'private, max-age=3600');
    res.send(buffer);
  } catch (err: any) { handleErr(res, err); }
});

router.get('/dialog-photo/:id', authMiddleware, roleGate, async (req: AuthRequest, res) => {
  try {
    const client = await getClient(req);
    const entity = await client.getEntity(BigInt(req.params.id));
    const photo: any = await client.downloadProfilePhoto(entity);
    if (!photo) return res.status(404).end();
    res.set('Content-Type', 'image/jpeg');
    res.set('Cache-Control', 'private, max-age=86400');
    res.send(photo);
  } catch (err: any) { handleErr(res, err); }
});


router.post('/dialogs/:id/read', authMiddleware, roleGate, async (req: AuthRequest, res) => {
  try {
    const client = await getClient(req);
    const peer = await client.getEntity(BigInt(req.params.id));
    const last = await client.getMessages(peer, { limit: 1 });
    if (last.length) await client.markAsRead(peer, (last[0] as any).id);
    res.json({ ok: true });
  } catch (err: any) { handleErr(res, err); }
});

// Отправка сообщения: текст и/или файл (multipart, поле file)
const uploadTmp = multer({
  storage: multer.diskStorage({
    destination: '/tmp',
    filename: (_req, file, cb) => {
      // исходное расширение обязательно: без него Telegram получает файл без имени/типа
      const ext = (path.extname(file.originalname || '') || '').toLowerCase().replace(/[^a-z0-9.]/g, '').slice(0, 12);
      cb(null, `tg_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`);
    },
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
});

router.post('/dialogs/:id/messages', authMiddleware, roleGate, uploadTmp.single('file'), async (req: AuthRequest, res) => {
  const tmpPath = req.file?.path;
  try {
    const client = await getClient(req);
    const peer = await client.getEntity(BigInt(req.params.id));
    const text = (req.body.text || '').toString();
    const sendOpts: any = {};
    if (text) sendOpts.message = text;
    let oggPath: string | null = null;
    if (tmpPath) {
      sendOpts.file = tmpPath;
      if (req.body.voice === '1') {
        // голосовые должны быть ogg/opus — конвертируем записанное аудио
        oggPath = tmpPath + '.ogg';
        try {
          await execFileAsync('ffmpeg', ['-y', '-i', tmpPath, '-c:a', 'libopus', '-b:a', '32k', oggPath], { timeout: 60000 });
          sendOpts.file = oggPath;
        } catch (e) {
          console.log('[Telegram Client] ffmpeg-конвертация не удалась, отправляю исходник:', e);
          oggPath = null;
        }
      }
    }
    if (req.body.voice === '1' && tmpPath) {
      const { Api } = await import('teleproto/tl');
      sendOpts.attributes = [new Api.DocumentAttributeAudio({ voice: true, duration: Math.round(Number(req.body.duration || 0)) })];
    }
    if (!Object.keys(sendOpts).length) throw new HttpError('Пустое сообщение', 400);
    const sent: any = await client.sendMessage(peer, sendOpts);
    const mediaType = mediaTypeOf(sent?.media);
    res.json({
      id: sent?.id ?? null,
      sent: true,
      mediaType,
      mediaUrl: mediaType ? `/api/telegram-client/media/${req.params.id}/${sent.id}` : null,
    });
  } catch (err: any) { handleErr(res, err); }
  finally { if (tmpPath) { try { fs.unlinkSync(tmpPath); } catch { } } if (oggPath) { try { fs.unlinkSync(oggPath); } catch { } } }
});

export default router;
