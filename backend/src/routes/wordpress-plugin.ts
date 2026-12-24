import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authMiddleware } from '../middleware/auth.js';
import { getWpSettings, wooApi, wooBaseUrl } from '../lib/wordpress.js';

const router = Router();

// GET /api/wordpress-plugin/status - { isActive } для меню (любой авторизованный)
router.get('/status', authMiddleware, async (_req, res) => {
  try {
    const s = await prisma.wordpressSettings.findUnique({ where: { id: 1 } });
    res.json({ isActive: s?.isActive === true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Настройки плагина WordPress: GET — состояние без секретов, POST — сохранение, /test — проверка
const saveSchema = z.object({
  isActive: z.boolean().optional(),
  siteUrl: z.string().max(500).optional(),
  // Пустая строка = не менять сохранённый секрет
  consumerKey: z.string().max(255).optional(),
  consumerSecret: z.string().max(255).optional(),
  warehouseId: z.string().max(100).nullable().optional(),
  pullProducts: z.boolean().optional(),
  pushProducts: z.boolean().optional(),
  syncPrice: z.boolean().optional(),
  syncStock: z.boolean().optional(),
  importOrders: z.boolean().optional(),
  // Фронт шлёт объект {wooStatus: dealStage}; строку тоже принимаем (старые клиенты)
  orderStatusMap: z.union([z.record(z.string(), z.string()), z.string()]).optional(),
  orderSyncMinutes: z.number().int().min(0).max(1440).optional(),
  productSyncMinutes: z.number().int().min(0).max(1440).optional(),
  descriptionTemplate: z.string().max(20000).optional(),
});

router.get('/', authMiddleware, async (_req, res) => {
  try {
    const s = await prisma.wordpressSettings.findUnique({ where: { id: 1 } });
    res.json({
      isActive: s?.isActive ?? false,
      siteUrl: s?.siteUrl ?? '',
      consumerKey: s?.consumerKey ?? '',
      hasConsumerSecret: !!s?.consumerSecret,
      warehouseId: s?.warehouseId ?? null,
      pullProducts: s?.pullProducts ?? true,
      pushProducts: s?.pushProducts ?? true,
      syncPrice: s?.syncPrice ?? true,
      syncStock: s?.syncStock ?? true,
      importOrders: s?.importOrders ?? false,
      orderStatusMap: safeJson(s?.orderStatusMap, {}),
      descriptionTemplate: s?.descriptionTemplate ?? '',
      lastProductSyncAt: s?.lastProductSyncAt ?? null,
      lastOrderSyncAt: s?.lastOrderSyncAt ?? null,
      orderSyncMinutes: s?.orderSyncMinutes ?? 15,
      productSyncMinutes: s?.productSyncMinutes ?? 15,
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

function safeJson(text: string | undefined, fallback: any) {
  try { return text ? JSON.parse(text) : fallback; } catch { return fallback; }
}

router.post('/', authMiddleware, async (req, res) => {
  try {
    const parsed = saveSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Некорректные данные' });
    const d = parsed.data;
    const siteUrl = d.siteUrl !== undefined ? d.siteUrl.trim().replace(/\/+$/, '') : undefined;
    const s = await prisma.wordpressSettings.upsert({
      where: { id: 1 },
      update: {
        ...(d.isActive !== undefined ? { isActive: d.isActive } : {}),
        ...(siteUrl !== undefined ? { siteUrl } : {}),
        ...(d.consumerKey !== undefined ? { consumerKey: d.consumerKey.trim() } : {}),
        ...(d.consumerSecret ? { consumerSecret: d.consumerSecret.trim() } : {}),
        ...(d.warehouseId !== undefined ? { warehouseId: d.warehouseId || null } : {}),
        ...(d.pullProducts !== undefined ? { pullProducts: d.pullProducts } : {}),
        ...(d.pushProducts !== undefined ? { pushProducts: d.pushProducts } : {}),
        ...(d.syncPrice !== undefined ? { syncPrice: d.syncPrice } : {}),
        ...(d.syncStock !== undefined ? { syncStock: d.syncStock } : {}),
        ...(d.importOrders !== undefined ? { importOrders: d.importOrders } : {}),
        ...(d.orderStatusMap !== undefined ? { orderStatusMap: typeof d.orderStatusMap === 'string' ? d.orderStatusMap : JSON.stringify(d.orderStatusMap ?? {}) } : {}),
        ...(d.orderSyncMinutes !== undefined ? { orderSyncMinutes: d.orderSyncMinutes } : {}),
        ...(d.productSyncMinutes !== undefined ? { productSyncMinutes: d.productSyncMinutes } : {}),
        ...(d.descriptionTemplate !== undefined ? { descriptionTemplate: d.descriptionTemplate } : {}),
      },
      create: {
        id: 1,
        isActive: d.isActive ?? false,
        siteUrl: siteUrl ?? '',
        consumerKey: (d.consumerKey ?? '').trim(),
        consumerSecret: (d.consumerSecret ?? '').trim(),
        warehouseId: d.warehouseId ?? null,
        pullProducts: d.pullProducts ?? true,
        pushProducts: d.pushProducts ?? true,
        syncPrice: d.syncPrice ?? true,
        syncStock: d.syncStock ?? true,
        importOrders: d.importOrders ?? true,
        orderStatusMap: typeof d.orderStatusMap === 'string' ? d.orderStatusMap : JSON.stringify(d.orderStatusMap ?? {}),
        descriptionTemplate: d.descriptionTemplate ?? '',
      },
    });
    res.json({ ok: true, isActive: s.isActive });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Проверка подключения: лёгкий запрос к магазину по сохранённым или переданным ключам
router.post('/test', authMiddleware, async (req, res) => {
  try {
    const siteUrl = String(req.body?.siteUrl ?? '').trim().replace(/\/+$/, '');
    const consumerKey = String(req.body?.consumerKey ?? '').trim();
    const consumerSecret = String(req.body?.consumerSecret ?? '').trim();
    let settings = await getWpSettings();
    const useProvided = !!(siteUrl && consumerKey && consumerSecret);
    if (useProvided) {
      settings = { ...(settings as any), siteUrl, consumerKey, consumerSecret } as any;
    }
    if (!settings || !settings.siteUrl || !settings.consumerKey || !settings.consumerSecret) {
      return res.status(400).json({ ok: false, error: 'Укажите адрес сайта и ключи REST API WooCommerce' });
    }
    // Проверочный запрос: одна запись системного статуса (или товаров)
    await wooApi('GET', '/system_status', settings);
    res.json({ ok: true, baseUrl: wooBaseUrl(settings.siteUrl) });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

export default router;
