// ===== Настройки плагина «Авито» =====
// Публичный XML-фид для Автозагрузки: /api/avito-settings/feed/{feedToken} — БЕЗ авторизации
// (его забирает сервер Авито). Все остальные роуты — авторизация + adminOnly.
import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import {
  syncProductsToAvito,
  syncPricesToAvito,
  syncPricesFromAvito,
  importAvitoItems,
  buildAvitoFeed,
} from '../lib/avito.js';

const router = Router();

// --- Автозагрузка: XML-фид по секретному токену (публичный) ---
router.get('/feed/:token', async (req, res) => {
  try {
    const settings = await prisma.avitoSettings.findFirst({
      where: { feedToken: String(req.params.token || '') },
    });
    if (!settings?.feedToken) return res.status(404).send('not found');
    const xml = await buildAvitoFeed();
    res.setHeader('Content-Type', 'text/xml; charset=utf-8');
    res.send(xml);
  } catch (err: any) {
    console.error('[avito-feed] error:', err.message);
    res.status(500).send('error');
  }
});

router.use(authMiddleware);
const adminOnly = (req: AuthRequest, res: any, next: any) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Требуются права администратора' });
  }
  next();
};

const settingsSchema = z.object({
  clientId: z.string().max(200).optional(),
  clientSecret: z.string().max(500).optional(),
  isActive: z.boolean().optional(),
  autoSync: z.boolean().optional(),
  productsMode: z.enum(['to_avito', 'from_avito']).optional(),
  pricesMode: z.enum(['to_avito', 'from_avito']).optional(),
  stocksMode: z.enum(['to_avito']).optional(),
  productsIntervalMinutes: z.number().int().min(5).max(1440).optional(),
  pricesIntervalMinutes: z.number().int().min(5).max(1440).optional(),
  stocksIntervalMinutes: z.number().int().min(5).max(1440).optional(),
});

// GET /api/avito-settings — текущие настройки (без секрета: только флаг его наличия)
router.get('/', async (req, res) => {
  try {
    const settings = await prisma.avitoSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    const [flagged, synced] = await Promise.all([
      prisma.product.count({ where: { syncToAvito: true } }),
      prisma.product.count({ where: { avitoItemId: { not: null } } }),
    ]);
    const proto = (req as any).protocol || 'https';
    const host = (req as any).get?.('host') || 'welans.cc';
    res.json({
      hasClientSecret: !!settings?.clientSecret,
      clientId: settings?.clientId || '',
      isActive: settings?.isActive ?? false,
      autoSync: settings?.autoSync ?? true,
      productsMode: settings?.productsMode || 'to_avito',
      pricesMode: settings?.pricesMode || 'to_avito',
      stocksMode: settings?.stocksMode || 'to_avito',
      productsIntervalMinutes: settings?.productsIntervalMinutes || 60,
      pricesIntervalMinutes: settings?.pricesIntervalMinutes || 60,
      stocksIntervalMinutes: settings?.stocksIntervalMinutes || 60,
      lastSyncAt: settings?.lastSyncAt,
      lastSyncResult: settings?.lastSyncResult ? (() => { try { return JSON.parse(settings.lastSyncResult!); } catch { return settings.lastSyncResult; } })() : null,
      productsFlagged: flagged,
      productsSynced: synced,
      feedUrl: settings?.feedToken ? `${proto}://${host}/api/avito-settings/feed/${settings.feedToken}` : '',
    });
  } catch (err: any) {
    console.error('[avito-settings] GET error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/avito-settings — сохранение настроек (только админ)
router.post('/', adminOnly, async (req, res) => {
  try {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Некорректные данные: ' + parsed.error.issues.map((i: any) => i.message).join(', ') });
    }
    const data: any = {};
    if (parsed.data.clientId !== undefined) data.clientId = parsed.data.clientId;
    if (parsed.data.clientSecret !== undefined && parsed.data.clientSecret) data.clientSecret = parsed.data.clientSecret;
    if (parsed.data.isActive !== undefined) data.isActive = parsed.data.isActive;
    if (parsed.data.autoSync !== undefined) data.autoSync = parsed.data.autoSync;
    if (parsed.data.productsMode !== undefined) data.productsMode = parsed.data.productsMode;
    if (parsed.data.pricesMode !== undefined) data.pricesMode = parsed.data.pricesMode;
    if (parsed.data.stocksMode !== undefined) data.stocksMode = parsed.data.stocksMode;
    if (parsed.data.productsIntervalMinutes !== undefined) data.productsIntervalMinutes = parsed.data.productsIntervalMinutes;
    if (parsed.data.pricesIntervalMinutes !== undefined) data.pricesIntervalMinutes = parsed.data.pricesIntervalMinutes;
    if (parsed.data.stocksIntervalMinutes !== undefined) data.stocksIntervalMinutes = parsed.data.stocksIntervalMinutes;
    if (!Object.keys(data).length) return res.status(400).json({ error: 'Нечего сохранять' });
    let settings = await prisma.avitoSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    settings = settings
      ? await prisma.avitoSettings.update({ where: { id: settings.id }, data })
      : await prisma.avitoSettings.create({ data });
    // токен фида генерируем при первом сохранении
    if (!settings.feedToken) {
      settings = await prisma.avitoSettings.update({
        where: { id: settings.id },
        data: { feedToken: crypto.randomBytes(24).toString('hex') },
      });
    }
    res.json({ ok: true, hasClientSecret: !!settings.clientSecret });
  } catch (err: any) {
    console.error('[avito-settings] POST error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/avito-settings/import — импорт всех объявлений из Авито (только админ)
router.post('/import', adminOnly, async (req, res) => {
  try {
    const result = await importAvitoItems();
    res.json(result);
  } catch (err: any) {
    console.error('[avito-settings] import error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/avito-settings/export — обновить фид + цены привязанных объявлений (только админ)
router.post('/export', adminOnly, async (req, res) => {
  try {
    const result = await syncProductsToAvito();
    res.json(result);
  } catch (err: any) {
    console.error('[avito-settings] export error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/avito-settings/sync/prices — синхронизация цен (только админ)
router.post('/sync/prices', adminOnly, async (req, res) => {
  try {
    const settings = await prisma.avitoSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    const result = settings?.pricesMode === 'from_avito'
      ? await syncPricesFromAvito()
      : await syncPricesToAvito();
    res.json(result);
  } catch (err: any) {
    console.error('[avito-settings] prices sync error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
