import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authMiddleware } from '../middleware/auth.js';
import { syncProductsNow, syncOrdersNow } from '../lib/wordpress-sync.js';
import { getWpSettings, wooApi, wooBaseUrl } from '../lib/wordpress.js';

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

// GET /api/wordpress/orders-site?status=&page= — живые заказы магазина WooCommerce
// (все заказы сайта, независимо от импорта в сделки) + справочник статусов
router.get('/orders-site', async (req, res) => {
  try {
    const s = await getWpSettings();
    if (!s || !s.isActive || !s.siteUrl || !s.consumerKey || !s.consumerSecret) {
      return res.status(400).json({ error: 'Плагин «WordPress» не активен или не заполнены ключи' });
    }
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const status = String(req.query.status || '').trim();
    const perPage = 50;
    const qs = `?per_page=${perPage}&page=${page}&orderby=date&order=desc` + (status && status !== 'any' ? `&status=${encodeURIComponent(status)}` : '');
    const base = wooBaseUrl(s.siteUrl);
    const sep = qs.startsWith('?') ? '&' : '?';
    const auth = `consumer_key=${encodeURIComponent(s.consumerKey)}&consumer_secret=${encodeURIComponent(s.consumerSecret)}`;
    const url = `${base}/orders${qs}${sep}${auth}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
    const text = await r.text();
    if (!r.ok) {
      let msg = `HTTP ${r.status}`;
      try { msg = JSON.parse(text)?.message ?? msg; } catch { /* не JSON */ }
      throw new Error(`WooCommerce API: ${msg}`);
    }
    const rawOrders: any[] = JSON.parse(text);
    const total = Number(r.headers.get('x-wp-total') || rawOrders.length);

    // Справочник статусов магазина
    let statuses: Record<string, string> = {};
    try {
      const rawStatuses = await wooApi('GET', '/orders/statuses', s);
      // WC /orders/statuses отдаёт { slug: { name, slug } | string } — приводим к строкам
      if (Array.isArray(rawStatuses)) {
        for (const item of rawStatuses) {
          if (item && item.slug) statuses[String(item.slug)] = String(item.name || item.slug);
        }
      } else if (rawStatuses && typeof rawStatuses === 'object') {
        for (const [k, v] of Object.entries(rawStatuses)) {
          statuses[k] = typeof v === 'string' ? v : String((v as any)?.name || k);
        }
      }
    } catch { /* не критично */ }

    // Локальные связки «заказ → сделка/контакт»
    const ids = rawOrders.map(o => Number(o.id)).filter(Boolean);
    const local = ids.length
      ? await prisma.wordpressOrder.findMany({ where: { wooOrderId: { in: ids } }, include: { deal: { select: { title: true, stage: true } } } })
      : [];
    const byWoo = new Map(local.map(l => [l.wooOrderId, l]));

    const items = rawOrders.map(o => {
      const l = byWoo.get(Number(o.id));
      const b = o.billing ?? {};
      const sh = o.shipping ?? {};
      return {
        id: o.id,
        number: String(o.number ?? o.id),
        status: o.status,
        total: Number(o.total ?? 0),
        shippingTotal: Number(o.shipping_total ?? 0),
        currency: o.currency ?? 'RUB',
        dateCreated: o.date_created_gmt ? o.date_created_gmt + 'Z' : (o.date_created ?? null),
        customer: {
          name: `${b.first_name ?? ''} ${b.last_name ?? ''}`.trim() || o.shipping?.first_name || 'Покупатель сайта',
          email: b.email ?? '',
          phone: b.phone ?? '',
          address: [b.address_1, b.address_2, b.city, b.state, b.postcode].filter(Boolean).join(', '),
        },
        shippingAddress: [sh.address_1, sh.city, sh.postcode].filter(Boolean).join(', '),
        paymentMethod: o.payment_method_title ?? '',
        note: o.customer_note ?? '',
        orderKey: o.order_key ?? '',
        items: (o.line_items ?? []).map((li: any) => ({
          name: li.name,
          sku: li.sku ?? '',
          quantity: li.quantity,
          total: Number(li.total ?? 0),
          price: li.price,
        })),
        dealId: l?.dealId ?? null,
        dealTitle: l?.deal?.title ?? null,
        dealStage: l?.deal?.stage ?? null,
      };
    });
    res.json({ items, total, page, perPage, statuses });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/wordpress/orders-site/:id/status — смена статуса заказа НА САЙТЕ (+ локально и в сделке)
router.post('/orders-site/:id/status', async (req, res) => {
  try {
    const s = await getWpSettings();
    if (!s || !s.isActive || !s.siteUrl || !s.consumerKey || !s.consumerSecret) {
      return res.status(400).json({ error: 'Плагин «WordPress» не активен или не заполнены ключи' });
    }
    const wooId = Number(req.params.id);
    const status = String(req.body?.status || '').trim();
    if (!wooId || !status) return res.status(400).json({ error: 'Укажите статус заказа' });

    // Меняем статус на самом сайте WooCommerce
    await wooApi('PUT', `/orders/${wooId}`, s, { status });

    // Синхронизируем локальную запись и связанную сделку (по маппингу статусов)
    await prisma.wordpressOrder.updateMany({ where: { wooOrderId: wooId }, data: { status } });
    let statusMap: Record<string, string> = {};
    try { statusMap = JSON.parse(s.orderStatusMap || '{}'); } catch { /* пусто */ }
    const targetStage = statusMap[status];
    if (targetStage) {
      const stExists = await prisma.status.findFirst({ where: { entityType: 'deal', name: targetStage, isActive: true } });
      if (stExists) {
        const rows = await prisma.wordpressOrder.findMany({ where: { wooOrderId: wooId }, select: { dealId: true } });
        const dealIds = rows.map(r => r.dealId).filter(Boolean) as string[];
        if (dealIds.length) await prisma.deal.updateMany({ where: { id: { in: dealIds } }, data: { stage: targetStage } });
      }
    }
    res.json({ ok: true, status });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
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
