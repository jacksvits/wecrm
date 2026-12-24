import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authMiddleware } from '../middleware/auth.js';
import { syncProductsNow, syncOrdersNow } from '../lib/wordpress-sync.js';

const router = Router();
router.use(authMiddleware);

// POST /api/wordpress/sync/products — двусторонняя синхронизация товаров (вручную)
router.post('/sync/products', async (_req, res) => {
  try {
    const { stats, errors } = await syncProductsNow();
    res.json({ ok: true, stats, errors });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e.message, stats: {}, errors: [] });
  }
});

// POST /api/wordpress/sync/orders — импорт заказов сайта в CRM (вручную)
router.post('/sync/orders', async (req, res) => {
  try {
    const { stats, errors } = await syncOrdersNow(req.body?.after ? String(req.body.after) : undefined);
    res.json({ ok: true, stats, errors });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e.message, stats: {}, errors: [] });
  }
});

// GET /api/wordpress/state — сводка для страницы настроек
router.get('/state', async (_req, res) => {
  try {
    const [links, ordersCount, lastOrders] = await Promise.all([
      prisma.wordpressProductLink.count(),
      prisma.wordpressOrder.count(),
      prisma.wordpressOrder.findMany({ orderBy: { createdAt: 'desc' }, take: 10, include: { contact: { select: { name: true } }, deal: { select: { title: true, stage: true } } } }),
    ]);
    res.json({ links, ordersCount, lastOrders });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/wordpress/products — журнал связанных товаров
router.get('/products', async (req, res) => {
  try {
    const take = Math.min(Number(req.query.limit ?? 200) || 200, 500);
    const items = await prisma.wordpressProductLink.findMany({
      orderBy: { lastSyncAt: 'desc' },
      take,
      include: { product: { select: { id: true, name: true, sku: true, article: true } } },
    });
    res.json({ items });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/wordpress/orders — импортированные заказы
router.get('/orders', async (req, res) => {
  try {
    const take = Math.min(Number(req.query.limit ?? 100) || 100, 500);
    const items = await prisma.wordpressOrder.findMany({
      orderBy: { createdAt: 'desc' },
      take,
      include: { contact: { select: { id: true, name: true } }, deal: { select: { id: true, title: true, stage: true } } },
    });
    res.json({ items });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
