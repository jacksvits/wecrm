import { Router } from 'express';
import { toSVG as bwipToSVG } from 'bwip-js';
import { prisma } from '../lib/prisma.js';
import { authMiddleware } from '../middleware/auth.js';
import { getProductPrice } from '../lib/dependent-prices.js';

// Блок макета этикетки: координаты и размеры в миллиметрах
type LabelBlock = {
  id: string;
  type: 'name' | 'article' | 'barcode' | 'price' | 'text' | 'logo' | 'image' | 'qrcode';
  x: number; y: number; w: number; h: number;
  fontSize?: number; align?: 'left' | 'center' | 'right'; bold?: boolean;
  html?: string; // только для type: 'text' (WYSIWYG)
};

const BLOCK_TYPES = new Set(['name', 'article', 'barcode', 'price', 'text', 'logo', 'image', 'qrcode']);

// Допустимые значения ориентации листа при печати
const ORIENTATIONS = new Set(['auto', 'landscape', 'portrait']);

// Нормализация и валидация макета: обрезаем размеры, отсекаем лишние поля
function normalizeLayout(input: unknown): LabelBlock[] {
  if (!Array.isArray(input)) return [];
  const out: LabelBlock[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const b = raw as Record<string, unknown>;
    if (typeof b.type !== 'string' || !BLOCK_TYPES.has(b.type)) continue;
    const num = (v: unknown, def: number, max: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : def;
    };
    out.push({
      id: typeof b.id === 'string' && b.id ? b.id : `b${out.length}`,
      type: b.type as LabelBlock['type'],
      x: num(b.x, 0, 500), y: num(b.y, 0, 500),
      w: num(b.w, 30, 500), h: num(b.h, 5, 500),
      fontSize: num(b.fontSize, 10, 72),
      align: b.align === 'center' || b.align === 'right' ? b.align : 'left',
      bold: b.bold === true,
      html: b.type === 'text' && typeof b.html === 'string' ? b.html.slice(0, 20000) : undefined,
    });
  }
  return out;
}

// Шаблоны этикеток: CRUD. Авторизация — только на своём префиксе (/api/label-templates),
// чтобы не перехватывать чужие /api/*-роуты (в т.ч. публичные и /api/health).
export const labelTemplateRoutes = Router();
labelTemplateRoutes.use(authMiddleware);

labelTemplateRoutes.get('/', async (_req, res) => {
  const items = await prisma.labelTemplate.findMany({ orderBy: { createdAt: 'asc' } });
  res.json(items);
});

labelTemplateRoutes.post('/', async (req, res) => {
  const { name, widthMm, heightMm, gapMm, orientation, layout, isDefault } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Укажите название шаблона' });
  const data = {
    name: String(name).trim().slice(0, 120),
    widthMm: Number(widthMm) > 0 ? Number(widthMm) : 58,
    heightMm: Number(heightMm) > 0 ? Number(heightMm) : 40,
    gapMm: Number(gapMm) >= 0 ? Number(gapMm) : 2,
    // ориентация листа при печати: auto | landscape | portrait
    orientation: ORIENTATIONS.has(orientation) ? orientation : 'auto',
    layout: normalizeLayout(layout),
    isDefault: isDefault === true,
  };
  if (data.isDefault) await prisma.labelTemplate.updateMany({ data: { isDefault: false } });
  const item = await prisma.labelTemplate.create({ data });
  res.json(item);
});

labelTemplateRoutes.put('/:id', async (req, res) => {
  const { id } = req.params;
  const exist = await prisma.labelTemplate.findUnique({ where: { id } });
  if (!exist) return res.status(404).json({ error: 'Шаблон не найден' });
  const { name, widthMm, heightMm, gapMm, orientation, layout, isDefault } = req.body || {};
  const data: Record<string, unknown> = {};
  if (orientation !== undefined && ORIENTATIONS.has(orientation)) data.orientation = orientation;
  if (name !== undefined) {
    if (!String(name).trim()) return res.status(400).json({ error: 'Укажите название шаблона' });
    data.name = String(name).trim().slice(0, 120);
  }
  if (widthMm !== undefined && Number(widthMm) > 0) data.widthMm = Number(widthMm);
  if (heightMm !== undefined && Number(heightMm) > 0) data.heightMm = Number(heightMm);
  if (gapMm !== undefined && Number(gapMm) >= 0) data.gapMm = Number(gapMm);
  if (layout !== undefined) data.layout = normalizeLayout(layout);
  if (isDefault === true) {
    await prisma.labelTemplate.updateMany({ data: { isDefault: false } });
    data.isDefault = true;
  } else if (isDefault === false) {
    data.isDefault = false;
  }
  const item = await prisma.labelTemplate.update({ where: { id }, data });
  res.json(item);
});

labelTemplateRoutes.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await prisma.labelTemplate.delete({ where: { id } });
    res.json({ ok: true });
  } catch {
    res.status(404).json({ error: 'Шаблон не найден' });
  }
});

// Печать этикеток: данные позиций и штрихкоды. Свой префикс /api/labels.
export const labelPrintRoutes = Router();
labelPrintRoutes.use(authMiddleware);

labelPrintRoutes.post('/print-data', async (req, res) => {
  const { productIds, priceTypeId } = (req.body || {}) as { productIds?: string[]; priceTypeId?: string };
  if (!Array.isArray(productIds) || productIds.length === 0) {
    return res.status(400).json({ error: 'Не выбраны позиции для печати' });
  }
  if (productIds.length > 500) return res.status(400).json({ error: 'Не более 500 позиций за раз' });
  const products = await prisma.product.findMany({
    where: { id: { in: productIds.slice(0, 500) } },
    include: { images: { orderBy: { sortOrder: 'asc' }, take: 1 } },
  });
  // Вид цен: явно выбранный, иначе розничный, иначе первый фиксированный
  let pt = priceTypeId ? await prisma.priceType.findUnique({ where: { id: priceTypeId } }) : null;
  if (!pt) pt = await prisma.priceType.findFirst({ where: { isRetail: true } });
  if (!pt) pt = await prisma.priceType.findFirst({ where: { kind: 'fixed' } });
  // Публичная ссылка на карточку товара витрины — для QR-кода на этикетке
  const host = req.get('host') || 'welans.cc';
  const proto = req.protocol === 'https' ? 'https' : 'https';
  const items = await Promise.all(products.map(async (p) => ({
    id: p.id,
    name: p.name,
    article: p.article,
    barcode: p.barcode,
    unit: p.unit,
    sku: p.sku,
    productUrl: p.article ? `${proto}://${host}/shop?p=${encodeURIComponent(p.article)}` : null,
    price: pt ? await getProductPrice(p.id, pt.id) : null,
    priceTypeName: pt?.name || null,
    imageUrl: p.images[0]?.url || null,
  })));
  res.json({ items, priceType: pt ? { id: pt.id, name: pt.name } : null });
});

labelPrintRoutes.get('/barcode', async (req, res) => {
  const isQr = req.query.format === 'qrcode';
  const text = String(req.query.text || '').trim().slice(0, isQr ? 500 : 64);
  if (!text) return res.status(400).json({ error: 'Пустой штрихкод' });
  let format = String(req.query.format || 'code128');
  if (format === 'ean13') {
    // EAN-13 требует 12 цифр (13-я — контрольная). Не подходит — отдаём code128
    if (!/^\d{12}$/.test(text)) format = 'code128';
  }
  try {
    const svg = isQr
      ? await bwipToSVG({ bcid: 'qrcode', text, eclevel: 'M', scale: 4 })
      : await bwipToSVG({
          bcid: format === 'ean13' ? 'ean13' : 'code128',
          text,
          scale: 2,
          height: 10,
          includetext: true,
          textxalign: 'center',
        });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(svg);
  } catch (e: any) {
    res.status(400).json({ error: `Не удалось построить штрихкод: ${e?.message || e}` });
  }
});
