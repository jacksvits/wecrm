import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { currentTenant } from '../lib/tenant.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';

// Админка платформы: чаты поддержки организаций (tenant-инстансов).
// Платформа не хранит переписку — проксирует запросы в tenant-бэкенды
// по публичному URL с общим токеном SUPPORT_SYNC_TOKEN.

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
  return `https://${slug}.welans.cc`;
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

// Список организаций платформы
router.get('/tenants', requirePlatformAdmin, async (_req, res) => {
  const tenants = await prisma.tenant.findMany({
    select: { slug: true, name: true, status: true },
    orderBy: { name: 'asc' },
  });
  res.json(tenants.map(t => ({ ...t, url: tenantUrl(t.slug) })));
});

// Переписка поддержки организации
router.get('/thread', requirePlatformAdmin, async (req, res) => {
  const slug = String(req.query.slug || '');
  if (!slug) return res.status(400).json({ error: 'Не указана организация' });
  try {
    res.json(await callTenant(slug, '/api/chat/support/thread'));
  } catch (err: any) {
    res.status(502).json({ error: err.message });
  }
});

// Ответ платформы в чат поддержки организации
router.post('/reply', requirePlatformAdmin, async (req, res) => {
  try {
    const { slug, content } = z.object({
      slug: z.string().min(1),
      content: z.string().min(1).max(2000),
    }).parse(req.body);
    res.json(await callTenant(slug, '/api/chat/support/reply', {
      method: 'POST',
      body: JSON.stringify({ content }),
    }));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
