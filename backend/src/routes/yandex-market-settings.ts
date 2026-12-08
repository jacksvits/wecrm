// ===== Настройки плагина «Яндекс Маркет» =====
// Все роуты: авторизация + adminOnly. Публичных путей нет — nginx тенантов не меняем.
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import {
  listYmCampaigns,
  testYmConnection,
  syncPricesToYm,
  syncPricesFromYm,
  syncStocksToYm,
  pollYandexMarketOrders,
  fetchYmOrders,
} from '../lib/yandex-market.js';

const router = Router();

router.use(authMiddleware);
const adminOnly = (req: AuthRequest, res: any, next: any) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Требуются права администратора' });
  }
  next();
};

const settingsSchema = z.object({
  accessToken: z.string().max(500).optional(),
  campaignId: z.string().max(50).optional(),
  isActive: z.boolean().optional(),
  autoSync: z.boolean().optional(),
  importOrders: z.boolean().optional(),
  pricesMode: z.enum(['to_ym', 'from_ym']).optional(),
  stocksMode: z.enum(['to_ym']).optional(),
  pricesIntervalMinutes: z.number().int().min(5).max(1440).optional(),
  stocksIntervalMinutes: z.number().int().min(5).max(1440).optional(),
  ordersIntervalMinutes: z.number().int().min(1).max(1440).optional(),
  defaultAssigneeId: z.string().max(100).nullable().optional(),
});

// GET /api/yandex-market-settings — текущие настройки (токен не возвращаем: только флаг наличия)
router.get('/', async (req, res) => {
  try {
    const settings = await prisma.yandexMarketSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    const [flagged, synced] = await Promise.all([
      prisma.product.count({ where: { syncToYandexMarket: true } }),
      prisma.product.count({ where: { yandexMarketOfferId: { not: null } } }),
    ]);
    let campaigns: any[] | null = null;
    try { campaigns = await listYmCampaigns(); } catch { campaigns = null; }
    const parse = (v: string | null) => { if (!v) return null; try { return JSON.parse(v); } catch { return v; } };
    res.json({
      hasToken: !!settings?.accessToken,
      campaignId: settings?.campaignId || '',
      campaigns,
      isActive: settings?.isActive ?? false,
      autoSync: settings?.autoSync ?? true,
      importOrders: settings?.importOrders ?? true,
      pricesMode: settings?.pricesMode || 'to_ym',
      stocksMode: 'to_ym',
      pricesIntervalMinutes: settings?.pricesIntervalMinutes || 60,
      stocksIntervalMinutes: settings?.stocksIntervalMinutes || 60,
      ordersIntervalMinutes: settings?.ordersIntervalMinutes || 15,
      defaultAssigneeId: settings?.defaultAssigneeId || null,
      lastSyncAt: settings?.lastSyncAt || null,
      lastSyncResult: parse(settings?.lastSyncResult || null),
      lastOrdersSyncAt: settings?.lastOrdersSyncAt || null,
      lastOrdersSyncResult: parse(settings?.lastOrdersSyncResult || null),
      productsFlagged: flagged,
      productsSynced: synced,
    });
  } catch (err: any) {
    console.error('[yandex-market-settings] GET error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/yandex-market-settings — сохранение настроек (только админ; пустой токен = не менять)
router.post('/', adminOnly, async (req, res) => {
  try {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Некорректные данные: ' + parsed.error.issues.map((i: any) => i.message).join(', ') });
    }
    const d = parsed.data;
    const existing = await prisma.yandexMarketSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    const data: any = {};
    if (d.accessToken !== undefined && d.accessToken) data.accessToken = d.accessToken;
    if (d.campaignId !== undefined) data.campaignId = d.campaignId || null;
    if (d.isActive !== undefined) data.isActive = d.isActive;
    if (d.autoSync !== undefined) data.autoSync = d.autoSync;
    if (d.importOrders !== undefined) data.importOrders = d.importOrders;
    if (d.pricesMode !== undefined) data.pricesMode = d.pricesMode;
    if (d.pricesIntervalMinutes !== undefined) data.pricesIntervalMinutes = d.pricesIntervalMinutes;
    if (d.stocksIntervalMinutes !== undefined) data.stocksIntervalMinutes = d.stocksIntervalMinutes;
    if (d.ordersIntervalMinutes !== undefined) data.ordersIntervalMinutes = d.ordersIntervalMinutes;
    if (d.defaultAssigneeId !== undefined) data.defaultAssigneeId = d.defaultAssigneeId || null;
    if (!Object.keys(data).length) return res.status(400).json({ error: 'Нечего сохранять' });

    let settings = existing
      ? await prisma.yandexMarketSettings.update({ where: { id: existing.id }, data })
      : await prisma.yandexMarketSettings.create({ data: { accessToken: d.accessToken || '', ...data } });
    if (!settings.accessToken) {
      return res.status(400).json({ error: 'Сначала укажите OAuth-токен' });
    }
    res.json({ ok: true, hasToken: !!settings.accessToken, campaignId: settings.campaignId });
  } catch (err: any) {
    console.error('[yandex-market-settings] POST error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/yandex-market-settings/test — проверка подключения (только админ)
router.post('/test', adminOnly, async (_req, res) => {
  try {
    const r = await testYmConnection();
    res.json(r);
  } catch (err: any) {
    res.status(502).json({ ok: false, campaigns: 0, error: err.message });
  }
});

// GET /api/yandex-market-settings/campaigns — свежий список магазинов (только админ)
router.get('/campaigns', adminOnly, async (_req, res) => {
  try {
    const campaigns = await listYmCampaigns();
    res.json({ items: campaigns });
  } catch (err: any) {
    res.status(502).json({ error: err.message });
  }
});

// POST /api/yandex-market-settings/sync/prices — синхронизация цен (только админ)
router.post('/sync/prices', adminOnly, async (_req, res) => {
  try {
    const settings = await prisma.yandexMarketSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    const result = settings?.pricesMode === 'from_ym' ? await syncPricesFromYm() : await syncPricesToYm();
    res.json(result);
  } catch (err: any) {
    console.error('[yandex-market-settings] prices sync error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/yandex-market-settings/sync/stocks — синхронизация остатков (только админ)
router.post('/sync/stocks', adminOnly, async (_req, res) => {
  try {
    const result = await syncStocksToYm();
    res.json(result);
  } catch (err: any) {
    console.error('[yandex-market-settings] stocks sync error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/yandex-market-settings/sync/orders — ручной импорт заказов (только админ)
router.post('/sync/orders', adminOnly, async (_req, res) => {
  try {
    const result = await pollYandexMarketOrders();
    res.json(result);
  } catch (err: any) {
    console.error('[yandex-market-settings] orders sync error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/yandex-market-settings/orders?days=7 — просмотр заказов из кабинета (только админ)
router.get('/orders', adminOnly, async (req, res) => {
  try {
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 7));
    const orders = await fetchYmOrders(days);
    res.json({ orders });
  } catch (err: any) {
    res.status(502).json({ error: err.message });
  }
});

export default router;
