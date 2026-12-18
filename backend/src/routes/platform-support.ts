import { Router } from 'express';
import { z } from 'zod';
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma.js';
import { currentTenant, getTenantPrisma } from '../lib/tenant.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { broadcastToUsers } from '../lib/events.js';
import { createNotification, CreateNotificationInput, notificationEmitter } from '../lib/notifications.js';
import { invalidateMenuBadges } from './menu-badges.js';

// Админка платформы: чаты поддержки организаций (tenant-инстансов).
// Платформа не хранит переписку — проксирует запросы в tenant-бэкенды
// по публичному URL с общим токеном SUPPORT_SYNC_TOKEN.

// Роутер служебных уведомлений (без сессии, по общему токену) — монтировать ДО сессионного роутера
export const platformSupportNotifyRouter = Router();

export type SupportNotificationInput = {
  tenant: string;
  tenantName?: string;
  chatId: string;
  fromName: string;
  content?: string;
  excludeUserId?: string;
};

// DI используется regression-тестом: сам production-путь всегда работает через
// createNotification, поэтому БД + notification SSE + ровно один push неразрывны.
export type SupportNotificationDeps = {
  recipients: () => Promise<string[]>;
  create: (input: CreateNotificationInput) => Promise<unknown>;
  invalidate: (userIds: string[]) => void;
  broadcast: (userIds: string[], payload: Record<string, any>) => void;
};

const supportNotificationDeps: SupportNotificationDeps = {
  recipients: async () => {
    const users = await prisma.user.findMany({
      where: { OR: [{ role: { name: 'admin' } }, { role: { canSeeAllSupportTickets: true } }] },
      select: { id: true },
    });
    return users.map(u => u.id);
  },
  create: createNotification,
  invalidate: invalidateMenuBadges,
  broadcast: (userIds, payload) => broadcastToUsers('chat', userIds, payload),
};

export async function notifyPlatformSupportMessage(
  input: SupportNotificationInput,
  deps: SupportNotificationDeps = supportNotificationDeps,
): Promise<string[]> {
  const { tenant, tenantName, chatId, fromName, content = '', excludeUserId } = input;
  const ids = [...new Set((await deps.recipients()).filter(id => id && id !== excludeUserId))];
  if (!ids.length) return [];
  const body = content.length > 100 ? content.slice(0, 100) + '...' : (content || 'Вложение');
  const entityId = `${tenant}:${chatId}`;
  deps.invalidate(ids);
  // Сначала фиксируем уведомления, затем просим меню перечитать счётчик:
  // иначе SSE мог прийти раньше COMMIT и вернуть прежний ноль.
  await Promise.all(ids.map(userId => deps.create({
    userId,
    type: 'comment',
    title: `${fromName} → поддержка (${tenantName || tenant})`,
    body,
    entityType: 'support_chat',
    entityId,
    url: `/platform/support-chats?tenant=${encodeURIComponent(tenant)}&chatId=${encodeURIComponent(chatId)}`,
    pushType: 'chat',
    pushKind: 'chat',
  })));
  deps.invalidate(ids);
  deps.broadcast(ids, {
    action: 'new_message',
    message: {
      id: `appeal-${chatId}-${Date.now()}`,
      chatId,
      tenant,
      content: content || 'Вложение',
      createdAt: new Date().toISOString(),
      author: { id: 'support-appeal', name: `${fromName} (${tenantName || tenant})` },
    },
  });
  return ids;
}

// Уведомление платформы о новом обращении в поддержку tenant'а (для звука/пуша/пилюли админу)
platformSupportNotifyRouter.post('/notify', async (req, res) => {
  try {
    const token = process.env.SUPPORT_SYNC_TOKEN;
    if (!token || req.get('x-support-token') !== token) {
      return res.status(401).json({ error: 'Неверный токен' });
    }
    const { tenant, tenantName, chatId, fromName, content } = z.object({
      tenant: z.string().min(1),
      tenantName: z.string().optional(),
      chatId: z.string().min(1),
      fromName: z.string().min(1),
      content: z.string().default(''),
    }).parse(req.body);

    const ids = await notifyPlatformSupportMessage({ tenant, tenantName, chatId, fromName, content });
    res.json({ ok: true, notified: ids.length });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});


const router = Router();
router.use(authMiddleware);

/** Только главный домен + админ платформы */
function requirePlatformAdmin(req: AuthRequest, res: any, next: any) {
  const t = currentTenant();
  if (!t?.isMain) return res.status(403).json({ error: 'Доступно только на основном домене платформы' });
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Требуются права администратора платформы' });
  next();
}

function tenantUrl(slug: string): string {
  return slug === 'main' ? 'https://welans.cc' : `https://${slug}.welans.cc`;
}

async function callTenant(slug: string, path: string, init?: RequestInit) {
  const token = process.env.SUPPORT_SYNC_TOKEN;
  if (!token) throw new Error('SUPPORT_SYNC_TOKEN не настроен');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(`${tenantUrl(slug)}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        'x-support-token': token,
        ...(init?.headers || {}),
      },
    });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    return body;
  } finally {
    clearTimeout(timer);
  }
}

// Список организаций платформы (первой — основной инстанс)
router.get('/tenants', requirePlatformAdmin, async (req: AuthRequest, res) => {
  const tenants = await prisma.tenant.findMany({
    select: { id: true, slug: true, name: true, status: true, dbName: true },
    orderBy: { name: 'asc' },
  });
  const unreadSupport = await prisma.notification.findMany({
    where: { userId: req.user!.id, readAt: null, type: 'comment', entityType: 'support_chat' },
    select: { entityId: true },
  });
  const unreadByTenant = new Map<string, number>();
  for (const n of unreadSupport) {
    const tenantSlug = String(n.entityId || '').split(':')[0];
    if (tenantSlug) unreadByTenant.set(tenantSlug, (unreadByTenant.get(tenantSlug) || 0) + 1);
  }
  // По каждому tenant'у: число пользователей (без системных обработчиков),
  // логотип из брендинга и число открытых обращений (непрочитанных) в поддержку.
  // Недоступный tenant не должен ломать весь список — поля null/0.
  const enrich = async (t: { id: string; slug: string; dbName?: string | null }) => {
    let usersCount = 0;
    let logoPath: string | null = null;
    try {
      const tPrisma = getTenantPrisma(t.dbName || t.slug);
      const [cnt, branding] = await Promise.all([
        tPrisma.user.count({ where: { role: { is: { isSystemHandler: false } } } }),
        tPrisma.branding.findFirst({ select: { iconPath: true } }),
      ]);
      usersCount = cnt;
      // Иконка приложения из настроек тенанта. /uploads на NFS общий для всех —
      // напрямую с домена тенанта отдастся платформенная иконка, поэтому
      // отдаём файл сами из /app/tenants/<slug>/branding/ (проверка наличия).
      if (branding?.iconPath) {
        const iconFile = path.join('/app/tenants', t.slug, 'branding', 'icon-192x192.png');
        if (fs.existsSync(iconFile)) logoPath = `/api/tenant-icon/${t.slug}.png`;
      }
    } catch (e) {
      console.warn(`[PlatformSupport] tenant ${t.slug} недоступен:`, (e as Error).message);
    }
    const unread = unreadByTenant.get(t.slug) || 0;
    return { usersCount, logoPath, unread };
  };
  const mainInfo = await (async () => {
    let usersCount = 0;
    try {
      usersCount = await prisma.user.count({ where: { role: { is: { isSystemHandler: false } } } });
    } catch { /* ignore */ }
    const unread = unreadByTenant.get('main') || 0;
    return { usersCount, logoPath: null, unread };
  })();
  const rest = await Promise.all(tenants.map(async t => ({ ...t, url: tenantUrl(t.slug), ...(await enrich(t)) })));
  res.json([
    { slug: 'main', name: 'WeLANS (основной)', status: 'active', url: tenantUrl('main'), ...mainInfo },
    ...rest,
  ]);
});

// Список обращений в поддержку организации
// Иконка приложения тенанта (файл из общего NFS: /app/tenants/<slug>/branding/)
// Публичный: иконки тенантов и так отдаются с их доменов как PWA-ассеты,
// а браузерный <img> не может отправить JWT-заголовок — авторизация скрыла бы
// картинки в списке организаций.
router.get('/tenant-icon/:slug.png', (req, res) => {
  let slug = String(req.params.slug || '').replace(/\.png$/i, '').replace(/[^a-z0-9-]/gi, ''); // :slug ловит и .png
  const file = path.join('/app/tenants', slug, 'branding', 'icon-192x192.png');
  if (!slug || !fs.existsSync(file)) { res.status(404).end(); return; }
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  fs.createReadStream(file).pipe(res);
});

router.get('/threads', requirePlatformAdmin, async (req, res) => {
  const slug = String(req.query.slug || '');
  if (!slug) return res.status(400).json({ error: 'Не указана организация' });
  try {
    res.json(await callTenant(slug, '/api/chat/support/threads'));
  } catch (err: any) {
    res.status(502).json({ error: err.message });
  }
});

// Переписка конкретного обращения
router.get('/thread', requirePlatformAdmin, async (req, res) => {
  const slug = String(req.query.slug || '');
  const chatId = String(req.query.chatId || '');
  if (!slug || !chatId) return res.status(400).json({ error: 'Не указана организация или обращение' });
  try {
    res.json(await callTenant(slug, `/api/chat/support/thread?chatId=${encodeURIComponent(chatId)}`));
  } catch (err: any) {
    res.status(502).json({ error: err.message });
  }
});

// Универсальный прокси операций платформы в тредах поддержки
function proxyOp(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', suffix: string) {
  router[method.toLowerCase() as 'get' | 'post' | 'patch' | 'delete'](`/${suffix}`, requirePlatformAdmin, async (req, res) => {
    try {
      const slug = String((req.query.slug || req.body?.slug) || '');
      if (!slug) return res.status(400).json({ error: 'Не указана организация' });
      const query = Object.entries(req.query)
        .filter(([k]) => k !== 'slug')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&');
      const path = `/api/chat/support/${suffix}${query ? `?${query}` : ''}`;
      const init: RequestInit | undefined = method === 'GET' || method === 'DELETE'
        ? undefined
        : { method, body: JSON.stringify(req.body) };
      res.json(await callTenant(slug, path, init));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });
}
proxyOp('POST', 'react');
proxyOp('PATCH', 'message');
proxyOp('POST', 'delete');
proxyOp('POST', 'pin');
proxyOp('POST', 'task');
proxyOp('POST', 'reminder');

// Прочтение — персонально для каждого администратора платформы. В tenant
// отмечаем прочтение для ✓✓, а на платформе закрываем только его уведомления.
router.post('/read', requirePlatformAdmin, async (req: AuthRequest, res) => {
  try {
    const { slug, chatId } = z.object({
      slug: z.string().min(1),
      chatId: z.string().min(1),
    }).parse(req.body);
    const result = await callTenant(slug, '/api/chat/support/read', {
      method: 'POST',
      body: JSON.stringify({ chatId }),
    });
    const entityId = `${slug}:${chatId}`;
    const updated = await prisma.notification.updateMany({
      where: {
        userId: req.user!.id,
        readAt: null,
        type: 'comment',
        entityType: 'support_chat',
        entityId,
      },
      data: { readAt: new Date() },
    });
    invalidateMenuBadges([req.user!.id]);
    notificationEmitter.emit('notification', {
      userId: req.user!.id,
      type: 'read-support',
      entityId,
    });
    broadcastToUsers('chat', [req.user!.id], { action: 'support_read', tenant: slug, chatId });
    res.json({ ...result, notificationsRead: updated.count });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Ответ платформы в конкретное обращение
router.post('/reply', requirePlatformAdmin, async (req, res) => {
  try {
    const { slug, chatId, content } = z.object({
      slug: z.string().min(1),
      chatId: z.string().min(1),
      content: z.string().min(1).max(2000),
    }).parse(req.body);
    res.json(await callTenant(slug, '/api/chat/support/reply', {
      method: 'POST',
      body: JSON.stringify({ chatId, content }),
    }));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
