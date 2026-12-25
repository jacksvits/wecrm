import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();
router.use(authMiddleware);

const KINDS = ['products', 'category', 'promocode', 'order_sum'];
const VALUE_TYPES = ['percent', 'fixed'];

function parseBody(b: any) {
  const kind = KINDS.includes(b?.kind) ? b.kind : 'products';
  const valueType = VALUE_TYPES.includes(b?.valueType) ? b.valueType : 'percent';
  const title = String(b?.title || '').trim();
  if (!title) throw new Error('Укажите название акции');
  const value = Number(b?.value ?? 0);
  if (!Number.isFinite(value) || value < 0) throw new Error('Скидка должна быть числом от 0');
  if (valueType === 'percent' && value > 100) throw new Error('Процент скидки не может быть больше 100');
  if (kind === 'promocode' && !String(b?.promoCode || '').trim()) throw new Error('Укажите промокод');
  const numOrNull = (v: any) => (v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));
  const cashbackPercent = Number(b?.cashbackPercent ?? 0);
  if (!Number.isFinite(cashbackPercent) || cashbackPercent < 0 || cashbackPercent > 100) throw new Error('Кэшбэк — от 0 до 100%');
  const limitUses = numOrNull(b?.limitUses);
  const minOrderSum = numOrNull(b?.minOrderSum);
  // datetime-local приходит без часового пояса — трактуем как московское время (МСК = UTC+3),
  // иначе в UTC-контейнере начало акции сдвигалось на +3 часа
  const dateOrNull = (v: any) => {
    if (!v) return null;
    const str = String(v).trim();
    if (/Z$|[+-]\d{2}:?\d{2}$/.test(str)) return new Date(str);
    return new Date(str.length === 16 ? `${str}:00+03:00` : `${str}+03:00`);
  };
  // Защита от рассинхрона клиента: если массив categoryIds пуст, но передан categoryId — сохраняем выбранную категорию
  const rawCategoryIds = Array.isArray(b?.categoryIds) ? b.categoryIds.map(String).filter(Boolean) : [];
  const resolvedCategoryIds = rawCategoryIds.length ? rawCategoryIds : (b?.categoryId ? [String(b.categoryId)] : []);
  return {
    title, kind, valueType, value,
    promoCode: kind === 'promocode' ? String(b.promoCode).trim() : (b?.promoCode ? String(b.promoCode).trim() : null),
    productIds: Array.isArray(b?.productIds) ? b.productIds.map(String) : [],
    categoryIds: resolvedCategoryIds,
    categoryId: resolvedCategoryIds[0] || null,
    minOrderSum: kind === 'order_sum' ? minOrderSum : minOrderSum,
    limitUses: limitUses != null && limitUses > 0 ? Math.floor(limitUses) : null,
    cashbackPercent,
    startAt: dateOrNull(b?.startAt), endAt: dateOrNull(b?.endAt),
    isActive: b?.isActive !== undefined ? !!b.isActive : true,
    description: b?.description || null,
    sortOrder: Number(b?.sortOrder || 0) || 0,
  };
}

const PROMO_STYLES = new Set(['gloss', 'neumorph', 'coverflow', 'glass', 'luxury', 'stack']);
const CARD_STYLES = new Set(['aurora', 'neumorph', 'glass', 'ticket', 'editorial', 'neon']);

router.get('/slider-settings', async (_req, res) => {
  try {
    const rows = await prisma.$queryRawUnsafe(`SELECT slider_style, card_style FROM vitrine_promo_settings WHERE id = 'default'`) as any[];
    const st = rows?.[0]?.slider_style || 'gloss';
    const cs = rows?.[0]?.card_style || 'aurora';
    res.json({ sliderStyle: PROMO_STYLES.has(st) ? st : 'gloss', cardStyle: CARD_STYLES.has(cs) ? cs : 'aurora' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put('/slider-settings', async (req: any, res) => {
  if (!['admin', 'manager'].includes(req.user?.role) && !req.user?.stockAccess) return res.status(403).json({ error: 'Недостаточно прав' });
  const hasSt = req.body?.sliderStyle !== undefined && req.body?.sliderStyle !== null && req.body?.sliderStyle !== '';
  const hasCard = req.body?.cardStyle !== undefined && req.body?.cardStyle !== null && req.body?.cardStyle !== '';
  const st = hasSt ? String(req.body.sliderStyle) : '';
  const card = hasCard ? String(req.body.cardStyle) : '';
  if (hasSt && !PROMO_STYLES.has(st)) return res.status(400).json({ error: 'Неизвестный стиль слайдера' });
  if (hasCard && !CARD_STYLES.has(card)) return res.status(400).json({ error: 'Неизвестный стиль карточек акций' });
  if (!hasSt && !hasCard) return res.status(400).json({ error: 'Не переданы настройки стиля' });
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO vitrine_promo_settings (id, slider_style, card_style, updated_at)
       VALUES ('default', COALESCE($1, 'gloss'), COALESCE($2, 'aurora'), now())
       ON CONFLICT (id) DO UPDATE SET
         slider_style = COALESCE($1, vitrine_promo_settings.slider_style),
         card_style = COALESCE($2, vitrine_promo_settings.card_style),
         updated_at = now()`,
      hasSt ? st : null, hasCard ? card : null,
    );
    const rows = await prisma.$queryRawUnsafe(`SELECT slider_style, card_style FROM vitrine_promo_settings WHERE id = 'default'`) as any[];
    res.json({ sliderStyle: rows?.[0]?.slider_style || 'gloss', cardStyle: rows?.[0]?.card_style || 'aurora' });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get('/', async (_req, res) => {
  try {
    const list = await prisma.discountCampaign.findMany({ orderBy: [{ isActive: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }] });
    res.json(list);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Поиск товаров для выбора в кампании
router.get('/products', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const idsParam = String(req.query.ids || '').split(',').map(s => s.trim()).filter(Boolean);
    const list = await prisma.product.findMany({
      where: idsParam.length
        ? { id: { in: idsParam } }
        : { onVitrine: true, isActive: true, ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { sku: { contains: q, mode: 'insensitive' } }] } : {}) },
      select: { id: true, name: true, sku: true },
      orderBy: { name: 'asc' }, take: 50,
    });
    res.json(list);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get('/categories', async (_req, res) => {
  try {
    const list = await prisma.productCategory.findMany({ select: { id: true, name: true, parentId: true }, orderBy: { name: 'asc' } });
    res.json(list);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post('/', async (req: any, res) => {
  if (!['admin', 'manager'].includes(req.user?.role) && !req.user?.stockAccess) return res.status(403).json({ error: 'Недостаточно прав' });
  try {
    const data = parseBody(req.body || {});
    const c = await prisma.discountCampaign.create({ data });
    res.json(c);
  } catch (e: any) { res.status(400).json({ error: e.message }); }
});

router.patch('/:id', async (req: any, res) => {
  if (!['admin', 'manager'].includes(req.user?.role) && !req.user?.stockAccess) return res.status(403).json({ error: 'Недостаточно прав' });
  try {
    const data = parseBody(req.body || {});
    const c = await prisma.discountCampaign.update({ where: { id: req.params.id }, data });
    res.json(c);
  } catch (e: any) { res.status(400).json({ error: e.message }); }
});

router.delete('/:id', async (req: any, res) => {
  if (!['admin', 'manager'].includes(req.user?.role) && !req.user?.stockAccess) return res.status(403).json({ error: 'Недостаточно прав' });
  try {
    await prisma.discountCampaign.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch (e: any) { res.status(400).json({ error: e.message }); }
});

export default router;
