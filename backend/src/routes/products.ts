import { Router } from 'express';
import { attachDependentPrices, getProductPrice } from '../lib/dependent-prices.js';
import { Prisma } from '@prisma/client';
import multer from 'multer';
import * as XLSX from 'xlsx';
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma.js';
import { autoSyncDromBaza } from '../lib/drom.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { importMarketItems, syncProductsToVk, getVkSettings } from '../lib/vk-market.js';
import { syncProductsToOzon, fetchOzonPostings } from '../lib/ozon.js';
import { generateUniqueArticle } from '../lib/article.js';

const router = Router();
import { uploadsRoot, tenantUploadPrefix, tenantContext } from '../lib/tenant.js';
import { shopDirFor, shopUrlPrefix, moveEntry } from '../lib/shop-dir.js';

// Колонки флагов вида цены вне схемы Prisma — имя колонки только из белого списка,
// значение и id передаются bind-параметрами (защита от SQL-инъекций вместо
// интерполяции строк в $executeRawUnsafe)
// Валидация зависимого вида цен: базовый вид должен существовать и быть фиксированным
async function validateDependentPriceType(opts: { id?: string; basePriceTypeId?: string; markupPercent?: unknown }): Promise<string | null> {
  if (!opts.basePriceTypeId) return 'Выберите базовый вид цен';
  if (opts.id && opts.basePriceTypeId === opts.id) return 'Базовый вид цен не может совпадать с текущим';
  const base = await prisma.priceType.findUnique({ where: { id: opts.basePriceTypeId } });
  if (!base) return 'Базовый вид цен не найден';
  if (base.kind === 'dependent') return 'Базовым может быть только фиксированный вид цен';
  const markup = Number(opts.markupPercent ?? 0);
  if (!Number.isFinite(markup) || markup < 0 || markup > 1000) return 'Наценка должна быть числом от 0 до 1000';
  return null;
}

const PRICE_TYPE_FLAG_COLUMNS = new Set(['for_vitrine', 'for_vk', 'for_ozon', 'for_wb', 'for_avito', 'for_wordpress', 'is_retail', 'for_cashless']);
async function setPriceTypeFlag(column: string, id: string, value: boolean) {
  if (!PRICE_TYPE_FLAG_COLUMNS.has(column)) throw new Error(`Неизвестная колонка флага: ${column}`);
  await prisma.$executeRaw`UPDATE price_types SET ${Prisma.raw(column)} = ${value} WHERE id = ${id}`;
}
async function resetPriceTypeFlag(column: string) {
  if (!PRICE_TYPE_FLAG_COLUMNS.has(column)) throw new Error(`Неизвестная колонка флага: ${column}`);
  await prisma.$executeRaw`UPDATE price_types SET ${Prisma.raw(column)} = false`;
}

// Кэш отправлений OZON для виджета «Самые продаваемые» — выборка из кабинета идёт до 50 запросов, кэшируем на 10 минут.
// Строго по тенантам: у каждой организации (и у главного домена) свой кабинет OZON и свои отправления.
const ozonPostingsCache = new Map<string, { at: number; items: any[] }>();
const OZON_POSTINGS_CACHE_TTL = 10 * 60 * 1000;

// Нормализация тегов карточки: обрезка пробелов, без дубликатов и пустых значений
function normalizeTags(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    const tag = String(item ?? '').trim().slice(0, 50);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

/**
 * Аналоги: для карточек из группы подставляет остатки держателя группы —
 * снаружи у всех карточек группы единое количество («главной» карточки нет,
 * держатель — служебный: на нём физически ведутся балансы).
 * Проставляет флаг sharedStock у карточек, входящих в группу из 2+ позиций.
 */
async function applySharedStocks(products: any[]): Promise<any[]> {
  const groupIds = [...new Set(products.map(p => p.analogGroupId).filter(Boolean))] as string[];
  if (!groupIds.length) return products;
  const groups = await prisma.productAnalogGroup.findMany({ where: { id: { in: groupIds } } });
  const holderByGroup = new Map(groups.map(g => [g.id, g.stockProductId]));
  const groupSize = new Map<string, number>();
  for (const p of products) if (p.analogGroupId) groupSize.set(p.analogGroupId, (groupSize.get(p.analogGroupId) || 0) + 1);
  const stocksByHolder = new Map<string, any[]>();
  for (const p of products) {
    const holderId = p.analogGroupId ? holderByGroup.get(p.analogGroupId) : null;
    if (holderId && p.id === holderId) stocksByHolder.set(holderId, p.stocks || []);
  }
  return products.map(p => {
    const holderId = p.analogGroupId ? holderByGroup.get(p.analogGroupId) : null;
    if (!holderId || (groupSize.get(p.analogGroupId) || 0) < 2) return p;
    const shared = stocksByHolder.get(holderId) || [];
    return { ...p, stocks: shared.map((b: any) => ({ ...b })), sharedStock: true, analogCount: groupSize.get(p.analogGroupId) || 0 };
  });
}

// ===== Вариативные группы: поля объединения карточек =====
const VARIANT_KEY_FIELDS: Record<string, { label: string; format: (p: any) => string }> = {
  width:  { label: 'Ширина',      format: (p: any) => (p.width  != null ? `${p.width} мм` : '—') },
  height: { label: 'Высота',      format: (p: any) => (p.height != null ? `${p.height} мм` : '—') },
  depth:  { label: 'Глубина',     format: (p: any) => (p.depth  != null ? `${p.depth} мм` : '—') },
  weight: { label: 'Вес',         format: (p: any) => (p.weight != null ? `${p.weight} кг` : '—') },
  brand:  { label: 'Бренд',       format: (p: any) => p.brand || '—' },
  unit:   { label: 'Ед. изм.',    format: (p: any) => p.unit || '—' },
  sku:    { label: 'Артикул SKU', format: (p: any) => p.sku || '—' },
};
const variantValueOf = (p: any, keyField: string) => (VARIANT_KEY_FIELDS[keyField] || VARIANT_KEY_FIELDS.width).format(p);
const variantKeyLabel = (keyField: string) => (VARIANT_KEY_FIELDS[keyField] || VARIANT_KEY_FIELDS.width).label;

/** Поля объединения группы (мультипараметр): JSON-массив в keyFields или одно keyField. */
const groupKeyFields = (g: any): string[] => {
  try {
    const arr = g?.keyFields ? JSON.parse(String(g.keyFields)) : null;
    if (Array.isArray(arr) && arr.length) {
      const ok = arr.map(String).filter((f: string) => !!VARIANT_KEY_FIELDS[f]);
      if (ok.length) return ok;
    }
  } catch { /* ignore */ }
  return [VARIANT_KEY_FIELDS[g?.keyField] ? g.keyField : 'width'];
};
/** Значения варианта по всем полям группы. */
const variantValuesOf = (p: any, fields: string[]) => fields.map((f) => variantValueOf(p, f));
/** Подписи полей группы для UI. */
const variantFieldsMeta = (fields: string[]) => fields.map((f) => ({ key: f, label: variantKeyLabel(f) }));

/**
 * Витрина + вариативные группы:
 * - показываем только главную карточку группы, остальные скрываем;
 * - к главной прикрепляем variants[] (id/value/price/stockTotal/unit) и variantMinPrice («от X ₽»).
 */
const attachVariantGroups = async (products: any[], flaggedVitrineIds: Set<string>, cashlessIds: Set<string>) => {
  const groupIds = Array.from(new Set(products.map((p: any) => p.variantGroupId).filter(Boolean))) as string[];
  if (!groupIds.length) return products;
  const groups = await prisma.variantGroup.findMany({ where: { id: { in: groupIds } } });
  const groupById = new Map(groups.map((g: any) => [g.id, g]));
  const members = await prisma.product.findMany({
    where: { variantGroupId: { in: groupIds }, isActive: true },
    include: {
      stocks: {
        where: { warehouse: { isActive: true } },
        include: { warehouse: { select: { name: true, address: true, workSchedule: true, phone: true } } },
      },
      prices: { include: { priceType: { select: { label: true, sortOrder: true } } } },
      images: { orderBy: { sortOrder: 'asc' } },
    },
    orderBy: { name: 'asc' },
  });
  await attachDependentPrices(members as any);
  const membersByGroup = new Map<string, any[]>();
  for (const m of members as any[]) {
    const arr = membersByGroup.get(m.variantGroupId) || [];
    arr.push(m);
    membersByGroup.set(m.variantGroupId, arr);
  }
  const pickPrice = (p: any) => {
    const visible = (p.prices || []).filter((pr: any) => flaggedVitrineIds.has(pr.priceTypeId));
    const cash = visible.filter((pr: any) => !cashlessIds.has(pr.priceTypeId));
    const pool = cash.length ? cash : visible;
    if (!pool.length) return null;
    const best = pool.reduce((a: any, b: any) => (a.price <= b.price ? a : b));
    return { price: best.price, label: best.priceType?.label };
  };
  const result: any[] = [];
  for (const p of products) {
    const gid = (p as any).variantGroupId;
    const group = gid ? groupById.get(gid) : null;
    if (!group) { result.push(p); continue; }
    const groupMembers = membersByGroup.get(gid) || [];
    const mainId = group.mainProductId || groupMembers[0]?.id;
    if (p.id !== mainId) continue; // не главную карточку группы на витрине не показываем
    const gFields = groupKeyFields(group);
    const variants = groupMembers.map((m: any) => {
      const stockTotal = (m.stocks || []).reduce((s: number, st: any) => s + Math.max((st.quantity || 0) - (st.reserved || 0), 0), 0);
      const price = pickPrice(m);
      const vals = variantValuesOf(m, gFields);
      return {
        // Полная карточка варианта: модалка витрины переключается на неё целиком (фото, цены, склады, описание)
        ...m,
        prices: (m.prices || []).map((pr: any) => ({ ...pr, priceType: { ...pr.priceType, forVitrine: flaggedVitrineIds.has(pr.priceTypeId), forCashless: cashlessIds.has(pr.priceTypeId) } })),
        values: vals,
        value: vals.join(' · '),
        price: price?.price ?? null,
        priceTypeLabel: price?.label ?? null,
        stockTotal,
      };
    });
    const prices = variants.map((v: any) => v.price).filter((x: any) => typeof x === 'number');
    result.push({
      ...p,
      variants,
      variantKeyLabel: gFields.map(variantKeyLabel).join(' + '),
      variantFields: variantFieldsMeta(gFields),
      variantMinPrice: prices.length ? Math.min(...prices) : null,
    });
  }
  return result;
};

/**
 * GET /api/products/vitrine
 * Витрина магазина: активные позиции с отметкой «На витрине», с ценами, остатками и фото.
 * Публичный роут — объявлен до authMiddleware, чтобы витрину видели посетители без входа в CRM
 */
router.get('/vitrine', async (_req, res) => {
  try {
    // Флаги «на витрине» — мультивыбор: отмеченных видов цены может быть несколько
    const flaggedRows = await prisma.$queryRawUnsafe(`SELECT id, for_cashless FROM price_types WHERE for_vitrine = true`) as any[];
    const flaggedVitrineIds = new Set((flaggedRows as any[]).map((r: any) => r.id));
    const cashlessIds = new Set((flaggedRows as any[]).filter((r: any) => r.for_cashless).map((r: any) => r.id));
    const productsRaw = await prisma.product.findMany({
      where: { onVitrine: true, isActive: true, division: 'sale' },
      include: {
        stocks: {
          // На витрине показываем остатки только активных складов
          where: { warehouse: { isActive: true } },
          include: { warehouse: { select: { name: true, address: true, workSchedule: true, phone: true } } },
        },
        prices: { include: { priceType: { select: { label: true, sortOrder: true } } } },
        images: { orderBy: { sortOrder: 'asc' } },
      },
      orderBy: { name: 'asc' },
    });
    await attachDependentPrices(productsRaw as any);
    let products = (productsRaw as any[]).map((prod) => ({
      ...prod,
      prices: (prod.prices || []).map((pr: any) => ({ ...pr, priceType: { ...pr.priceType, forVitrine: flaggedVitrineIds.has(pr.priceTypeId), forCashless: cashlessIds.has(pr.priceTypeId) } })),
    }));
    // Аналоги: у всех карточек группы — единый остаток держателя
    products = await applySharedStocks(products);
    // Вариативные группы: на витрине — только главная карточка, с вариантами внутри
    products = await attachVariantGroups(products, flaggedVitrineIds, cashlessIds);
    res.json(await withPriceFrom(products));
  } catch (err: any) {
    console.error('[products:vitrine]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/products/vitrine/categories
 * Каталог витрины: категории, в которых есть товары на витрине, вместе с родительскими группами.
 * Плоский список — дерево строит фронтенд. Публичный роут, как и сама витрина.
 */
router.get('/vitrine/categories', async (_req, res) => {
  try {
    const vitrineProducts = await prisma.product.findMany({
      where: { onVitrine: true, isActive: true, categoryId: { not: null } },
      select: { categoryId: true },
    });
    const usedIds = [...new Set(vitrineProducts.map((p) => p.categoryId as string))];
    if (!usedIds.length) return res.json([]);
    // На витрине не показываем категории производства — только реализация
    const all = await prisma.productCategory.findMany({
      where: { division: 'sale' },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, isGroup: true, parentId: true },
    });
    const byId = new Map(all.map((c) => [c.id, c]));
    // поднимаемся от каждой используемой категории к корню, собирая все предки
    const include = new Set<string>();
    for (const id of usedIds) {
      let cur = byId.get(id);
      const guard = new Set<string>();
      while (cur && !guard.has(cur.id)) {
        guard.add(cur.id);
        include.add(cur.id);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
    }
    res.json(all.filter((c) => include.has(c.id)));
  } catch (err: any) {
    console.error('[products:vitrine:categories]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/products/vitrine/warehouses
 * Активные склады с контактами — для выбора самовывоза на публичной витрине. Публичный роут.
 */
router.get('/vitrine/warehouses', async (_req, res) => {
  try {
    const warehouses = await prisma.warehouse.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, name: true, address: true, workSchedule: true, phone: true },
    });
    res.json(warehouses);
  } catch (err: any) {
    console.error('[products:vitrine/warehouses]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/products/meta/map-config
 * Конфиг карт для карточки товара: 2ГИС (если плагин активен) или Яндекс Карты.
 * Публичный роут (ключи карт — публичные, для JS API в браузере).
 */
router.get('/meta/map-config', async (_req, res) => {
  try {
    const [dgis, yandex] = await Promise.all([
      prisma.dgisSettings.findFirst({ select: { apiKey: true, isActive: true } }),
      prisma.yandexSettings.findFirst({ select: { apiKey: true } }),
    ]);
    if (dgis?.isActive && dgis.apiKey) return res.json({ provider: 'dgis', apiKey: dgis.apiKey });
    if (yandex?.apiKey) return res.json({ provider: 'yandex', apiKey: yandex.apiKey });
    res.json({ provider: null });
  } catch (err: any) {
    console.error('[products:map-config]', err);
    res.status(500).json({ error: err.message });
  }
});

router.use(authMiddleware);

// Полный путь категории «Группа / ... / Вид» — для выгрузки позиции в группу 1С
async function categoryPathString(categoryId: string): Promise<string | null> {
  const all = await prisma.productCategory.findMany({ select: { id: true, name: true, parentId: true } });
  const byId = new Map(all.map((c) => [c.id, c]));
  const path: string[] = [];
  let cur = byId.get(categoryId);
  const guard = new Set<string>();
  while (cur && !guard.has(cur.id)) {
    guard.add(cur.id);
    path.unshift(cur.name);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return path.length ? path.join(' / ') : null;
}

// id категории и всех её потомков (множество посещённых — защита от циклов)
async function categorySubtreeIds(rootId: string): Promise<string[]> {
  const all = await prisma.productCategory.findMany({ select: { id: true, parentId: true } });
  const childrenOf = new Map<string, string[]>();
  for (const c of all) {
    const list = childrenOf.get(c.parentId || '') ?? [];
    list.push(c.id);
    childrenOf.set(c.parentId || '', list);
  }
  const ids: string[] = [];
  const stack = [rootId];
  const seen = new Set<string>();
  while (stack.length) {
    const cur = stack.pop()!;
    if (seen.has(cur)) continue;
    seen.add(cur);
    ids.push(cur);
    for (const ch of childrenOf.get(cur) ?? []) stack.push(ch);
  }
  return ids;
}

// Обновляет строковый путь «Группа / ... / Вид» у товаров поддерева категории
// (после переименования/переноса категории пути в карточках товаров устаревают)
async function recalcCategoryPaths(rootId: string): Promise<void> {
  const ids = await categorySubtreeIds(rootId);
  const all = await prisma.productCategory.findMany({ select: { id: true, name: true, parentId: true } });
  const byId = new Map(all.map((c) => [c.id, c]));
  const pathOf = (categoryId: string): string | null => {
    const path: string[] = [];
    let cur = byId.get(categoryId);
    const guard = new Set<string>();
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id);
      path.unshift(cur.name);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return path.length ? path.join(' / ') : null;
  };
  const products = await prisma.product.findMany({ where: { categoryId: { in: ids } }, select: { id: true, categoryId: true } });
  for (const p of products) {
    if (!p.categoryId) continue;
    const path = pathOf(p.categoryId);
    if (path) await prisma.product.update({ where: { id: p.id }, data: { category: path } });
  }
}

// Подмешивает в цены товаров флаг «от» (колонка price_from вне схемы Prisma — как for_vitrine)
async function withPriceFrom<T extends { prices?: any[] }>(products: T[]): Promise<T[]> {
  if (!products.length) return products;
  // Зависимые виды цен: подставляем вычисленные значения (материализации нет — расчёт при чтении)
  await attachDependentPrices(products as unknown as { id: string; prices: any[] }[]);
  // Только цены показываемых товаров — без полного скана product_prices
  const priceIds = products.flatMap((p) => (p.prices || []).map((pr: any) => pr?.id).filter(Boolean));
  if (!priceIds.length) return products;
  const rows = await prisma.$queryRaw<{ id: string; price_from: boolean | null }[]>`
    SELECT id, price_from FROM product_prices WHERE id IN (${Prisma.join(priceIds)})`;
  const flags = new Map(rows.map((r) => [r.id as string, !!r.price_from]));
  for (const p of products) {
    if (p.prices) p.prices = p.prices.map((pr: any) => ({ ...pr, priceFrom: flags.get(pr.id) ?? false }));
  }
  return products;
}

/* ============ Справочники (до /:id!) ============ */

/**
 * GET /api/products/meta/warehouses
 * Список складов
 */
router.get('/meta/warehouses', async (req, res) => {
  try {
    const { division } = req.query;
    const where: any = division === 'sale' || division === 'production' ? { division } : {};
    const warehouses = await prisma.warehouse.findMany({ where, orderBy: { sortOrder: 'asc' } });
    res.json(warehouses);
  } catch (err: any) {
    console.error('[products:warehouses:list]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products/meta/warehouses
 * Создать склад
 */
router.post('/meta/warehouses', async (req, res) => {
  try {
    const { name, location, address, workSchedule, phone, sortOrder, division } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: 'Название обязательно' });
    const count = await prisma.warehouse.count();
    const warehouse = await prisma.warehouse.create({
      data: {
        name: name.trim(),
        division: division === 'production' ? 'production' : 'sale',
        location: location?.trim() || null,
        address: address?.trim() || null,
        workSchedule: workSchedule?.trim() || null,
        phone: phone?.trim() || null,
        sortOrder: sortOrder ?? count + 1,
      },
    });
    res.status(201).json(warehouse);
  } catch (err: any) {
    console.error('[products:warehouses:create]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * PATCH /api/products/meta/warehouses/:id
 * Обновить склад
 */
router.patch('/meta/warehouses/:id', async (req, res) => {
  try {
    const { name, location, address, workSchedule, phone, isActive, sortOrder } = req.body;
    const existing = await prisma.warehouse.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Склад не найден' });
    const data: any = {};
    if (name !== undefined) data.name = name.trim();
    if (location !== undefined) data.location = location?.trim() || null;
    if (address !== undefined) data.address = address?.trim() || null;
    if (workSchedule !== undefined) data.workSchedule = workSchedule?.trim() || null;
    if (phone !== undefined) data.phone = phone?.trim() || null;
    if (isActive !== undefined) data.isActive = !!isActive;
    if (sortOrder !== undefined) data.sortOrder = Number(sortOrder);
    const warehouse = await prisma.warehouse.update({ where: { id: req.params.id }, data });
    res.json(warehouse);
  } catch (err: any) {
    console.error('[products:warehouses:update]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/products/meta/warehouses/:id
 * Удалить склад (только без движений)
 */
router.delete('/meta/warehouses/:id', async (req, res) => {
  try {
    const movements = await prisma.stockMovement.count({ where: { warehouseId: req.params.id } });
    if (movements > 0) return res.status(400).json({ error: 'Нельзя удалить склад с движениями' });
    await prisma.warehouse.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[products:warehouses:delete]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/products/meta/price-types
 * Список видов цен
 */
router.get('/meta/price-types', async (req, res) => {
  try {
    const { division } = req.query;
    const where: any = division === 'sale' || division === 'production' ? { division } : {};
    const priceTypes = await prisma.priceType.findMany({ where, orderBy: { sortOrder: 'asc' } });
    const flagRows = await prisma.$queryRawUnsafe(`SELECT id, for_vitrine, for_vk, is_retail, for_cashless FROM price_types`) as any[];
    const flagMap = new Map(flagRows.map((r: any) => [r.id, r]));
    res.json(priceTypes.map((pt: any) => {
      const f = flagMap.get(pt.id);
      return { ...pt, forVitrine: !!f?.for_vitrine, forVk: !!f?.for_vk, isRetail: !!f?.is_retail, forCashless: !!f?.for_cashless };
    }));
  } catch (err: any) {
    console.error('[products:price-types:list]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products/meta/price-types
 * Создать вид цены
 */
router.post('/meta/price-types', async (req, res) => {
  try {
    const { name, label, color, sortOrder, forVitrine, forVk, forOzon, forWb, forAvito, forWordpress, isRetail, forCashless, division, kind, basePriceTypeId, markupPercent, roundEnabled, roundTo } = req.body;
    if (!name?.trim() || !label?.trim()) return res.status(400).json({ error: 'Название и метка обязательны' });
    const count = await prisma.priceType.count();
    // Валидация зависимого вида цен
    if (kind === 'dependent') {
      const valErr = await validateDependentPriceType({ basePriceTypeId, markupPercent });
      if (valErr) return res.status(400).json({ error: valErr });
    }

    const priceType = await prisma.priceType.create({
      data: {
        name: name.trim(), label: label.trim(), color: color || '#f0f0f0', sortOrder: sortOrder ?? count + 1, division: division === 'production' ? 'production' : 'sale',
        kind: kind === 'dependent' ? 'dependent' : 'fixed',
        basePriceTypeId: kind === 'dependent' ? basePriceTypeId : null,
        markupPercent: kind === 'dependent' && markupPercent !== undefined && markupPercent !== null ? Number(markupPercent) : null,
        roundEnabled: kind === 'dependent' ? !!roundEnabled : false,
        roundTo: kind === 'dependent' && roundTo !== undefined && roundTo !== null ? Number(roundTo) : 100,
      },
    });
    if (forVitrine) await setPriceTypeFlag('for_vitrine', priceType.id, true);
    if (isRetail) await setPriceTypeFlag('is_retail', priceType.id, true);
    if (forCashless) await setPriceTypeFlag('for_cashless', priceType.id, true);
    if (forVk) { await resetPriceTypeFlag('for_vk'); await setPriceTypeFlag('for_vk', priceType.id, true); }
    // опция «Ozon»: эксклюзивный флаг — отмеченным может быть только один вид цен
    if (forOzon) { await resetPriceTypeFlag('for_ozon'); await setPriceTypeFlag('for_ozon', priceType.id, true); }
    // опция «WB»: эксклюзивный флаг — отмеченным может быть только один вид цен
    if (forWb) { await resetPriceTypeFlag('for_wb'); await setPriceTypeFlag('for_wb', priceType.id, true); }
    // опция «Авито»: эксклюзивный флаг — отмеченным может быть только один вид цен
    if (forAvito) { await resetPriceTypeFlag('for_avito'); await setPriceTypeFlag('for_avito', priceType.id, true); }
    // опция «WordPress»: эксклюзивный флаг — отмеченным может быть только один вид цен
    if (forWordpress) { await resetPriceTypeFlag('for_wordpress'); await setPriceTypeFlag('for_wordpress', priceType.id, true); }
    res.status(201).json(priceType);
  } catch (err: any) {
    if (err.code === 'P2002') return res.status(400).json({ error: 'Такой вид цены уже есть' });
    console.error('[products:price-types:create]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * PATCH /api/products/meta/price-types/:id
 * Обновить вид цены
 */
router.patch('/meta/price-types/:id', async (req, res) => {
  try {
    const { label, color, isActive, sortOrder } = req.body;
    const existing = await prisma.priceType.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Вид цены не найден' });
    const data: any = {};
    if (label !== undefined) data.label = label.trim();
    if (color !== undefined) data.color = color;
    if (isActive !== undefined) data.isActive = !!isActive;
    if (sortOrder !== undefined) data.sortOrder = Number(sortOrder);
    if (req.body.isRetail !== undefined) {
      await setPriceTypeFlag('is_retail', req.params.id, !!req.body.isRetail);
    }
    if (req.body.forCashless !== undefined) {
      await setPriceTypeFlag('for_cashless', req.params.id, !!req.body.forCashless);
    }
    if (req.body.forVitrine !== undefined) {
      await setPriceTypeFlag('for_vitrine', req.params.id, !!req.body.forVitrine);
    }
    if (req.body.forVk !== undefined) {
      if (req.body.forVk) { await resetPriceTypeFlag('for_vk'); await setPriceTypeFlag('for_vk', req.params.id, true); }
      else await setPriceTypeFlag('for_vk', req.params.id, false);
    }
    // опция «Ozon»: эксклюзивный флаг — при включении снимаем с остальных видов цен
    if (req.body.forOzon !== undefined) {
      if (req.body.forOzon) { await resetPriceTypeFlag('for_ozon'); await setPriceTypeFlag('for_ozon', req.params.id, true); }
      else await setPriceTypeFlag('for_ozon', req.params.id, false);
    }
    // опция «WB»: эксклюзивный флаг — при включении снимаем с остальных видов цен
    if (req.body.forWb !== undefined) {
      if (req.body.forWb) { await resetPriceTypeFlag('for_wb'); await setPriceTypeFlag('for_wb', req.params.id, true); }
      else await setPriceTypeFlag('for_wb', req.params.id, false);
    }
    // опция «Авито»: эксклюзивный флаг — при включении снимаем с остальных видов цен
    if (req.body.forAvito !== undefined) {
      if (req.body.forAvito) { await resetPriceTypeFlag('for_avito'); await setPriceTypeFlag('for_avito', req.params.id, true); }
      else await setPriceTypeFlag('for_avito', req.params.id, false);
    }
    // опция «WordPress»: эксклюзивный флаг — при включении снимаем с остальных видов цен
    if (req.body.forWordpress !== undefined) {
      if (req.body.forWordpress) { await resetPriceTypeFlag('for_wordpress'); await setPriceTypeFlag('for_wordpress', req.params.id, true); }
      else await setPriceTypeFlag('for_wordpress', req.params.id, false);
    }
    // Зависимый вид цен: смена типа/базы/наценки/округления (валидация как при создании)
    const newKind = req.body.kind !== undefined ? (req.body.kind === 'dependent' ? 'dependent' : 'fixed') : existing.kind;
    if (newKind === 'dependent') {
      const baseId = req.body.basePriceTypeId !== undefined ? req.body.basePriceTypeId : existing.basePriceTypeId;
      const markup = req.body.markupPercent !== undefined ? req.body.markupPercent : existing.markupPercent;
      const valErr = await validateDependentPriceType({ id: req.params.id, basePriceTypeId: baseId ?? undefined, markupPercent: markup });
      if (valErr) return res.status(400).json({ error: valErr });
      data.kind = 'dependent';
      data.basePriceTypeId = baseId ?? null;
      data.markupPercent = markup !== undefined && markup !== null ? Number(markup) : null;
      data.roundEnabled = req.body.roundEnabled !== undefined ? !!req.body.roundEnabled : existing.roundEnabled;
      data.roundTo = req.body.roundTo !== undefined ? Number(req.body.roundTo) : existing.roundTo;
    } else if (req.body.kind !== undefined && existing.kind === 'dependent') {
      // От этого вида цен зависят другие виды цен — запретить переключение на фиксированный
      const depCount = await prisma.priceType.count({ where: { basePriceTypeId: req.params.id } });
      if (depCount > 0) return res.status(400).json({ error: 'От этого вида цен зависят другие виды цен — сначала перенастройте их' });
      data.kind = 'fixed';
      data.basePriceTypeId = null;
      data.markupPercent = null;
      data.roundEnabled = false;
      data.roundTo = 100;
    }
    const priceType = await prisma.priceType.update({ where: { id: req.params.id }, data });
    res.json(priceType);
  } catch (err: any) {
    console.error('[products:price-types:update]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/products/meta/price-types/:id
 * Удалить вид цены (только без истории)
 */
router.delete('/meta/price-types/:id', async (req, res) => {
  try {
    const history = await prisma.priceHistory.count({ where: { priceTypeId: req.params.id } });
    if (history > 0) return res.status(400).json({ error: 'Нельзя удалить вид цены с историей' });
    const dependents = await prisma.priceType.count({ where: { basePriceTypeId: req.params.id } });
    if (dependents > 0) return res.status(400).json({ error: 'Нельзя удалить вид цены: от него зависят другие виды цен' });
    await prisma.priceType.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[products:price-types:delete]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/products/meta/movements?productId=&warehouseId=&dateFrom=&dateTo=&limit=&offset=
 * История складских движений с фильтром по дате и пагинацией («Показать ещё»).
 * Возвращает { items, total } — total нужен виджету для кнопки «Показать ещё».
 */
/**
 * GET /api/products/meta/inventory?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD
 * Инвентаризация за период по обоим контурам (реализация / производство).
 * По каждому товару: приход и расход за период, остаток = приход − расход,
 * закупочная цена (цена последнего прихода за период, иначе последнего прихода вообще),
 * сумма остатка в закупочной цене контура. Итоги считаются отдельно по контурам.
 */
router.get('/meta/inventory', async (req, res) => {
  try {
    const { dateFrom, dateTo } = req.query;
    if (!dateFrom || !dateTo) return res.status(400).json({ error: 'Укажите dateFrom и dateTo' });
    const from = new Date(`${dateFrom}T00:00:00.000`);
    const to = new Date(`${dateTo}T23:59:59.999`);
    const products = await prisma.product.findMany({
      where: { division: { in: ['sale', 'production'] } },
      select: { id: true, name: true, unit: true, division: true, analogGroupId: true, stocks: { select: { quantity: true } } },
      orderBy: { name: 'asc' },
    });
    const emptyTotals = () => ({ sale: { qty: 0, sum: 0 }, production: { qty: 0, sum: 0 } });
    if (!products.length) return res.json({ items: [], totals: emptyTotals() });
    const ids = products.map(p => p.id);
    const movements = await prisma.stockMovement.findMany({
      where: { productId: { in: ids }, date: { gte: from, lte: to }, type: { in: ['income', 'outcome'] } },
      select: { productId: true, type: true, quantity: true, price: true, date: true },
      orderBy: { date: 'asc' },
    });
    // цена последнего прихода с указанной ценой (вне периода — запасной вариант)
    const lastIncomeEver = await prisma.stockMovement.findMany({
      where: { productId: { in: ids }, type: 'income', price: { not: null } },
      select: { productId: true, price: true },
      orderBy: { date: 'desc' },
      distinct: ['productId'],
    });
    const fallbackPrice = new Map<string, number>();
    for (const m of lastIncomeEver) if (m.price != null) fallbackPrice.set(m.productId, m.price);
    const agg = new Map<string, { income: number; outcome: number; lastPrice: number | null; lastDate: Date | null }>();
    for (const m of movements) {
      const a = agg.get(m.productId) ?? { income: 0, outcome: 0, lastPrice: null, lastDate: null };
      if (m.type === 'income') {
        a.income += m.quantity;
        if (m.price != null && (a.lastDate === null || m.date > a.lastDate)) { a.lastPrice = m.price; a.lastDate = m.date; }
      } else {
        a.outcome += m.quantity;
      }
      agg.set(m.productId, a);
    }
    // Аналоги: движения всех карточек группы агрегируются в строку держателя —
    // общий приход/расход группы показывается один раз (остаток у группы единый)
    const groupIds = [...new Set(products.map(p => p.analogGroupId).filter(Boolean))] as string[];
    const analogGroups = groupIds.length
      ? await prisma.productAnalogGroup.findMany({ where: { id: { in: groupIds } } })
      : [];
    const holderByGroup = new Map(analogGroups.map(g => [g.id, g.stockProductId]));

    const items: any[] = [];
    const totals = emptyTotals();
    const rowsByHolder = new Map<string, any>();
    for (const p of products) {
      const a = agg.get(p.id);
      const income = a?.income ?? 0;
      const outcome = a?.outcome ?? 0;
      const remainder = income - outcome;
      const purchase = (a?.lastPrice ?? fallbackPrice.get(p.id)) ?? 0;
      const sum = remainder * purchase;
      const division = p.division === 'production' ? 'production' : 'sale';
      totals[division].qty += remainder;
      totals[division].sum += sum;
      // позиции без движений за период не показываем — иначе таблица засорена нулями
      if (!a) continue;
      // Аналоги: складываем движения в строку держателя группы
      const holderId = p.analogGroupId ? (holderByGroup.get(p.analogGroupId) || p.id) : p.id;
      const existing = rowsByHolder.get(holderId);
      if (existing) {
        existing.incomeQty += income;
        existing.outcomeQty += outcome;
        existing.remainderQty += remainder;
        existing.sum += sum;
        if (!existing.purchasePrice && purchase) { existing.purchasePrice = purchase; existing.sum = existing.remainderQty * purchase; }
        continue;
      }
      const row = {
        productId: holderId, name: p.name, unit: p.unit, division,
        incomeQty: income, outcomeQty: outcome, remainderQty: remainder,
        purchasePrice: purchase, sum,
        currentQty: 0,
      };
      rowsByHolder.set(holderId, row);
      items.push(row);
    }
    // Текущий остаток на складах показываем один раз в строке товара/держателя группы.
    for (const p of products) {
      const holderId = p.analogGroupId ? (holderByGroup.get(p.analogGroupId) || p.id) : p.id;
      const row = rowsByHolder.get(holderId);
      if (row && p.id === holderId) {
        row.currentQty = (p.stocks || []).reduce((s, b) => s + b.quantity, 0);
      }
    }
    res.json({ items, totals });
  } catch (err: any) {
    console.error('[products:inventory]', err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/meta/movements', async (req, res) => {
  try {
    const { productId, warehouseId, dateFrom, dateTo } = req.query;
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const where: any = {};
    if (productId) where.productId = productId as string;
    if (warehouseId) where.warehouseId = warehouseId as string;
    // даты приходят как YYYY-MM-DD: от — начало дня, до — конец дня (локальное время сервера)
    if (dateFrom || dateTo) {
      where.date = {};
      if (dateFrom) where.date.gte = new Date(`${dateFrom}T00:00:00.000`);
      if (dateTo) where.date.lte = new Date(`${dateTo}T23:59:59.999`);
    }
    const [movements, total] = await prisma.$transaction([
      prisma.stockMovement.findMany({
        where,
        include: {
          product: { select: { name: true, sku: true, unit: true } },
          warehouse: { select: { name: true } },
          user: { select: { name: true } },
        },
        orderBy: { date: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.stockMovement.count({ where }),
    ]);
    res.json({ items: movements, total });
  } catch (err: any) {
    console.error('[products:movements]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/products/meta/stock-value
 * Оценка остатка склада: закупочная сумма (последняя цена прихода по каждому товару × остаток)
 * и розничная сумма (остаток × розничная цена, isRetail).
 */
router.get('/meta/stock-value', async (req, res) => {
  try {
    const retailType = await prisma.priceType.findFirst({ where: { isRetail: true, isActive: true, division: 'sale' } });
    const products = await prisma.product.findMany({
      where: { stocks: { some: { quantity: { gt: 0 } } } },
      include: {
        stocks: { select: { quantity: true } },
        prices: retailType ? { where: { priceTypeId: retailType.id }, select: { price: true } } : false,
      },
    });
    // последняя цена прихода по каждому товару (движения отсортированы от новых к старым)
    const incomeMoves = await prisma.stockMovement.findMany({
      where: { type: 'income', price: { not: null } },
      orderBy: { date: 'desc' },
      select: { productId: true, price: true },
      take: 5000,
    });
    const lastBuyPrice = new Map<string, number>();
    for (const m of incomeMoves) {
      if (!lastBuyPrice.has(m.productId) && m.price) lastBuyPrice.set(m.productId, Number(m.price));
    }
    let buySum = 0, retailSum = 0, inPos = 0, inUnits = 0, outPos = 0;
    for (const p of await prisma.product.findMany({ select: { id: true, stocks: { select: { quantity: true } } } })) {
      const q = p.stocks.reduce((s: number, b: any) => s + b.quantity, 0);
      if (q > 0) { inPos++; inUnits += q; } else outPos++;
    }
    for (const p of products) {
      const q = p.stocks.reduce((s: number, b: any) => s + b.quantity, 0);
      if (q <= 0) continue;
      const bp = lastBuyPrice.get(p.id);
      if (bp) buySum += q * bp;
      const rp = (p.prices as any)?.[0]?.price;
      if (rp) retailSum += q * Number(rp);
    }
    res.json({ buySum, retailSum, hasRetail: !!retailType, inPos, inUnits, outPos });
  } catch (err: any) {
    console.error('[products:stock-value]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/products/meta/stats/top?limit=5|10|25|50&dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD
 * Виджеты «Самые продаваемые» и «Самые активные».
 * Продаваемые = расходные движения склада + заказы OZON (последние 90 дней, кэш 10 минут),
 * сопоставление заказов с товарами — по артикулу / внутреннему артикулу (как в импорте OZON).
 * Активные = позиции с самым частым изменением остатка (число движений, все типы).
 */
router.get('/meta/stats/top', async (req, res) => {
  try {
    const allowed = [5, 10, 25, 50];
    const limit = allowed.includes(Number(req.query.limit)) ? Number(req.query.limit) : 10;
    // период: YYYY-MM-DD (от — начало дня, до — конец дня, как в журнале движений)
    const re = /^\d{4}-\d{2}-\d{2}$/;
    const dateFrom = re.test(String(req.query.dateFrom || '')) ? String(req.query.dateFrom) : undefined;
    const dateTo = re.test(String(req.query.dateTo || '')) ? String(req.query.dateTo) : undefined;
    let dateCond = '';
    if (dateFrom) dateCond += ` AND date >= '${dateFrom}T00:00:00.000'::timestamp`;
    if (dateTo) dateCond += ` AND date <= '${dateTo}T23:59:59.999'::timestamp`;
    const from = dateFrom ? new Date(`${dateFrom}T00:00:00.000`) : undefined;
    const to = dateTo ? new Date(`${dateTo}T23:59:59.999`) : undefined;

    // расходные движения склада по товарам за выбранный период
    const outcomeRows = await prisma.$queryRawUnsafe(
      `SELECT product_id AS "productId", COUNT(*)::int AS ops, COALESCE(SUM(quantity), 0)::float AS qty
       FROM stock_movements WHERE type = 'outcome'${dateCond} GROUP BY product_id`
    ) as any[];

    // заказы OZON из кабинета текущего тенанта (не подключён/ошибка → статистика только по складу)
    const tenant = tenantContext.getStore();
    const cacheKey = tenant && !tenant.isMain ? tenant.dbName : 'main';
    let cached = ozonPostingsCache.get(cacheKey);
    if (!cached || Date.now() - cached.at > OZON_POSTINGS_CACHE_TTL) {
      try {
        cached = { at: Date.now(), items: await fetchOzonPostings(90) };
        ozonPostingsCache.set(cacheKey, cached);
      } catch {
        ozonPostingsCache.delete(cacheKey);
        cached = undefined;
      }
    }
    // фильтр заказов OZON по выбранному периоду (кэш остаётся на 90 дней, фильтруем в памяти)
    const ozonPostings = (cached?.items || []).filter((p: any) => {
      const raw = p.created_at || p.createdAt || p.in_process_at || p.shipment_date;
      if (!raw) return true;
      const d = new Date(raw);
      if (isNaN(d.getTime())) return true;
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    });

    // агрегация заказов по артикулу (offer_id)
    const ozonAgg = new Map<string, { name: string; qty: number; ops: number }>();
    for (const p of ozonPostings) {
      for (const it of (p.products || [])) {
        const offerId = String(it.offer_id ?? '').trim();
        if (!offerId) continue;
        const row = ozonAgg.get(offerId) || { name: String(it.name ?? offerId), qty: 0, ops: 0 };
        row.qty += Number(it.quantity) || 0;
        row.ops += 1;
        ozonAgg.set(offerId, row);
      }
    }

    // сопоставление артикулов OZON с товарами CRM (по артикулу / внутреннему артикулу — как в импорте)
    const offerIds = [...ozonAgg.keys()];
    const offerToProduct = new Map<string, { id: string; name: string; unit: string }>();
    const productIds = new Set<string>(outcomeRows.map((r: any) => r.productId));
    if (offerIds.length) {
      const matched = await prisma.product.findMany({
        where: { OR: [{ article: { in: offerIds } }, { sku: { in: offerIds } }] },
        select: { id: true, article: true, sku: true, name: true, unit: true },
      });
      for (const p of matched) {
        for (const oid of [p.article, p.sku]) {
          const key = String(oid ?? '').trim();
          if (key && ozonAgg.has(key) && !offerToProduct.has(key)) offerToProduct.set(key, { id: p.id, name: p.name, unit: p.unit || '' });
        }
      }
      for (const p of offerToProduct.values()) productIds.add(p.id);
    }

    // названия и единицы товаров
    const productsInfo = await prisma.product.findMany({
      where: { id: { in: [...productIds] } },
      select: { id: true, name: true, unit: true },
    });
    const infoById = new Map(productsInfo.map(p => [p.id, p]));

    // объединяем складской расход и заказы OZON в общий топ
    const sellers = new Map<string, { name: string; unit: string; qty: number; ops: number; sources: Set<string> }>();
    for (const r of outcomeRows) {
      const info = infoById.get(r.productId);
      sellers.set(r.productId, {
        name: info?.name || 'Товар удалён',
        unit: info?.unit || '',
        qty: Number(r.qty),
        ops: Number(r.ops),
        sources: new Set(['stock']),
      });
    }
    for (const [offerId, agg] of ozonAgg) {
      const linked = offerToProduct.get(offerId);
      const existing = linked ? sellers.get(linked.id) : undefined;
      if (existing) {
        existing.qty += agg.qty;
        existing.ops += agg.ops;
        existing.sources.add('ozon');
      } else if (linked) {
        sellers.set(linked.id, { name: linked.name, unit: linked.unit, qty: agg.qty, ops: agg.ops, sources: new Set(['ozon']) });
      } else {
        sellers.set(`ozon:${offerId}`, { name: `${agg.name} (OZON)`, unit: '', qty: agg.qty, ops: agg.ops, sources: new Set(['ozon']) });
      }
    }
    const topSellers = [...sellers.values()]
      .map(v => ({ name: v.name, unit: v.unit, qty: Math.round(v.qty * 100) / 100, ops: v.ops, sources: [...v.sources] }))
      .sort((a, b) => b.qty - a.qty)
      .slice(0, limit);

    // «Самые активные»: частота изменения остатка по числу движений (все типы операций)
    const activeRows = await prisma.$queryRawUnsafe(
      `SELECT product_id AS "productId", COUNT(*)::int AS ops, COALESCE(SUM(ABS(quantity)), 0)::float AS volume
       FROM stock_movements WHERE 1=1${dateCond} GROUP BY product_id ORDER BY ops DESC LIMIT ${limit}`
    ) as any[];
    const activeInfo = await prisma.product.findMany({
      where: { id: { in: (activeRows as any[]).map(r => r.productId) } },
      select: { id: true, name: true, unit: true },
    });
    const activeInfoById = new Map(activeInfo.map(p => [p.id, p]));
    const mostActive = (activeRows as any[]).map(r => ({
      name: activeInfoById.get(r.productId)?.name || 'Товар удалён',
      unit: activeInfoById.get(r.productId)?.unit || '',
      ops: Number(r.ops),
      volume: Math.round(Number(r.volume) * 100) / 100,
    }));

    res.json({ topSellers, mostActive });
  } catch (err: any) {
    console.error('[products:stats-top]', err);
    res.status(500).json({ error: err.message });
  }
});

/* ============ ВКонтакте: импорт и синхронизация ============ */

/**
 * GET /api/products/meta/vk-status
 * Статус подключения ВК (есть ли группа с токеном)
 */
router.get('/meta/vk-status', async (_req, res) => {
  try {
    const settings = await getVkSettings();
    res.json({ configured: !!settings, groupId: settings?.groupId || null, hasMarketToken: !!settings?.marketToken });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/products/meta/tags
 * Все существующие теги карточек (алфавит) — для автоподстановки при вводе
 */
router.get('/meta/tags', async (_req, res) => {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT DISTINCT unnest(tags) AS tag FROM products WHERE tags IS NOT NULL ORDER BY tag`
    ) as any[];
    res.json((rows as any[]).map((r: any) => r.tag).filter(Boolean));
  } catch (err: any) {
    console.error('[products:meta:tags]', err);
    res.status(500).json({ error: err.message });
  }
});

// Шаблоны названий номенклатуры: общие для организации (в каждой БД свои, prisma-прокси учитывает tenant).
// Менять их могут все пользователи с доступом к каталогу (роутер уже под authMiddleware).
router.get('/meta/name-templates', async (_req, res) => {
  try {
    const rows = await prisma.productNameTemplate.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    res.json(rows.map((r: any) => ({ id: r.id, name: r.name, pattern: r.pattern, sortOrder: r.sortOrder })));
  } catch (err: any) {
    // Свежесозданная БД ещё без применённой миграции — не ломаем открытие карточки
    if (err?.code === 'P2021') return res.json([]);
    console.error('[products:name-templates:list]', err);
    res.status(500).json({ error: err?.message || 'Ошибка получения шаблонов названия' });
  }
});

router.put('/meta/name-templates', async (req, res) => {
  try {
    const raw = (req.body || {}).templates;
    if (!Array.isArray(raw)) return res.status(400).json({ error: 'Передайте список шаблонов в поле templates' });
    if (raw.length > 50) return res.status(400).json({ error: 'Максимум 50 шаблонов названия' });

    const items: { id: string | null; name: string; pattern: string }[] = raw.map((t: any) => ({
      id: t?.id ? String(t.id).slice(0, 40) : null,
      name: String(t?.name || '').trim().slice(0, 120),
      pattern: String(t?.pattern || '').trim().slice(0, 1000),
    }));
    for (const it of items) {
      if (!it.name) return res.status(400).json({ error: 'У каждого шаблона должно быть название' });
      if (!it.pattern) return res.status(400).json({ error: `У шаблона «${it.name}» пустая структура названия` });
    }
    const namesLower = items.map(i => i.name.toLowerCase());
    const dup = namesLower.find((n, idx) => namesLower.indexOf(n) !== idx);
    if (dup) {
      const dupName = items.find(i => i.name.toLowerCase() === dup)?.name || dup;
      return res.status(400).json({ error: `Название шаблона «${dupName}» повторяется — назовите шаблоны по-разному` });
    }

    const result = await prisma.$transaction(async (tx: any) => {
      const existingRows = await tx.productNameTemplate.findMany({ select: { id: true } });
      const existingIds = new Set<string>(existingRows.map((r: any) => r.id));
      const keptIds = new Set<string>(items.filter(i => i.id && existingIds.has(i.id)).map(i => i.id as string));
      const toDelete = [...existingIds].filter(id => !keptIds.has(id));
      if (toDelete.length) await tx.productNameTemplate.deleteMany({ where: { id: { in: toDelete } } });

      for (let idx = 0; idx < items.length; idx++) {
        const it = items[idx];
        if (it.id && keptIds.has(it.id)) {
          await tx.productNameTemplate.update({ where: { id: it.id }, data: { name: it.name, pattern: it.pattern, sortOrder: idx } });
        } else {
          await tx.productNameTemplate.create({ data: { name: it.name, pattern: it.pattern, sortOrder: idx } });
        }
      }
      return tx.productNameTemplate.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    });

    res.json(result.map((r: any) => ({ id: r.id, name: r.name, pattern: r.pattern, sortOrder: r.sortOrder })));
  } catch (err: any) {
    console.error('[products:name-templates:save]', err);
    if (err?.code === 'P2021') return res.status(503).json({ error: 'Таблица шаблонов ещё не готова (не применена миграция)' });
    res.status(500).json({ error: err?.message || 'Ошибка сохранения шаблонов названия' });
  }
});

/**
 * GET /api/products/meta/brands
 * Все существующие бренды карточек (алфавит) — для автоподстановки при вводе
 */
router.get('/meta/brands', async (_req, res) => {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT DISTINCT brand FROM products WHERE brand IS NOT NULL AND brand <> '' ORDER BY brand`
    ) as any[];
    res.json((rows as any[]).map((r: any) => r.brand).filter(Boolean));
  } catch (err: any) {
    console.error('[products:meta:brands]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products/meta/vk-import
 * Первый импорт: все товары маркета группы ВК → проект
 */
router.post('/meta/vk-import', async (_req, res) => {
  try {
    const summary = await importMarketItems();
    res.json(summary);
  } catch (err: any) {
    console.error('[products:vk-import]', err);
    res.status(400).json({ error: err.message });
  }
});

/**
 * POST /api/products/meta/vk-sync
 * Синхронизация: все позиции с отметкой «ВК» → маркет группы
 */
router.post('/meta/vk-sync', async (_req, res) => {
  try {
    const summary = await syncProductsToVk();
    res.json(summary);
  } catch (err: any) {
    console.error('[products:vk-sync]', err);
    res.status(400).json({ error: err.message });
  }
});

/**
 * POST /api/products/meta/ozon-sync
 * Синхронизация: все позиции с отметкой «OZON Seller» → маркетплейс OZON
 */
router.post('/meta/ozon-sync', async (_req, res) => {
  try {
    const summary = await syncProductsToOzon();
    res.json(summary);
  } catch (err: any) {
    console.error('[products:ozon-sync]', err);
    res.status(400).json({ error: err.message });
  }
});

/**
 * GET /api/products/meta/categories
 * Дерево категорий (группы и виды номенклатуры): из 1С + созданные вручную. Плоский список — дерево строит фронтенд
 */
router.get('/meta/categories', async (req, res) => {
  try {
    const { division } = req.query;
    const where: any = division === 'sale' || division === 'production' ? { division } : {};
    const categories = await prisma.productCategory.findMany({
      where,
      orderBy: { name: 'asc' },
      select: { id: true, onecId: true, name: true, isGroup: true, parentId: true, ozonTypeId: true, division: true },
    });
    res.json(categories);
  } catch (err: any) {
    console.error('[products:categories:list]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products/meta/categories
 * Создать категорию вручную (onecId пустой — синхронизация с 1С её не затрагивает)
 */
router.post('/meta/categories', async (req, res) => {
  try {
    const { name, parentId, isGroup, ozonTypeId, division } = req.body;
    const div = division === 'production' ? 'production' : 'sale';
    if (!name?.trim()) return res.status(400).json({ error: 'Название обязательно' });
    if (parentId) {
      const parent = await prisma.productCategory.findUnique({ where: { id: parentId } });
      if (!parent) return res.status(400).json({ error: 'Родительская категория не найдена' });
      // Родитель обязан быть из того же контура — деревья контуров не пересекаются
      if ((parent.division || 'sale') !== div) return res.status(400).json({ error: 'Родительская категория из другого контура' });
    }
    const category = await prisma.productCategory.create({
      data: {
        name: name.trim(),
        division: div,
        parentId: parentId || null,
        isGroup: !!isGroup,
        ozonTypeId: ozonTypeId ? Math.max(1, Number(ozonTypeId)) : null,
        isCrmTariff: req.body.isCrmTariff === true || req.body.isCrmTariff === 'true',
      },
    });
    res.status(201).json(category);
  } catch (err: any) {
    console.error('[products:categories:create]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * PATCH /api/products/meta/categories/:id
 * Переименовать категорию, сменить родителя или тип (папка / вид номенклатуры)
 */
router.patch('/meta/categories/:id', async (req, res) => {
  try {
    const { name, parentId, isGroup, ozonTypeId } = req.body;
    const existing = await prisma.productCategory.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Категория не найдена' });
    const data: any = {};
    if (name !== undefined) {
      if (!name.trim()) return res.status(400).json({ error: 'Название не может быть пустым' });
      data.name = name.trim();
    }
    if (isGroup !== undefined) data.isGroup = !!isGroup;
    // Привязка к категории OZON: число или null (сброс — тогда наследуется от родителя)
    if (ozonTypeId !== undefined) data.ozonTypeId = ozonTypeId === null || ozonTypeId === '' ? null : Math.max(1, Number(ozonTypeId));
    if (req.body.isCrmTariff !== undefined) data.isCrmTariff = req.body.isCrmTariff === true || req.body.isCrmTariff === 'true';
    if (parentId !== undefined) {
      if (parentId) {
        if (parentId === req.params.id) return res.status(400).json({ error: 'Категория не может быть родителем самой себя' });
        // защита от цикла: новый родитель не должен оказаться внутри самой категории
        const all = await prisma.productCategory.findMany({ select: { id: true, parentId: true } });
        const byId = new Map(all.map((c) => [c.id, c]));
        let cur = byId.get(parentId);
        const guard = new Set<string>();
        while (cur && !guard.has(cur.id)) {
          guard.add(cur.id);
          if (cur.id === req.params.id) return res.status(400).json({ error: 'Нельзя перенести категорию в её собственную подкатегорию' });
          cur = cur.parentId ? byId.get(cur.parentId) : undefined;
        }
        data.parentId = parentId;
      } else {
        data.parentId = null;
      }
    }
    const category = await prisma.productCategory.update({ where: { id: req.params.id }, data });
    // строковый путь «Группа / ... / Вид» у товаров поддерева мог измениться
    await recalcCategoryPaths(req.params.id);
    res.json(category);
  } catch (err: any) {
    console.error('[products:categories:update]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/products/meta/categories/:id?moveTo=<id|'none'>
 * Удалить категорию. Если в ней есть товары или подкатегории, без moveTo вернёт 409
 * со счётчиками; с moveTo товары и подкатегории переносятся в другую категорию
 * ('none' — товары без категории, подкатегории — на уровень удаляемой)
 */
router.delete('/meta/categories/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const moveTo = (req.query.moveTo as string) || '';
    const existing = await prisma.productCategory.findUnique({
      where: { id },
      include: { _count: { select: { products: true, children: true } } },
    });
    if (!existing) return res.status(404).json({ error: 'Категория не найдена' });
    const { products, children } = (existing as any)._count;
    if ((products > 0 || children > 0) && !moveTo) {
      return res.status(409).json({ error: 'В категории есть товары или подкатегории', products, children });
    }
    if (moveTo === 'none') {
      // товары — без категории, подкатегории — на уровень удаляемой
      const movedChildren = await prisma.productCategory.findMany({ where: { parentId: id }, select: { id: true } });
      await prisma.product.updateMany({ where: { categoryId: id }, data: { categoryId: null, category: null } });
      await prisma.productCategory.updateMany({ where: { parentId: id }, data: { parentId: existing.parentId } });
      for (const ch of movedChildren) await recalcCategoryPaths(ch.id);
    } else if (moveTo) {
      if (moveTo === id) return res.status(400).json({ error: 'Нельзя перенести категорию в саму себя' });
      const target = await prisma.productCategory.findUnique({ where: { id: moveTo } });
      if (!target) return res.status(400).json({ error: 'Категория для переноса не найдена' });
      await prisma.product.updateMany({ where: { categoryId: id }, data: { categoryId: moveTo } });
      await prisma.productCategory.updateMany({ where: { parentId: id }, data: { parentId: moveTo } });
      await recalcCategoryPaths(moveTo);
    }
    await prisma.productCategory.delete({ where: { id } });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[products:categories:delete]', err);
    res.status(500).json({ error: err.message });
  }
});

/* ============ Номенклатура ============ */

/**
 * GET /api/products?q=&categoryId=&noCategory=1&kind=
 * Список товаров с остатками и ценами; categoryId — категория со всеми вложенными
 */
router.get('/', async (req, res) => {
  try {
    const { q, categoryId, noCategory, kind, division } = req.query;
    const where: any = {};
    // Контур складского учёта: sale (реализация) | production (производство).
    // Без параметра — все товары (совместимость с остальными экранами).
    if (division === 'sale') where.division = 'sale';
    // «Производство» = свои товары контура + отмеченные «Собственное производство» товары реализации
    else if (division === 'production') {
      where.OR = [{ division: 'production' }, { division: 'sale', ownProduction: true }];
    }
    if (q) {
      const s = q as string;
      where.OR = [
        { name: { contains: s, mode: 'insensitive' } },
        { sku: { contains: s, mode: 'insensitive' } },
        { category: { contains: s, mode: 'insensitive' } },
      ];
    }
    if (kind === 'product' || kind === 'service') where.kind = kind;
    if (categoryId) {
      const all = await prisma.productCategory.findMany({ select: { id: true, parentId: true } });
      const children = new Map<string | null, string[]>();
      for (const c of all) {
        const list = children.get(c.parentId) ?? [];
        list.push(c.id);
        children.set(c.parentId, list);
      }
      const ids: string[] = [];
      const stack = [categoryId as string];
      while (stack.length) {
        const id = stack.pop()!;
        ids.push(id);
        for (const ch of children.get(id) ?? []) stack.push(ch);
      }
      where.categoryId = { in: ids };
    } else if (noCategory === '1') {
      where.categoryId = null;
    }
    const products = await prisma.product.findMany({
      where,
      include: { stocks: true, prices: true, images: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { name: 'asc' },
    });
    // Аналоги: у всех карточек группы — единый остаток держателя
    const shared = await applySharedStocks(products);
    res.json(await withPriceFrom(shared));
  } catch (err: any) {
    console.error('[products:list]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products
 * Создать товар
 */
router.post('/', async (req, res) => {
  try {
    const { name, sku, description, category, subcategory, unit, barcode, weight, width, height, depth, brand, tnved, kind, syncToVk, syncToOzon, syncToWb, syncToAvito, syncToDromBaza, syncToYandexMarket, syncToWordpress, onVitrine, isSubscription, categoryId, tags, division, ownProduction } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: 'Название обязательно' });
    const productKind = ['service', 'crm_subscription'].includes(kind) ? kind : 'product';
    // Категория из дерева 1С (группы/виды номенклатуры)
    let categoryIdValue: string | null = null;
    if (categoryId) {
      const node = await prisma.productCategory.findUnique({ where: { id: categoryId } });
      if (!node) return res.status(400).json({ error: 'Категория не найдена' });
      categoryIdValue = node.id;
    }
    // Строковый путь для выгрузки в 1С: наследуем от выбранной категории, если не задан вручную
    let categoryValue = category?.trim() || null;
    if (!categoryValue && categoryIdValue) categoryValue = await categoryPathString(categoryIdValue);
    const article = await generateUniqueArticle();
    const product = await prisma.product.create({
      data: {
        article,
        source: 'system',
        // Контур складского учёта: только sale | production
        division: division === 'production' ? 'production' : 'sale',
        // «Собственное производство» имеет смысл только у товара реализации
        ownProduction: division === 'production' ? false : !!ownProduction,
        name: name.trim(),
        sku: sku?.trim() || null,
        kind: productKind,
        description: description || '',
        crmAllowedPages: productKind === 'crm_subscription' && Array.isArray(req.body.crmAllowedPages) ? req.body.crmAllowedPages : null,
        payLink: typeof req.body.payLink === 'string' && req.body.payLink.trim() ? req.body.payLink.trim() : null,
        payLinkYear: typeof req.body.payLinkYear === 'string' && req.body.payLinkYear.trim() ? req.body.payLinkYear.trim() : null,
        crmRenewMonths: productKind === 'crm_subscription' && [1, 2, 3].includes(Number(req.body.crmRenewMonths)) ? Number(req.body.crmRenewMonths) : null,
        crmCameras: req.body.crmCameras === true || req.body.crmCameras === 'true',
        crmSubscriptions: req.body.crmSubscriptions === true || req.body.crmSubscriptions === 'true',
        crmAccounting: req.body.crmAccounting === true || req.body.crmAccounting === 'true',
        crmVideoNotes: req.body.crmVideoNotes === true || req.body.crmVideoNotes === 'true',
        crmCalls: req.body.crmCalls === true || req.body.crmCalls === 'true',        categoryId: categoryIdValue,
        crmIntegrations: Array.isArray(req.body.crmIntegrations) ? req.body.crmIntegrations : null,        category: categoryValue,
        subcategory: subcategory?.trim() || null,
        unit: unit?.trim() || 'шт',
        barcode: barcode?.trim() || null,
        brand: brand?.trim() || null,
        weight: weight != null && weight !== '' ? Number(weight) : null,
        width: width != null && width !== '' ? Number(width) : null,
        height: height != null && height !== '' ? Number(height) : null,
        depth: depth != null && depth !== '' ? Number(depth) : null,
        syncToVk: !!syncToVk,
        // «OZON Seller» актуально только для товаров, не для услуг
        syncToOzon: productKind === 'product' && !!syncToOzon,
        // «WB Seller» актуально только для товаров, не для услуг
        syncToWb: productKind === 'product' && !!syncToWb,
        // «Авито» актуально только для товаров, не для услуг
        syncToAvito: productKind === 'product' && !!syncToAvito,
        syncToDromBaza: productKind === 'product' && !!syncToDromBaza,
        // «Яндекс Маркет» актуально только для товаров, не для услуг
        syncToYandexMarket: productKind === 'product' && !!syncToYandexMarket,
        syncToWordpress: productKind === 'product' && !!syncToWordpress,
        onVitrine: !!onVitrine,
        // «Подписка» актуальна только для услуг
        isSubscription: productKind === 'service' && !!isSubscription,
        tags: normalizeTags(tags),
      },
      include: { stocks: true, prices: true, images: { orderBy: { sortOrder: 'asc' } } },
    });
    res.status(201).json(product);
  } catch (err: any) {
    if (err.code === 'P2002') return res.status(400).json({ error: 'Артикул уже занят' });
    console.error('[products:create]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/products/:id/history
 * История изменения цен товара
 */
// ===== Аналоги: группы карточек с единым складским остатком =====
// Физически балансы группы ведутся на держателе (group.stockProductId),
// «главной» карточки в интерфейсе нет — все карточки равноправны.

// GET /api/products/analogs/:productId — состав группы и общий остаток
router.get('/analogs/:productId', async (req, res) => {
  try {
    const product = await prisma.product.findUnique({ where: { id: req.params.productId } });
    if (!product) return res.status(404).json({ error: 'Товар не найден' });
    if (!product.analogGroupId) return res.json({ groupId: null, stockProductId: null, sharedQty: 0, members: [] });
    const group = await prisma.productAnalogGroup.findUnique({ where: { id: product.analogGroupId } });
    if (!group) return res.json({ groupId: null, stockProductId: null, sharedQty: 0, members: [] });
    const members = await prisma.product.findMany({
      where: { analogGroupId: group.id },
      select: { id: true, name: true, sku: true, article: true, brand: true },
      orderBy: { name: 'asc' },
    });
    const balances = await prisma.stockBalance.findMany({ where: { productId: group.stockProductId } });
    const sharedQty = balances.reduce((sum, b) => sum + b.quantity, 0);
    res.json({ groupId: group.id, stockProductId: group.stockProductId, sharedQty, members });
  } catch (err: any) {
    console.error('[products:analogs:get]', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/products/analogs/link { productId, analogId } — привязать аналог
router.post('/analogs/link', async (req, res) => {
  try {
    const { productId, analogId } = req.body;
    if (!productId || !analogId || productId === analogId) {
      return res.status(400).json({ error: 'Укажите две разные карточки' });
    }
    const product = await prisma.product.findUnique({ where: { id: productId } });
    const analog = await prisma.product.findUnique({ where: { id: analogId } });
    if (!product || !analog) return res.status(404).json({ error: 'Товар не найден' });
    if (product.division !== analog.division) {
      return res.status(400).json({ error: 'Аналоги должны быть в одном контуре (Реализация/Производство)' });
    }
    if (analog.analogGroupId) return res.status(400).json({ error: 'Эта карточка уже в группе аналогов' });
    // Собственный остаток аналога: по умолчанию мешает привязке (физический учёт разойдётся),
    // но с флагом resetBalance его сбрасываем списанием — остаток группы после привязки един
    const analogBalances = await prisma.stockBalance.findMany({ where: { productId: analogId } });
    const analogQty = analogBalances.reduce((sum, b) => sum + b.quantity, 0);
    if (analogQty !== 0 && !req.body.resetBalance) {
      return res.status(400).json({ error: `У карточки «${analog.name}» есть собственный остаток (${analogQty}) — привяжите со сбросом остатка` });
    }

    // Сброс собственного остатка аналога: списание по каждому складу + обнуление балансов
    if (analogQty !== 0) {
      const lastIncome = await prisma.stockMovement.findFirst({
        where: { productId: analogId, type: 'income', price: { not: null } },
        orderBy: { date: 'desc' },
        select: { price: true },
      });
      await prisma.$transaction(async (tx) => {
        for (const b of analogBalances) {
          if (!b.quantity) continue;
          await tx.stockMovement.create({
            data: {
              productId: analogId, warehouseId: b.warehouseId, type: 'outcome',
              quantity: b.quantity, price: lastIncome?.price ?? null,
              comment: 'Привязка аналога: сброс собственного остатка', userId: (req as any).user.id,
            },
          });
          await tx.stockBalance.update({
            where: { productId_warehouseId: { productId: analogId, warehouseId: b.warehouseId } },
            data: { quantity: 0 },
          });
        }
      });
    }

    let group = product.analogGroupId
      ? await prisma.productAnalogGroup.findUnique({ where: { id: product.analogGroupId } })
      : null;
    if (!group) {
      // Первая связка: создаём группу, держателем становится инициатор
      group = await prisma.productAnalogGroup.create({ data: { stockProductId: productId } });
      await prisma.product.update({ where: { id: productId }, data: { analogGroupId: group.id } });
    }
    await prisma.product.update({ where: { id: analogId }, data: { analogGroupId: group.id } });
    res.status(201).json({ groupId: group.id, stockProductId: group.stockProductId });
  } catch (err: any) {
    console.error('[products:analogs:link]', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/products/analogs/merge { ids: string[] } — объединить карточки в группу аналогов.
// Общий остаток = наибольший из выбранных (держатель), остальные собственные остатки списываются.
router.post('/analogs/merge', async (req, res) => {
  try {
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.filter((x: any) => typeof x === 'string') : [];
    if (ids.length < 2) return res.status(400).json({ error: 'Выберите хотя бы две позиции' });
    const products = await prisma.product.findMany({ where: { id: { in: ids } } });
    if (products.length !== ids.length) return res.status(404).json({ error: 'Не все товары найдены' });
    if (products.some(p => p.analogGroupId)) {
      return res.status(400).json({ error: 'Среди выбранных есть карточки, уже состоящие в группах аналогов — сначала отвяжите их' });
    }
    if (new Set(products.map(p => p.division)).size > 1) {
      return res.status(400).json({ error: 'Объединять можно только позиции одного контура (Реализация или Производство)' });
    }

    // Собственные остатки каждой карточки
    const balances = await prisma.stockBalance.findMany({ where: { productId: { in: ids } } });
    const qtyById = new Map<string, number>(ids.map(id => [id, 0]));
    for (const b of balances) qtyById.set(b.productId, (qtyById.get(b.productId) || 0) + b.quantity);

    // Держатель — карточка с наибольшим остатком (при равенстве — первая выбранная)
    let holderId = ids[0];
    for (const id of ids) {
      if ((qtyById.get(id) || 0) > (qtyById.get(holderId) || 0)) holderId = id;
    }
    const keptQty = qtyById.get(holderId) || 0;

    const group = await prisma.$transaction(async (tx) => {
      const g = await tx.productAnalogGroup.create({ data: { stockProductId: holderId } });
      for (const p of products) {
        // Остатки не-держателей списываем — остаётся только наибольший (общий)
        if (p.id !== holderId) {
          const pBalances = balances.filter(b => b.productId === p.id && b.quantity > 0);
          if (pBalances.length) {
            const lastIncome = await tx.stockMovement.findFirst({
              where: { productId: p.id, type: 'income', price: { not: null } },
              orderBy: { date: 'desc' },
              select: { price: true },
            });
            for (const b of pBalances) {
              await tx.stockMovement.create({
                data: {
                  productId: p.id, warehouseId: b.warehouseId, type: 'outcome',
                  quantity: b.quantity, price: lastIncome?.price ?? null,
                  comment: 'Объединение в аналоги: сброс собственного остатка',
                  userId: (req as any).user.id,
                },
              });
              await tx.stockBalance.update({
                where: { productId_warehouseId: { productId: p.id, warehouseId: b.warehouseId } },
                data: { quantity: 0 },
              });
            }
          }
        }
        await tx.product.update({ where: { id: p.id }, data: { analogGroupId: g.id } });
      }
      return g;
    });

    res.status(201).json({ groupId: group.id, stockProductId: holderId, keptQty });
  } catch (err: any) {
    console.error('[products:analogs:merge]', err);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/products/analogs/:productId — отвязать карточку от группы
router.delete('/analogs/:productId', async (req, res) => {
  try {
    const product = await prisma.product.findUnique({ where: { id: req.params.productId } });
    if (!product || !product.analogGroupId) return res.json({ ok: true });
    const group = await prisma.productAnalogGroup.findUnique({ where: { id: product.analogGroupId } });
    if (!group) {
      await prisma.product.update({ where: { id: req.params.productId }, data: { analogGroupId: null } });
      return res.json({ ok: true });
    }
    const members = await prisma.product.findMany({
      where: { analogGroupId: group.id, id: { not: req.params.productId } },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!members.length) {
      // Последний член — группа расформировывается, остаток остаётся у карточки
      await prisma.productAnalogGroup.delete({ where: { id: group.id } });
      await prisma.product.update({ where: { id: req.params.productId }, data: { analogGroupId: null } });
      return res.json({ ok: true, dissolved: true });
    }
    if (group.stockProductId === req.params.productId) {
      // Уходит держатель: переносим балансы на нового держателя
      const nextId = members[0].id;
      const balances = await prisma.stockBalance.findMany({ where: { productId: group.stockProductId } });
      for (const b of balances) {
        const existing = await prisma.stockBalance.findUnique({
          where: { productId_warehouseId: { productId: nextId, warehouseId: b.warehouseId } },
        });
        if (existing) {
          await prisma.stockBalance.update({
            where: { productId_warehouseId: { productId: nextId, warehouseId: b.warehouseId } },
            data: { quantity: { increment: b.quantity } },
          });
          await prisma.stockBalance.delete({
            where: { productId_warehouseId: { productId: b.productId, warehouseId: b.warehouseId } },
          });
        } else {
          await prisma.stockBalance.update({
            where: { productId_warehouseId: { productId: b.productId, warehouseId: b.warehouseId } },
            data: { productId: nextId },
          });
        }
      }
      await prisma.productAnalogGroup.update({ where: { id: group.id }, data: { stockProductId: nextId } });
    }
    await prisma.product.update({ where: { id: req.params.productId }, data: { analogGroupId: null } });
    res.json({ ok: true });
  } catch (err: any) {
    console.error('[products:analogs:unlink]', err);
    res.status(500).json({ error: err.message });
  }
});

// ===== Вариативные группы товаров =====

// GET /api/products/variants/fields — доступные поля объединения
router.get('/variants/fields', async (_req, res) => {
  res.json(Object.entries(VARIANT_KEY_FIELDS).map(([key, v]) => ({ key, label: v.label })));
});

// GET /api/products/variants/groups/for/:productId — группа товара (или null)
router.get('/variants/groups/for/:productId', async (req, res) => {
  try {
    const product = await prisma.product.findUnique({ where: { id: req.params.productId }, select: { id: true, variantGroupId: true } });
    if (!product) return res.status(404).json({ error: 'Товар не найден' });
    if (!product.variantGroupId) return res.json(null);
    const group = await prisma.variantGroup.findUnique({
      where: { id: product.variantGroupId },
      include: { products: { where: { isActive: true }, include: { stocks: true }, orderBy: { name: 'asc' } } },
    });
    if (!group) return res.json(null);
    const gFields = groupKeyFields(group);
    res.json({
      id: group.id,
      name: group.name,
      keyField: group.keyField,
      keyFields: gFields,
      keyLabel: gFields.map(variantKeyLabel).join(' + '),
      mainProductId: group.mainProductId,
      products: group.products.map((m: any) => ({
        id: m.id, name: m.name, sku: m.sku, article: m.article,
        variantValues: variantValuesOf(m, gFields),
        variantValue: variantValuesOf(m, gFields).join(' · '),
        stockTotal: (m.stocks || []).reduce((s: number, st: any) => s + Math.max((st.quantity || 0) - (st.reserved || 0), 0), 0),
        unit: m.unit, division: m.division, onVitrine: m.onVitrine,
      })),
    });
  } catch (err: any) {
    console.error('[products:variants:for]', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/products/variants/groups — создать группу
router.post('/variants/groups', async (req, res) => {
  try {
    const { keyField, productIds, mainProductId, name } = req.body || {};
    let keyFields: string[] = [];
    if (Array.isArray((req.body || {}).keyFields)) {
      keyFields = [...new Set((req.body.keyFields as any[]).map(String).filter((f: string) => !!VARIANT_KEY_FIELDS[f]))];
    } else if (VARIANT_KEY_FIELDS[String(keyField)]) {
      keyFields = [String(keyField)];
    }
    if (!keyFields.length || keyFields.length > 4) return res.status(400).json({ error: 'Выберите от 1 до 4 полей объединения' });
    const ids = Array.from(new Set((Array.isArray(productIds) ? productIds : []).map(String))).filter(Boolean);
    if (ids.length < 2) return res.status(400).json({ error: 'В группе должно быть минимум 2 товара' });
    const products = await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, variantGroupId: true, division: true } });
    if (products.length !== ids.length) return res.status(400).json({ error: 'Часть товаров не найдена' });
    if (products.some(p => p.variantGroupId)) return res.status(400).json({ error: 'Один из товаров уже состоит в группе вариантов' });
    if (new Set(products.map(p => p.division || 'sale')).size > 1) return res.status(400).json({ error: 'Нельзя объединять товары разных контуров' });
    const main = mainProductId && ids.includes(mainProductId) ? String(mainProductId) : ids[0];
    const group = await prisma.variantGroup.create({
      data: { keyField: keyFields[0], keyFields: keyFields.length > 1 ? JSON.stringify(keyFields) : null, name: name ? String(name).slice(0, 200) : null, mainProductId: main },
    });
    // Дубли комбинаций значений внутри группы запрещены
    const full = await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, width: true, height: true, depth: true, weight: true, brand: true, unit: true, sku: true } });
    const seen = new Map<string, string>();
    for (const m of full) {
      const combo = variantValuesOf(m, keyFields).join(' · ');
      const prev = seen.get(combo);
      if (prev) return res.status(400).json({ error: `Комбинация «${combo}» повторяется у карточек «${prev}» и «${m.name}»` });
      seen.set(combo, m.name);
    }
    await prisma.product.updateMany({ where: { id: { in: ids } }, data: { variantGroupId: group.id } });
    res.status(201).json({ id: group.id });
  } catch (err: any) {
    console.error('[products:variants:create]', err);
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/products/variants/groups/:id — поле объединения / главная карточка / название
router.patch('/variants/groups/:id', async (req, res) => {
  try {
    const group = await prisma.variantGroup.findUnique({ where: { id: req.params.id }, include: { products: { select: { id: true } } } });
    if (!group) return res.status(404).json({ error: 'Группа не найдена' });
    const data: any = {};
    if (Array.isArray(req.body.keyFields)) {
      const kf = [...new Set((req.body.keyFields as any[]).map(String).filter((f: string) => !!VARIANT_KEY_FIELDS[f]))];
      if (!kf.length || kf.length > 4) return res.status(400).json({ error: 'Выберите от 1 до 4 полей объединения' });
      data.keyField = kf[0];
      data.keyFields = kf.length > 1 ? JSON.stringify(kf) : null;
    } else if (req.body.keyField !== undefined) {
      if (!VARIANT_KEY_FIELDS[String(req.body.keyField)]) return res.status(400).json({ error: 'Недопустимое поле объединения' });
      data.keyField = String(req.body.keyField);
      data.keyFields = null;
    }
    if (req.body.mainProductId !== undefined) {
      if (!group.products.some(p => p.id === String(req.body.mainProductId))) {
        return res.status(400).json({ error: 'Главная карточка должна быть участником группы' });
      }
      data.mainProductId = String(req.body.mainProductId);
    }
    if (req.body.name !== undefined) data.name = req.body.name ? String(req.body.name).slice(0, 200) : null;
    await prisma.variantGroup.update({ where: { id: group.id }, data });
    res.json({ ok: true });
  } catch (err: any) {
    console.error('[products:variants:update]', err);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/products/variants/groups/:id — разгруппировать
router.delete('/variants/groups/:id', async (req, res) => {
  try {
    const group = await prisma.variantGroup.findUnique({ where: { id: req.params.id } });
    if (!group) return res.status(404).json({ error: 'Группа не найдена' });
    await prisma.$transaction(async (tx) => {
      await tx.product.updateMany({ where: { variantGroupId: group.id }, data: { variantGroupId: null } });
      await tx.variantGroup.delete({ where: { id: group.id } });
    });
    res.json({ ok: true });
  } catch (err: any) {
    console.error('[products:variants:delete]', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/products/variants/groups/:id/members — добавить товары в группу
router.post('/variants/groups/:id/members', async (req, res) => {
  try {
    const group = await prisma.variantGroup.findUnique({ where: { id: req.params.id }, include: { products: { select: { division: true } } } });
    if (!group) return res.status(404).json({ error: 'Группа не найдена' });
    const ids = Array.from(new Set((Array.isArray(req.body?.productIds) ? req.body.productIds : []).map(String))).filter(Boolean);
    if (!ids.length) return res.status(400).json({ error: 'Не выбраны товары' });
    const products = await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, variantGroupId: true, division: true } });
    if (products.length !== ids.length) return res.status(400).json({ error: 'Часть товаров не найдена' });
    if (products.some(p => p.variantGroupId && p.variantGroupId !== group.id)) {
      return res.status(400).json({ error: 'Один из товаров уже состоит в другой группе вариантов' });
    }
    const gdiv = group.products[0]?.division || 'sale';
    if (products.some(p => (p.division || 'sale') !== gdiv)) return res.status(400).json({ error: 'Нельзя объединять товары разных контуров' });
    // Дубли комбинаций значений внутри группы запрещены
    const gFields = groupKeyFields(group);
    const all = await prisma.product.findMany({ where: { OR: [{ variantGroupId: group.id }, { id: { in: ids } }] }, select: { id: true, name: true, width: true, height: true, depth: true, weight: true, brand: true, unit: true, sku: true } });
    const seen = new Map<string, string>();
    for (const m of all) {
      const combo = variantValuesOf(m, gFields).join(' · ');
      const prev = seen.get(combo);
      if (prev) return res.status(400).json({ error: `Комбинация «${combo}» повторяется у карточек «${prev}» и «${m.name}»` });
      seen.set(combo, m.name);
    }
    await prisma.product.updateMany({ where: { id: { in: ids } }, data: { variantGroupId: group.id } });
    res.json({ ok: true });
  } catch (err: any) {
    console.error('[products:variants:add-members]', err);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/products/variants/groups/:id/members/:productId — отвязать товар от группы
router.delete('/variants/groups/:id/members/:productId', async (req, res) => {
  try {
    const group = await prisma.variantGroup.findUnique({ where: { id: req.params.id }, include: { products: { select: { id: true } } } });
    if (!group) return res.status(404).json({ error: 'Группа не найдена' });
    const member = group.products.find(p => p.id === req.params.productId);
    if (!member) return res.status(400).json({ error: 'Товар не состоит в этой группе' });
    if (group.products.length <= 2) return res.status(400).json({ error: 'В группе минимум 2 товара — разгруппируйте её целиком' });
    await prisma.$transaction(async (tx) => {
      await tx.product.update({ where: { id: member.id }, data: { variantGroupId: null } });
      if (group.mainProductId === member.id) {
        const rest = group.products.filter(p => p.id !== member.id);
        await tx.variantGroup.update({ where: { id: group.id }, data: { mainProductId: rest[0]?.id || null } });
      }
    });
    res.json({ ok: true });
  } catch (err: any) {
    console.error('[products:variants:remove-member]', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/products/variants/groups/:id/price — массовое изменение цены всех вариантов
router.post('/variants/groups/:id/price', async (req, res) => {
  try {
    const user = (req as any).user;
    const { priceTypeId, mode, value } = req.body || {};
    const num = Number(value);
    if (!['percent', 'fixed'].includes(String(mode)) || !Number.isFinite(num)) {
      return res.status(400).json({ error: 'Укажите режим (percent|fixed) и числовое значение' });
    }
    const group = await prisma.variantGroup.findUnique({ where: { id: req.params.id }, include: { products: { select: { id: true } } } });
    if (!group) return res.status(404).json({ error: 'Группа не найдена' });
    const priceType = await prisma.priceType.findUnique({ where: { id: String(priceTypeId) } });
    if (!priceType) return res.status(400).json({ error: 'Вид цены не найден' });
    if (priceType.kind === 'dependent') return res.status(400).json({ error: 'Зависимый вид цен вычисляется автоматически — меняйте базовый' });
    const memberIds = group.products.map(p => p.id);
    const existing = await prisma.productPrice.findMany({ where: { priceTypeId: priceType.id, productId: { in: memberIds } } });
    const oldByProduct = new Map(existing.map(e => [e.productId, e.price]));
    let changed = 0;
    await prisma.$transaction(async (tx) => {
      for (const pid of memberIds) {
        const oldPrice = oldByProduct.get(pid) ?? 0;
        let next: number;
        if (mode === 'percent') {
          if (oldPrice <= 0) continue; // не от чего считать процент
          next = oldPrice * (1 + num / 100);
        } else {
          next = oldPrice + num;
        }
        next = Math.max(Math.round(next * 100) / 100, 0);
        await tx.productPrice.upsert({
          where: { productId_priceTypeId: { productId: pid, priceTypeId: priceType.id } },
          create: { productId: pid, priceTypeId: priceType.id, price: next },
          update: { price: next },
        });
        await tx.priceHistory.create({
          data: { productId: pid, priceTypeId: priceType.id, oldPrice, newPrice: next, userId: user?.id, source: 'bulk-variant' },
        });
        changed++;
      }
    });
    res.json({ ok: true, changed });
  } catch (err: any) {
    console.error('[products:variants:set-price]', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/products/variants/groups/:id/price-history — история цен по всем вариантам группы
router.get('/variants/groups/:id/price-history', async (req, res) => {
  try {
    const group = await prisma.variantGroup.findUnique({ where: { id: req.params.id }, include: { products: { select: { id: true, name: true } } } });
    if (!group) return res.status(404).json({ error: 'Группа не найдена' });
    const nameById = new Map(group.products.map(p => [p.id, p.name]));
    const history = await prisma.priceHistory.findMany({
      where: { productId: { in: group.products.map(p => p.id) } },
      include: { priceType: { select: { label: true } }, user: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json(history.map(h => ({ ...h, productName: nameById.get(h.productId) || '' })));
  } catch (err: any) {
    console.error('[products:variants:price-history]', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/products/:id/purchase-price — указанная закупочная цена (вид цен «Закупочная»);
// фолбэк — цена последнего прихода (source сообщает, что именно показано)
router.get('/:id/purchase-price', async (req, res) => {
  try {
    const pTypeId = await purchasePriceTypeId();
    const specified = pTypeId ? await prisma.productPrice.findUnique({
      where: { productId_priceTypeId: { productId: req.params.id, priceTypeId: pTypeId } },
      select: { price: true },
    }) : null;
    if (specified?.price != null) return res.json({ price: specified.price, source: 'priceType' });
    const m = await prisma.stockMovement.findFirst({
      where: { productId: req.params.id, type: 'income', price: { not: null } },
      orderBy: { date: 'desc' },
      select: { price: true },
    });
    res.json({ price: m?.price ?? null, source: m?.price != null ? 'income' : null });
  } catch (err: any) {
    console.error('[products:purchase-price]', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/products/assembly-expense-types — названия доп. расходов разборки для выбора в модалке
router.get('/assembly-expense-types', async (_req, res) => {
  try {
    const items = await prisma.assemblyExpenseType.findMany({ orderBy: { name: 'asc' } });
    res.json({ items: items.map((t) => t.name) });
  } catch (err: any) {
    console.error('[products:assembly-expense-types]', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/products/assemble/history — последние операции сборки/разборки (виджет «Инвентаризация»)
router.get('/assemble/history', async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const items = await prisma.assemblyOperation.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    res.json({ items });
  } catch (err: any) {
    console.error('[products:assemble:history]', err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id/history', async (req, res) => {

  try {
    const history = await prisma.priceHistory.findMany({
      where: { productId: req.params.id },
      include: { priceType: { select: { label: true } }, user: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json(history);
  } catch (err: any) {
    console.error('[products:history]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/products/:id
 * Товар по ID
 */
router.get('/:id', async (req, res) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { stocks: true, prices: true, images: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!product) return res.status(404).json({ error: 'Товар не найден' });
    res.json((await withPriceFrom([product]))[0]);
  } catch (err: any) {
    console.error('[products:get]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * PATCH /api/products/:id
 * Обновить товар
 */
router.patch('/:id', async (req, res) => {
  try {
    const { name, sku, description, category, subcategory, unit, barcode, weight, width, height, depth, brand, tnved, isActive, kind, syncToVk, syncToOzon, syncToWb, syncToAvito, syncToDromBaza, syncToYandexMarket, syncToWordpress, onVitrine, isSubscription, categoryId, tags, ownProduction } = req.body;
    const existing = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Товар не найден' });
    const data: any = {};
    if (name !== undefined) data.name = name.trim();
    if (sku !== undefined) data.sku = sku?.trim() || null;
    if (description !== undefined) data.description = description;
    if (category !== undefined) data.category = category?.trim() || null;
    if (subcategory !== undefined) data.subcategory = subcategory?.trim() || null;
    if (kind !== undefined) data.kind = ['service', 'crm_subscription'].includes(kind) ? kind : 'product';
    if (req.body.crmAllowedPages !== undefined) data.crmAllowedPages = Array.isArray(req.body.crmAllowedPages) ? req.body.crmAllowedPages : null;
    if (req.body.payLink !== undefined) data.payLink = typeof req.body.payLink === 'string' && req.body.payLink.trim() ? req.body.payLink.trim() : null;
    if (req.body.payLinkYear !== undefined) data.payLinkYear = typeof req.body.payLinkYear === 'string' && req.body.payLinkYear.trim() ? req.body.payLinkYear.trim() : null;
    if (req.body.crmRenewMonths !== undefined) data.crmRenewMonths = [1, 2, 3].includes(Number(req.body.crmRenewMonths)) ? Number(req.body.crmRenewMonths) : null;
    if (req.body.crmCameras !== undefined) data.crmCameras = req.body.crmCameras === true || req.body.crmCameras === 'true';
    if (req.body.crmSubscriptions !== undefined) data.crmSubscriptions = req.body.crmSubscriptions === true || req.body.crmSubscriptions === 'true';
    if (req.body.crmAccounting !== undefined) data.crmAccounting = req.body.crmAccounting === true || req.body.crmAccounting === 'true';
    if (req.body.crmVideoNotes !== undefined) data.crmVideoNotes = req.body.crmVideoNotes === true || req.body.crmVideoNotes === 'true';
    if (req.body.crmCalls !== undefined) data.crmCalls = req.body.crmCalls === true || req.body.crmCalls === 'true';    if (unit !== undefined) data.unit = unit?.trim() || 'шт';
    if (req.body.crmIntegrations !== undefined) data.crmIntegrations = Array.isArray(req.body.crmIntegrations) ? req.body.crmIntegrations : null;    if (barcode !== undefined) data.barcode = barcode?.trim() || null;
    if (isActive !== undefined) data.isActive = !!isActive;
    if (syncToVk !== undefined) data.syncToVk = !!syncToVk;
    if (ownProduction !== undefined) data.ownProduction = !!ownProduction;
    // «OZON Seller» актуально только для товаров, не для услуг
    if (syncToOzon !== undefined) data.syncToOzon = (data.kind ?? existing.kind) === 'product' && !!syncToOzon;
    // «WB Seller» актуально только для товаров, не для услуг
    if (syncToWb !== undefined) data.syncToWb = (data.kind ?? existing.kind) === 'product' && !!syncToWb;
    if (syncToAvito !== undefined) data.syncToAvito = (data.kind ?? existing.kind) === 'product' && !!syncToAvito;
    if (syncToDromBaza !== undefined) data.syncToDromBaza = (data.kind ?? existing.kind) === 'product' && !!syncToDromBaza;
    // «Яндекс Маркет» актуально только для товаров, не для услуг
    if (syncToYandexMarket !== undefined) data.syncToYandexMarket = (data.kind ?? existing.kind) === 'product' && !!syncToYandexMarket;
    if (syncToWordpress !== undefined) data.syncToWordpress = (data.kind ?? existing.kind) === 'product' && !!syncToWordpress;
    if (brand !== undefined) data.brand = brand?.trim() || null;
    if (tnved !== undefined) data.tnved = tnved?.trim() || null;
    for (const f of ['weight', 'width', 'height', 'depth'] as const) {
      const v = (req.body as any)[f];
      if (v !== undefined) (data as any)[f] = v === null || v === '' ? null : Number(v);
    }
    if (onVitrine !== undefined) data.onVitrine = !!onVitrine;
    if (isSubscription !== undefined) data.isSubscription = (data.kind ?? existing.kind) === 'service' && !!isSubscription;
    if (tags !== undefined) data.tags = normalizeTags(tags);
    // Категория из дерева 1С: обновляем привязку и строковый путь (для выгрузки в 1С)
    if (categoryId !== undefined) {
      if (categoryId) {
        const node = await prisma.productCategory.findUnique({ where: { id: categoryId } });
        if (!node) return res.status(400).json({ error: 'Категория не найдена' });
        data.categoryId = node.id;
        data.category = await categoryPathString(node.id);
      } else {
        data.categoryId = null;
        data.category = null;
      }
    }
    // Товары производства запрещено выкладывать на витрину и маркетплейсы —
    // флаги принудительно сбрасываются независимо от тела запроса
    if (existing.division === 'production') {
      data.syncToVk = false;
      data.syncToOzon = false;
      data.syncToWb = false;
      data.syncToAvito = false;
      data.syncToDromBaza = false;
      data.syncToYandexMarket = false;
      data.syncToWordpress = false;
      data.onVitrine = false;
      data.ownProduction = false;
    }
    const product = await prisma.product.update({
      where: { id: req.params.id },
      data,
      include: { stocks: true, prices: true, images: { orderBy: { sortOrder: 'asc' } } },
    });
    // Автосинк изменённой позиции с Drom BAZA (fire-and-forget)
    if (Object.keys(data).length) autoSyncDromBaza(req.params.id);
    res.json(product);
  } catch (err: any) {
    if (err.code === 'P2002') return res.status(400).json({ error: 'Артикул уже занят' });
    console.error('[products:update]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/products/:id
 * Удалить товар (каскадно удалит остатки, цены, движения, историю)
 */
router.delete('/:id', async (req, res) => {
  try {
    const existing = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Товар не найден' });
    await prisma.product.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[products:delete]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products/bulk-delete
 * Массовое удаление позиций { ids: string[] } (каскадно, как одиночное удаление)
 */
/**
 * POST /api/products/merge — объединение дублей номенклатуры.
 * Body: { groups: [{ keepId, mergeIds: string[] }] }.
 * Остатки суммируются на тех же складах, недостающие цены/описание/поля и фото
 * переносятся на основную карточку; дубль удаляется. Если на дубле висят
 * документы/движения (FK не даёт удалить) — дубль деактивируется (снятие флагов
 * выгрузки), его данные остаются в истории.
 */
router.post('/merge', async (req, res) => {
  const groups = Array.isArray(req.body?.groups) ? req.body.groups : [];
  let merged = 0, deactivated = 0;
  const errors: string[] = [];
  for (const g of groups) {
    const keepId = String(g?.keepId || '');
    const mergeIds: string[] = (Array.isArray(g?.mergeIds) ? g.mergeIds : []).map(String).filter(id => id && id !== keepId);
    if (!keepId || !mergeIds.length) continue;
    for (const vid of mergeIds) {
      try {
        await prisma.$transaction(async (tx) => {
          const k = await tx.product.findUnique({ where: { id: keepId } });
          const v = await tx.product.findUnique({
            where: { id: vid },
            include: { stocks: true, prices: true, images: true },
          });
          if (!k || !v || k.id === v.id) return;

          // Остатки суммируем по складам
          for (const sb of v.stocks) {
            await tx.stockBalance.upsert({
              where: { productId_warehouseId: { productId: keepId, warehouseId: sb.warehouseId } },
              update: { quantity: { increment: sb.quantity }, reserved: { increment: sb.reserved } },
              create: { productId: keepId, warehouseId: sb.warehouseId, quantity: sb.quantity, reserved: sb.reserved },
            });
          }
          // Недостающие у основной цены
          for (const vp of v.prices) {
            const kp = await tx.productPrice.findUnique({ where: { productId_priceTypeId: { productId: keepId, priceTypeId: vp.priceTypeId } } });
            if (!kp) await tx.productPrice.update({ where: { id: vp.id }, data: { productId: keepId } });
            else if ((kp.price ?? 0) === 0 && (vp.price ?? 0) > 0) await tx.productPrice.update({ where: { id: kp.id }, data: { price: vp.price } });
          }
          // Фото привязываем к основной
          const maxSort = await tx.productImage.aggregate({ where: { productId: keepId }, _max: { sortOrder: true } });
          let sort = (maxSort._max.sortOrder ?? -1) + 1;
          for (const im of v.images) {
            await tx.productImage.update({ where: { id: im.id }, data: { productId: keepId, sortOrder: sort++ } });
            await tx.fileAttachment.update({ where: { id: im.attachmentId }, data: { entityId: keepId } }).catch(() => {});
          }
          // Связь с товаром WordPress — если у основной её нет
          const vLink = await tx.wordpressProductLink.findUnique({ where: { productId: vid } });
          const kLink = await tx.wordpressProductLink.findUnique({ where: { productId: keepId } });
          if (vLink && !kLink) {
            await tx.wordpressProductLink.update({ where: { id: vLink.id }, data: { productId: keepId } });
          }

          // Удаляем дубль (остатки/цены/связки каскадно подчищаются)
          await tx.product.delete({ where: { id: vid } });

          // Обновляем основную карточку (после удаления дубля — без конфликта unique по wooProductId)
          const tags = [...new Set([...(k.tags || []), ...(v.tags || [])])];
          await tx.product.update({
            where: { id: keepId },
            data: {
              tags,
              ...( !k.description && v.description ? { description: v.description } : {} ),
              ...( !k.brand && v.brand ? { brand: v.brand } : {} ),
              ...( !k.barcode && v.barcode ? { barcode: v.barcode } : {} ),
              ...( !k.categoryId && v.categoryId ? { categoryId: v.categoryId, category: v.category } : {} ),
              ...( !k.tnved && v.tnved ? { tnved: v.tnved } : {} ),
              syncToWordpress: k.syncToWordpress || v.syncToWordpress,
              ...( !k.wooProductId && v.wooProductId ? { wooProductId: v.wooProductId, wooSyncedAt: v.wooSyncedAt } : {} ),
            },
          });
        });
        merged++;
      } catch (err: any) {
        // На дубль ссылаются документы/движения — удалять нельзя: деактивируем
        try {
          await prisma.product.update({
            where: { id: vid },
            data: { isActive: false, syncToWordpress: false, syncToOzon: false, syncToWb: false },
          });
          deactivated++;
        } catch (e2: any) {
          errors.push(`${vid}: ${e2.message || err.message}`);
        }
      }
    }
  }
  res.json({ ok: true, merged, deactivated, errors });
});

router.post('/bulk-delete', async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'ids обязателен' });
    const result = await prisma.product.deleteMany({ where: { id: { in: ids } } });
    res.json({ success: true, deleted: result.count });
  } catch (err: any) {
    console.error('[products:bulk-delete]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products/bulk-flags
 * Массовое переключение флага { ids: string[], flag: 'vitrine' | 'vk' | 'ozon' | 'wb' | 'avito' | 'yandexmarket' } —
 * у каждого выбранного товара флаг инвертируется (стоял → снимается, не стоял → ставится).
 */
router.post('/bulk-flags', async (req, res) => {
  try {
    const { ids, flag } = req.body;
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'ids обязателен' });
    const field = flag === 'vitrine' ? 'onVitrine' : flag === 'vk' ? 'syncToVk' : flag === 'ozon' ? 'syncToOzon' : flag === 'wb' ? 'syncToWb' : flag === 'avito' ? 'syncToAvito' : flag === 'drombaza' ? 'syncToDromBaza' : flag === 'yandexmarket' ? 'syncToYandexMarket' : flag === 'wordpress' ? 'syncToWordpress' : null;
    if (!field) return res.status(400).json({ error: 'Некорректный флаг' });
    const existing = await prisma.product.findMany({ where: { id: { in: ids }, division: 'sale' }, select: { id: true, [field]: true } });
    const toSet = existing.filter((p: any) => !p[field]).map((p: any) => p.id);
    const toClear = existing.filter((p: any) => p[field]).map((p: any) => p.id);
    if (toSet.length) await prisma.product.updateMany({ where: { id: { in: toSet } }, data: { [field]: true } });
    if (toClear.length) await prisma.product.updateMany({ where: { id: { in: toClear } }, data: { [field]: false } });
    res.json({ success: true, set: toSet.length, cleared: toClear.length, updated: existing.length });
  } catch (err: any) {
    console.error('[products:bulk-flags]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products/bulk-tags
 * Массовое переключение тега { ids: string[], tag: string } —
 * у каждого выбранного товара тег инвертируется (стоит → снимается, нет → добавляется).
 * Теги хранятся в массиве products.tags.
 */
router.post('/bulk-tags', async (req, res) => {
  try {
    const { ids, tag } = req.body;
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'ids обязателен' });
    if (typeof tag !== 'string' || !tag.trim()) return res.status(400).json({ error: 'Тег обязателен' });
    const value = tag.trim();
    const existing = await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, tags: true } });
    const toDetach = existing.filter((p: any) => (p.tags || []).includes(value)).map((p: any) => p.id);
    const toAttach = existing.filter((p: any) => !(p.tags || []).includes(value)).map((p: any) => p.id);
    // array_remove/array_append — атомарно и без дублей
    if (toDetach.length) {
      await prisma.$executeRawUnsafe(`UPDATE products SET tags = array_remove(tags, $1) WHERE id = ANY($2::text[])`, value, toDetach);
    }
    if (toAttach.length) {
      await prisma.$executeRawUnsafe(`UPDATE products SET tags = array_append(COALESCE(tags, '{}'::text[]), $1) WHERE id = ANY($2::text[])`, value, toAttach);
    }
    res.json({ success: true, attached: toAttach.length, detached: toDetach.length, updated: existing.length });
  } catch (err: any) {
    console.error('[products:bulk-tags]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products/bulk-category
 * Массовый перенос в категорию { ids: string[], categoryId: string | null }
 * (categoryId = null — снять категорию)
 */
router.post('/bulk-category', async (req, res) => {
  try {
    const { ids, categoryId } = req.body;
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'ids обязателен' });
    if (categoryId) {
      const cat = await prisma.productCategory.findUnique({ where: { id: categoryId } });
      if (!cat) return res.status(404).json({ error: 'Категория не найдена' });
    }
    const result = await prisma.product.updateMany({
      where: { id: { in: ids } },
      data: { categoryId: categoryId || null },
    });
    res.json({ success: true, updated: result.count });
  } catch (err: any) {
    console.error('[products:bulk-category]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products/bulk-rename
 * Массовое применение шаблона названия к выбранным позициям { items: [{ id, name }] }.
 * Новые названия рассчитываются клиентом тем же buildNameByTemplate; пустые не допускаются.
 */
router.post('/bulk-rename', async (req, res) => {
  try {
    const { items } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'items обязателен и не должен быть пустым' });
    if (items.length > 5000) return res.status(400).json({ error: 'За один раз можно обновить не более 5000 позиций' });
    const cleanMap = new Map<string, string>();
    for (const it of items) {
      const id = String(it?.id || '').trim();
      const name = typeof it?.name === 'string' ? it.name.trim() : '';
      if (!id || !name) return res.status(400).json({ error: 'Для каждой позиции нужны id и непустое название' });
      if (name.length > 500) return res.status(400).json({ error: 'Название позиции не должно превышать 500 символов' });
      cleanMap.set(id, name);
    }
    const ids = [...cleanMap.keys()];
    const existing = await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    const curName = new Map(existing.map(p => [p.id, p.name]));
    const toUpdate = [...cleanMap.entries()]
      .filter(([id, name]) => curName.has(id) && curName.get(id) !== name)
      .map(([id, name]) => ({ id, name }));

    let updated = 0;
    for (let i = 0; i < toUpdate.length; i += 200) {
      const chunk = toUpdate.slice(i, i + 200);
      await prisma.$transaction(
        chunk.map(u => prisma.product.update({ where: { id: u.id }, data: { name: u.name } })),
      );
      updated += chunk.length;
    }
    res.json({ success: true, updated, totalMatched: existing.length, skipped: existing.length - updated });
  } catch (err: any) {
    console.error('[products:bulk-rename]', err);
    res.status(500).json({ error: err.message });
  }
});

/* ============ Изображения ============ */

// Корень uploads текущего tenant'а (с префиксом /t-<slug>, см. lib/tenant.ts)

/**
 * POST /api/products/:id/images
 * Привязать загруженный файл (FileAttachment с entityType='product') как изображение товара
 */
router.post('/:id/images', async (req, res) => {
  try {
    const { attachmentId } = req.body;
    if (!attachmentId) return res.status(400).json({ error: 'attachmentId обязателен' });
    const product = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!product) return res.status(404).json({ error: 'Товар не найден' });
    const attachment = await prisma.fileAttachment.findUnique({ where: { id: attachmentId } });
    if (!attachment || attachment.entityType !== 'product' || attachment.entityId !== product.id) {
      return res.status(400).json({ error: 'Вложение не найдено или не принадлежит товару' });
    }
    const count = await prisma.productImage.count({ where: { productId: product.id } });
    // Переименовываем файл во внутренний артикул: первое фото — <article>.<ext>,
    // каждое следующее — <article>-<n>.<ext> (независимо от исходного имени)
    let url = attachment.path;
    let newFilename = attachment.filename;
    // Генерируем внутренний артикул, если карточка его не имеет
    let article = product.article;
    if (!article) {
      article = await generateUniqueArticle();
      await prisma.product.update({ where: { id: product.id }, data: { article } });
    }
    const ext = path.extname(attachment.filename) || '';
    const baseName = count === 0 ? article : `${article}-${count}`;
    newFilename = `${baseName}${ext}`;
    const shopDir = shopDirFor(article, product.source);
    if (!fs.existsSync(shopDir)) fs.mkdirSync(shopDir, { recursive: true });
    const oldPath = path.join(uploadsRoot(), attachment.filename);
    const newPath = path.join(shopDir, newFilename);
    if (oldPath !== newPath) {
      if (fs.existsSync(newPath)) fs.unlinkSync(newPath);
      if (fs.existsSync(oldPath)) {
        moveEntry(oldPath, newPath);
      } else if (!fs.existsSync(newPath)) {
        // Файл уже не в uploadsRoot (например, лежит в shop) — ищем по старому пути из БД
        const legacyPath = path.join('/app', attachment.path);
        if (fs.existsSync(legacyPath)) moveEntry(legacyPath, newPath);
      }
      await prisma.fileAttachment.update({
        where: { id: attachment.id },
        data: { filename: newFilename, path: `${shopUrlPrefix(article, product.source)}/${newFilename}` },
      });
      url = `${shopUrlPrefix(article, product.source)}/${newFilename}`;
    }
    const image = await prisma.productImage.create({
      data: {
        productId: product.id,
        attachmentId: attachment.id,
        url,
        sortOrder: count,
      },
    });
    res.status(201).json(image);
  } catch (err: any) {
    console.error('[products:image:add]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products/:id/images/url
 * Скачать изображение по внешней ссылке (например, из кабинета OZON: ir.ozone.ru) и прикрепить к товару
 */
router.post('/:id/images/url', async (req, res) => {
  try {
    const product = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!product) return res.status(404).json({ error: 'Товар не найден' });
    const { url } = req.body || {};
    if (!url || typeof url !== 'string' || !/^https:\/\//i.test(url)) {
      return res.status(400).json({ error: 'Укажите корректный URL изображения (https://)' });
    }
    const resp = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
    if (!resp.ok) return res.status(400).json({ error: `Не удалось скачать изображение: HTTP ${resp.status}` });
    const mime = resp.headers.get('content-type')?.split(';')[0] || '';
    if (!mime.startsWith('image/')) return res.status(400).json({ error: 'По ссылке не изображение' });
    const buf = Buffer.from(await resp.arrayBuffer());
    if (!buf.length || buf.length > 10 * 1024 * 1024) return res.status(400).json({ error: 'Изображение пустое или больше 10 МБ' });

    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[mime] || 'jpg';
    // Генерируем внутренний артикул, если карточка его не имеет
    let article = product.article;
    if (!article) {
      article = await generateUniqueArticle();
      await prisma.product.update({ where: { id: product.id }, data: { article } });
    }
    const shopDir = shopDirFor(article, product.source);
    if (!fs.existsSync(shopDir)) fs.mkdirSync(shopDir, { recursive: true });
    const filename = `product-${product.id}-${Date.now()}.${ext}`;
    fs.writeFileSync(path.join(shopDir, filename), buf);

    const attachment = await prisma.fileAttachment.create({
      data: {
        entityType: 'product',
        entityId: product.id,
        filename: url.split('/').pop()?.split('?')[0] || filename,
        originalName: url.split('/').pop()?.split('?')[0] || filename,
        mimeType: mime,
        size: buf.length,
        path: `${shopUrlPrefix(article, product.source)}/${filename}`,
        authorId: (req as AuthRequest).user!.id,
      },
    });
    const maxSort = await prisma.productImage.aggregate({ where: { productId: product.id }, _max: { sortOrder: true } });
    const image = await prisma.productImage.create({
      data: { productId: product.id, attachmentId: attachment.id, url: attachment.path, sortOrder: (maxSort._max.sortOrder ?? -1) + 1 },
    });
    res.json({ id: image.id, productId: product.id, attachmentId: attachment.id, sortOrder: image.sortOrder, url: attachment.path, attachment });
  } catch (err: any) {
    console.error('[products:images:url]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/products/:id/images/:imageId
 * Удалить изображение товара (вместе с файлом и вложением)
 */
router.delete('/:id/images/:imageId', async (req, res) => {
  try {
    const image = await prisma.productImage.findUnique({ where: { id: req.params.imageId } });
    if (!image || image.productId !== req.params.id) {
      return res.status(404).json({ error: 'Изображение не найдено' });
    }
    const attachment = await prisma.fileAttachment.findUnique({ where: { id: image.attachmentId } });
    if (attachment) {
      const filePath = '/app' + attachment.path; // URL-путь из БД уже содержит префикс tenant'а
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
      await prisma.fileAttachment.delete({ where: { id: attachment.id } });
    }
    await prisma.productImage.delete({ where: { id: image.id } });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[products:image:delete]', err);
    res.status(500).json({ error: err.message });
  }
});

/* ============ Склад: движения ============ */

/**
 * POST /api/products/:id/movements
 * Создать движение (income | outcome | adjust), обновляет остаток в транзакции
 */
/**
 * Выполнение сборки/разборки: общая логика создания (POST) и изменения (PUT).
 * Сборка (kind = 'assemble'): quantity шт. изделия productId собираются из
 * компонентов components → компоненты списываются, изделие оприходуется по
 * себестоимости = Σ (кол-во компонента × цена его последнего прихода).
 * Разборка (kind = 'disassemble'): зеркально.
 */
/** Вид цен «Закупочная» — источник закупочной цены для разборки «по площади». */
async function purchasePriceTypeId(): Promise<string | null> {
  const pt = await prisma.priceType.findFirst({
    where: { OR: [{ id: 'purch' }, { name: 'Закупочная' }, { label: 'Закупочная' }] },
    orderBy: { sortOrder: 'asc' },
    select: { id: true },
  });
  return pt?.id ?? null;
}

async function performAssembly(body: any, userId: string) {
  const { kind, productId, warehouseId, warehouseToId, date, components } = body;
  const qty = Number(body.quantity);
  if (!['assemble', 'disassemble'].includes(kind)) throw new Error('Тип операции: assemble или disassemble');
  if (!Number.isFinite(qty) || qty <= 0) throw new Error('Количество должно быть больше 0');
  if (!Array.isArray(components) || !components.length) throw new Error('Укажите хотя бы один компонент');
  for (const c of components) {
    if (!c?.productId || !Number.isFinite(Number(c.quantity)) || Number(c.quantity) <= 0) {
      throw new Error('Каждый компонент: товар и количество больше 0');
    }
  }

    // Разборка: способ расчёта закупочной цены получаемых позиций + доп. расходы.
  // quantity — цены последних приходов (как раньше); area — распределение
  // стоимости изделия + Σ расходов пропорционально площади (ширина × высота, м²).
  const pricingMode = kind === 'disassemble' && body.pricingMode === 'area' ? 'area' : 'quantity';
  const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
  const normExpenses: { name: string; amount: number }[] = [];
  if (pricingMode === 'area') {
    if (body.expenses != null && !Array.isArray(body.expenses)) throw new Error('Расходы: список строк «название + сумма»');
    for (const e of body.expenses || []) {
      const name = String(e?.name ?? '').trim().slice(0, 100);
      const amount = Number(e?.amount);
      if (!name) throw new Error('У каждого расхода должно быть название');
      if (!Number.isFinite(amount) || amount < 0) throw new Error(`Расход «${name}»: сумма от 0 и выше`);
      normExpenses.push({ name, amount });
    }
  }

// Сводим дубли компонентов в одну строку
  const compMap = new Map<string, number>();
  for (const c of components) compMap.set(c.productId, (compMap.get(c.productId) || 0) + Number(c.quantity));
  if (compMap.has(productId)) throw new Error('Изделие не может быть компонентом самого себя');

  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product) throw new Error('Изделие не найдено');
  const inProduction = (p: { division: string; ownProduction: boolean }) => p.division === 'production' || (p.division === 'sale' && p.ownProduction);
  if (!inProduction(product)) throw new Error('Сборка/разборка доступна только для товаров контура «Производство» и «Собственное производство»');
  const warehouse = await prisma.warehouse.findUnique({ where: { id: warehouseId } });
  if (!warehouse) throw new Error('Склад списания не найден');
  if (warehouse.division !== 'production') throw new Error('Склад списания должен быть контура «Производство»');
  // Склад выпуска: куда оприходуется результат (по умолчанию — тот же)
  const warehouseTo = warehouseToId && warehouseToId !== warehouseId
    ? await prisma.warehouse.findUnique({ where: { id: warehouseToId } })
    : warehouse;
  if (!warehouseTo) throw new Error('Склад выпуска не найден');
  if (warehouseTo.division !== 'production') throw new Error('Склад выпуска должен быть контура «Производство»');

  const compIds = [...compMap.keys()];
  const comps = await prisma.product.findMany({ where: { id: { in: compIds } } });
  if (comps.length !== compIds.length) throw new Error('Компонент не найден');
  for (const c of comps) {
    if (!inProduction(c)) throw new Error(`Компонент «${c.name}» не из контура «Производство» и не отмечен «Собственное производство»`);
  }

  // Цены последних приходов (себестоимость компонентов)
  const lastPrices = await prisma.stockMovement.findMany({
    where: { productId: { in: [productId, ...compIds] }, type: 'income', price: { not: null } },
    select: { productId: true, price: true },
    orderBy: { date: 'desc' },
    distinct: ['productId'],
  });
  const priceOf = new Map<string, number>();
  for (const m of lastPrices) if (m.price != null) priceOf.set(m.productId, m.price);

  // Режим «по площади»: пул = закупочная изделия × кол-во + Σ расходов,
  // распределяем по компонентам пропорционально площади (ш × в / 10 000 м²) × кол-ву.
  // Распределённая цена записывается в priceOf → приход и снимок операции получают её автоматически.
  let pool = 0;
  if (pricingMode === 'area') {
    // Габариты карточки — в миллиметрах; площадь = ширина × глубина / 1 000 000 (м²)
    const areaOf = new Map<string, number>();
    for (const c of comps) {
      const area = (c.width && c.depth) ? (c.width * c.depth) / 1000000 : 0;
      if (!(area > 0)) throw new Error(`У компонента «${c.name}» не заданы габариты (ширина × глубина) — площадь не вычисляется`);
      areaOf.set(c.id, area);
    }
    // Площадь изделия — по габаритам карточки (мм): ширина × глубина / 1 000 000 (м²)
    const productArea = (product.width && product.depth) ? (product.width * product.depth) / 1000000 : 0;
    if (!(productArea > 0)) throw new Error(`У изделия «${product.name}» не заданы габариты (ширина × глубина) — площадь не вычисляется`);
    // Получаемая продукция не должна превышать площадь изделия
    const totalArea = comps.reduce((s, c) => s + areaOf.get(c.id)! * (compMap.get(c.id) || 0), 0);
    if (totalArea > productArea + 1e-6) {
      throw new Error(`Суммарная площадь получаемых позиций (${totalArea.toFixed(3)} м²) превышает площадь изделия (${productArea.toFixed(3)} м²)`);
    }
    // База пула — УКАЗАННАЯ закупочная цена изделия (вид цен «Закупочная»), не последний приход.
    const pTypeId = await purchasePriceTypeId();
    const specified = pTypeId ? await prisma.productPrice.findUnique({
      where: { productId_priceTypeId: { productId, priceTypeId: pTypeId } },
      select: { price: true },
    }) : null;
    if (specified?.price == null) {
      throw new Error(`У изделия «${product.name}» не указана закупочная цена — заполните вид цен «Закупочная» в карточке товара`);
    }
    pool = round3(qty * specified.price + normExpenses.reduce((s, e) => s + e.amount, 0));
    if (!(totalArea > 0)) throw new Error('Суммарная площадь получаемых позиций равна нулю');
    // Цена единицы зависит только от её площади: пул ÷ площадь изделия (₽/м²) × площадь единицы.
    // Количество влияет только на итог по строке; стоимость нераспределённого остатка площади
    // в цены не входит.
    const rate = pool / productArea;
    for (const c of comps) priceOf.set(c.id, round3(rate * areaOf.get(c.id)!));
  }

  const opDate = date ? new Date(date) : new Date();
  const opComment = kind === 'assemble' ? `Сборка: ${product.name}` : `Разборка: ${product.name}`;
  const totalCost = comps.reduce((sum, c) => sum + (compMap.get(c.id) || 0) * (priceOf.get(c.id) || 0), 0);
  const unitCost = kind === 'assemble' ? totalCost / qty : 0;

  const toConsume = kind === 'assemble' ? comps : [product];
  const toProduce = kind === 'assemble'
    ? [{ product, quantity: qty, price: unitCost }]
    : comps.map(c => ({ product: c, quantity: compMap.get(c.id) || 0, price: priceOf.get(c.id) || 0 }));

  // Аналоги: баланс группы ведётся на держателе (история — по реальной карточке)
  const analogGroupIds = [...new Set([product.analogGroupId, ...comps.map(c => c.analogGroupId)].filter(Boolean))] as string[];
  const analogGroups = analogGroupIds.length
    ? await prisma.productAnalogGroup.findMany({ where: { id: { in: analogGroupIds } } })
    : [];
  const holderByGroup = new Map(analogGroups.map(g => [g.id, g.stockProductId]));
  const holderOf = (pid: string, gid: string | null | undefined) => (gid ? (holderByGroup.get(gid) || pid) : pid);

  const movements = await prisma.$transaction(async (tx) => {
    const created: any[] = [];
    for (const item of toConsume) {
      const need = kind === 'assemble' ? (compMap.get(item.id) || 0) : qty;
      const hId = holderOf(item.id, item.analogGroupId);
      const balance = await tx.stockBalance.findUnique({
        where: { productId_warehouseId: { productId: hId, warehouseId: warehouse.id } },
      });
      if (!balance || balance.quantity < need) {
        throw new Error(`Недостаточно остатка: «${item.name}» — доступно ${balance?.quantity || 0} ${item.unit}`);
      }
      const m = await tx.stockMovement.create({
        data: {
          productId: item.id, warehouseId: warehouse.id, type: 'outcome',
          quantity: need, price: kind === 'disassemble' ? (priceOf.get(item.id) || 0) : null,
          comment: opComment, date: opDate, userId,
        },
      });
      await tx.stockBalance.update({
        where: { productId_warehouseId: { productId: hId, warehouseId: warehouse.id } },
        data: { quantity: { decrement: need } },
      });
      created.push(m);
    }
    for (const p of toProduce) {
      const hId = holderOf(p.product.id, p.product.analogGroupId);
      const m = await tx.stockMovement.create({
        data: {
          productId: p.product.id, warehouseId: warehouseTo.id, type: 'income',
          quantity: p.quantity, price: p.price || null,
          comment: opComment, date: opDate, userId,
        },
      });
      await tx.stockBalance.upsert({
        where: { productId_warehouseId: { productId: hId, warehouseId: warehouseTo.id } },
        create: { productId: hId, warehouseId: warehouseTo.id, quantity: p.quantity },
        update: { quantity: { increment: p.quantity } },
      });
      created.push(m);
    }
    return created;
  });

  return { product, warehouse, warehouseTo, qty, comps, compMap, priceOf, unitCost, movements, userId, pricingMode, expenses: normExpenses, pool };
}

// Снимок состава операции (с id карточек — нужно для отката при изменении/удалении)
function snapshotComponents(comps: any[], compMap: Map<string, number>, priceOf: Map<string, number>) {
  return comps.map(c => ({ productId: c.id, name: c.name, unit: c.unit, qty: compMap.get(c.id) || 0, price: priceOf.get(c.id) || 0 }));
}

async function createAssemblyRecord(r: any, kind: string) {
  // Названия расходов пополняют справочник — их можно выбрать при следующих операциях
  for (const e of r.expenses || []) {
    await prisma.assemblyExpenseType.upsert({ where: { name: e.name }, update: {}, create: { name: e.name } });
  }
  return prisma.assemblyOperation.create({
    data: {
      kind,
      productId: r.product.id,
      productName: r.product.name,
      quantity: r.qty,
      warehouseId: r.warehouse.id,
      warehouseName: r.warehouse.name,
      warehouseToId: r.warehouseTo.id,
      warehouseToName: r.warehouseTo.name,
      cost: kind === 'assemble' ? r.unitCost : 0,
      unit: r.product.unit || 'шт.',
      components: snapshotComponents(r.comps, r.compMap, r.priceOf) as any,
      pricingMode: r.pricingMode || 'quantity',
      expenses: (r.expenses || []) as any,
      userId: r.userId || null,
    },
  });
}

// Откат операции: обратные движения и восстановление балансов.
// Записи до появления productId в снимке разрешаем по имени карточки.
async function rollbackAssembly(op: any, userId: string) {
  const comps = (op.components as any[]) || [];
  const resolveId = async (c: any): Promise<string> => {
    if (c.productId) return c.productId;
    const match = await prisma.product.findFirst({ where: { name: c.name } });
    if (!match) throw new Error(`Не удалось найти карточку «${c.name}» для отката операции`);
    return match.id;
  };
  const resolved = [] as { id: string; qty: number; price: number }[];
  for (const c of comps) resolved.push({ id: await resolveId(c), qty: c.qty, price: c.price || 0 });
  const whFrom = op.warehouseId;
  const whTo = op.warehouseToId || op.warehouseId; // у старых записей склад выпуска совпадает
  const inv = async (pid: string, qty: number, type: 'income' | 'outcome', price: number | null, comment: string, whId: string) => {
    if (type === 'outcome') {
      const bal = await prisma.stockBalance.findUnique({ where: { productId_warehouseId: { productId: pid, warehouseId: whId } } });
      if (!bal || bal.quantity < qty) throw new Error('Недостаточно остатка для отката операции');
      await prisma.stockBalance.update({ where: { productId_warehouseId: { productId: pid, warehouseId: whId } }, data: { quantity: { decrement: qty } } });
    } else {
      await prisma.stockBalance.upsert({
        where: { productId_warehouseId: { productId: pid, warehouseId: whId } },
        create: { productId: pid, warehouseId: whId, quantity: qty },
        update: { quantity: { increment: qty } },
      });
    }
    await prisma.stockMovement.create({
      data: { productId: pid, warehouseId: whId, type, quantity: qty, price, comment, userId },
    });
  };
  const comment = `Откат: ${op.kind === 'assemble' ? 'сборка' : 'разборка'} «${op.productName}»`;
  if (op.kind === 'assemble') {
    // вернуть компоненты на склад списания, списать изделие со склада выпуска
    for (const c of resolved) await inv(c.id, c.qty, 'income', c.price, comment, whFrom);
    await inv(op.productId, op.quantity, 'outcome', null, comment, whTo);
  } else {
    // вернуть изделие на склад списания, списать полученные позиции со склада выпуска
    await inv(op.productId, op.quantity, 'income', null, comment, whFrom);
    for (const c of resolved) await inv(c.id, c.qty, 'outcome', null, comment, whTo);
  }
}

// POST /api/products/assemble — сборка/разборка
router.post('/assemble', async (req, res) => {
  try {
    const user = (req as any).user;
    const r = await performAssembly(req.body, user?.id);
    await createAssemblyRecord(r, req.body.kind);
    res.status(201).json({
      movements: r.movements.length,
      cost: req.body.kind === 'assemble' ? r.unitCost : null,
      // Разборка: распределённые цены получаемых позиций и пул распределения
      produced: req.body.kind === 'disassemble' ? r.comps.map((c) => ({ name: c.name, price: r.priceOf.get(c.id) || 0 })) : undefined,
      pool: req.body.kind === 'disassemble' ? (r.pool || 0) : undefined,
    });
  } catch (err: any) {
    console.error('[products:assemble]', err);
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/products/assemble/:id — изменить операцию: откат старой + проведение новой
router.put('/assemble/:id', async (req, res) => {
  try {
    const user = (req as any).user;
    const op = await prisma.assemblyOperation.findUnique({ where: { id: req.params.id } });
    if (!op) return res.status(404).json({ error: 'Операция не найдена' });
    await rollbackAssembly(op, user?.id);
    const r = await performAssembly(req.body, user?.id);
    await prisma.assemblyOperation.delete({ where: { id: op.id } });
    await createAssemblyRecord(r, req.body.kind);
    res.json({
      movements: r.movements.length,
      cost: req.body.kind === 'assemble' ? r.unitCost : null,
      produced: req.body.kind === 'disassemble' ? r.comps.map((c) => ({ name: c.name, price: r.priceOf.get(c.id) || 0 })) : undefined,
      pool: req.body.kind === 'disassemble' ? (r.pool || 0) : undefined,
    });
  } catch (err: any) {
    console.error('[products:assemble:update]', err);
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/products/assemble/:id — удалить операцию с откатом движений
router.delete('/assemble/:id', async (req, res) => {
  try {
    const user = (req as any).user;
    const op = await prisma.assemblyOperation.findUnique({ where: { id: req.params.id } });
    if (!op) return res.json({ ok: true });
    await rollbackAssembly(op, user?.id);
    await prisma.assemblyOperation.delete({ where: { id: op.id } });
    res.json({ ok: true });
  } catch (err: any) {
    console.error('[products:assemble:delete]', err);
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/movements', async (req, res) => {
  try {
    const user = (req as any).user;
    const { type, warehouseId, quantity, price, comment, date } = req.body;
    if (!['income', 'outcome', 'adjust'].includes(type)) {
      return res.status(400).json({ error: 'Тип операции: income, outcome или adjust' });
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) return res.status(400).json({ error: 'Количество должно быть больше 0' });

    const product = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!product) return res.status(404).json({ error: 'Товар не найден' });
    const warehouse = await prisma.warehouse.findUnique({ where: { id: warehouseId } });
    if (!warehouse) return res.status(400).json({ error: 'Склад не найден' });
    // Склад обязан быть из того же контура, что и товар.
    // Исключение: товар реализации с флагом «Собственное производство»
    // может обслуживаться на складах производства.
    const productAllowed = (whDiv: string) =>
      (product.division || 'sale') === whDiv ||
      (product.division === 'sale' && product.ownProduction && whDiv === 'production');
    if (!productAllowed(warehouse.division || 'sale')) {
      return res.status(400).json({ error: 'Склад из другого контура' });
    }

    // Аналоги: баланс группы ведётся на держателе (история — по продающей карточке)
    const holderGroup = product.analogGroupId
      ? await prisma.productAnalogGroup.findUnique({ where: { id: product.analogGroupId } })
      : null;
    const balanceProductId = holderGroup?.stockProductId || product.id;

    const movement = await prisma.$transaction(async (tx) => {
      if (type === 'outcome') {
        const balance = await tx.stockBalance.findUnique({
          where: { productId_warehouseId: { productId: balanceProductId, warehouseId: warehouse.id } },
        });
        if (!balance || balance.quantity < qty) {
          throw new Error(`Недостаточно остатка: доступно ${balance?.quantity || 0} ${product.unit}`);
        }
      }
      const m = await tx.stockMovement.create({
        data: {
          productId: product.id,
          warehouseId: warehouse.id,
          type,
          quantity: qty,
          price: price !== undefined && price !== null && price !== '' ? Number(price) : null,
          comment: comment?.trim() || null,
          date: date ? new Date(date) : new Date(),
          userId: user.id,
        },
      });
      if (type === 'adjust') {
        await tx.stockBalance.upsert({
          where: { productId_warehouseId: { productId: balanceProductId, warehouseId: warehouse.id } },
          create: { productId: balanceProductId, warehouseId: warehouse.id, quantity: qty },
          update: { quantity: qty },
        });
      } else {
        const delta = type === 'income' ? qty : -qty;
        await tx.stockBalance.upsert({
          where: { productId_warehouseId: { productId: balanceProductId, warehouseId: warehouse.id } },
          create: { productId: balanceProductId, warehouseId: warehouse.id, quantity: Math.max(delta, 0) },
          update: { quantity: { increment: delta } },
        });
      }
      return m;
    });

    // Уведомление «товар закончился»: нулевой суммарный остаток карточки (не чаще раза в день).
    // Для вариантов срабатывает на конкретную карточку-вариант.
    if (type === 'outcome' || type === 'adjust') {
      try {
        const balances = await prisma.stockBalance.findMany({ where: { productId: balanceProductId }, select: { quantity: true, reserved: true } });
        const total = balances.reduce((s, b) => s + Math.max((b.quantity || 0) - (b.reserved || 0), 0), 0);
        if (total <= 0) {
          const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
          const already = await prisma.notification.findFirst({
            where: { entityType: 'product', entityId: product.id, type: 'system', createdAt: { gte: dayStart }, title: { startsWith: 'Закончился товар' } },
            select: { id: true },
          });
          if (!already) {
            const recipients = await prisma.user.findMany({
              where: { OR: [{ stockAccess: true }, { role: { is: { stockAccess: true } } }] },
              select: { id: true },
            });
            if (recipients.length) {
              const variantNote = product.variantGroupId ? ' (вариант товарной группы)' : '';
              await prisma.notification.createMany({
                data: recipients.map(r => ({
                  userId: r.id,
                  type: 'system',
                  title: `Закончился товар: ${product.name}`,
                  body: `Остаток «${product.name}»${variantNote} стал 0 ${product.unit || 'шт'}. Проверьте склад и пополните запас.`,
                  entityType: 'product',
                  entityId: product.id,
                  url: '/products',
                })),
              });
            }
          }
        }
      } catch (notifyErr) {
        console.error('[products:movement:notify]', notifyErr);
      }
    }

    res.status(201).json(movement);
  } catch (err: any) {
    console.error('[products:movement]', err);
    res.status(400).json({ error: err.message });
  }
});

/* ============ Цены ============ */

/**
 * PUT /api/products/:id/prices
 * Установить цену товара для вида цены (с записью в историю)
 */
router.put('/:id/prices', async (req, res) => {
  try {
    const user = (req as any).user;
    const { priceTypeId, price, priceFrom } = req.body;
    const value = Number(price);
    if (!Number.isFinite(value) || value < 0) return res.status(400).json({ error: 'Некорректная цена' });

    const product = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!product) return res.status(404).json({ error: 'Товар не найден' });
    const priceType = await prisma.priceType.findUnique({ where: { id: priceTypeId } });
    if (!priceType) return res.status(400).json({ error: 'Вид цены не найден' });
    if (priceType.kind === 'dependent') return res.status(400).json({ error: 'Зависимый вид цен вычисляется автоматически и не редактируется' });

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.productPrice.findUnique({
        where: { productId_priceTypeId: { productId: product.id, priceTypeId } },
      });
      const p = await tx.productPrice.upsert({
        where: { productId_priceTypeId: { productId: product.id, priceTypeId } },
        create: { productId: product.id, priceTypeId, price: value },
        update: { price: value },
      });
      // Отметка «от» (цена от …) — сырым запросом: колонка price_from вне схемы Prisma
      if (priceFrom !== undefined) {
        await tx.$executeRaw`UPDATE product_prices SET price_from = ${priceFrom ? true : false} WHERE id = ${p.id}`;
      }
      await tx.priceHistory.create({
        data: {
          productId: product.id,
          priceTypeId,
          oldPrice: existing?.price ?? 0,
          newPrice: value,
          userId: user.id,
          source: 'manual',
        },
      });
      return { ...p, priceFrom: priceFrom !== undefined ? !!priceFrom : undefined };
    });

    res.json(updated);
  } catch (err: any) {
    console.error('[products:set-price]', err);
    res.status(500).json({ error: err.message });
  }
});

/* ============ Импорт цен из XLS ============ */

// Парсинг цены из ячейки: «12 593», «12593,50», «12 590 руб.» и т.п.
function parseXlsPrice(v: unknown): number | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  let s = String(v).trim().replace(/[\s\u00A0\u202F]/g, '').replace(',', '.').replace(/[^\d.]/g, '');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function normNameKey(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}
function normCodeKey(s: string): string {
  return s.trim().replace(/\s+/g, '').toUpperCase();
}

const importXlsUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

/**
 * GET /api/products/import-xls/template
 * Шаблон XLS для импорта цен: Название | Артикул | Цена
 */
router.get('/import-xls/template', async (_req, res) => {
  try {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Название', 'Артикул', 'Цена'],
      ['Пример: Дрель аккумуляторная 18В', 'АРТ-12345', 12590],
    ]);
    ws['!cols'] = [{ wch: 50 }, { wch: 18 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Цены');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="wecrm-prices-template.xlsx"');
    res.send(buffer);
  } catch (err: any) {
    console.error('[products:import-xls:template]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products/import-xls/parse
 * Принимает загруженный XLSX, возвращает список столбцов и строки первого листа.
 * Строка заголовков — первая строка с двумя и более непустыми ячейками.
 */
router.post('/import-xls/parse', importXlsUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Файл не загружен' });
    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const wsName = wb.SheetNames[0];
    if (!wsName) return res.status(400).json({ error: 'В файле нет листов' });
    const raw = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wsName], { header: 1, defval: '', raw: true });
    if (!raw.length) return res.status(400).json({ error: 'Лист пуст' });
    let headerIdx = -1;
    for (let i = 0; i < Math.min(raw.length, 10); i++) {
      const filled = (raw[i] || []).filter(c => String(c ?? '').trim() !== '').length;
      if (filled >= 2) { headerIdx = i; break; }
    }
    if (headerIdx < 0) return res.status(400).json({ error: 'Не найдена строка заголовков' });
    const columns = (raw[headerIdx] || []).map((c, i) => String(c ?? '').trim() || `Столбец ${i + 1}`);
    const rows = raw.slice(headerIdx + 1).map((r, i) => ({
      row: headerIdx + i + 2, // номер строки как в Excel
      cells: columns.map((_, ci) => r[ci] ?? ''),
    })).filter(r => r.cells.some(c => String(c ?? '').trim() !== ''));
    if (rows.length > 10000) return res.status(400).json({ error: 'В файле больше 10000 строк — разбейте на части' });
    res.json({ columns, rows });
  } catch (err: any) {
    console.error('[products:import-xls:parse]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products/import-xls/preview
 * Сопоставляет строки файла с каталогом (артикул/sku → название) и возвращает
 * предпросмотр «было → стало» и список ненайденных позиций.
 */
router.post('/import-xls/preview', async (req, res) => {
  try {
    const { rows, colName, colArticle, colPrice, priceTypeId } = req.body || {};
    if (!Array.isArray(rows) || rows.length === 0) return res.status(400).json({ error: 'Нет строк для разбора' });
    if (colName == null || colPrice == null) return res.status(400).json({ error: 'Выберите столбцы названия и цены' });
    const priceType = await prisma.priceType.findUnique({ where: { id: priceTypeId } });
    if (!priceType) return res.status(400).json({ error: 'Вид цены не найден' });

    type RowItem = { row: number; name: string; article: string; price: number | null };
    const items: RowItem[] = [];
    for (const r of rows.slice(0, 10000)) {
      const cells = Array.isArray(r?.cells) ? r.cells : [];
      const name = String(cells[colName] ?? '').trim();
      const article = colArticle != null ? String(cells[colArticle] ?? '').trim() : '';
      const price = parseXlsPrice(cells[colPrice]);
      if (!name) continue; // строки-группы и пустые пропускаем
      items.push({ row: Number(r?.row) || 0, name: name.slice(0, 500), article: article.slice(0, 100), price });
    }

    const products = await prisma.product.findMany({
      where: { kind: 'product' },
      select: { id: true, name: true, sku: true, article: true, prices: { where: { priceTypeId }, select: { price: true } } },
    });
    const byCode = new Map<string, (typeof products)[number]>();
    const byName = new Map<string, (typeof products)[number]>();
    for (const p of products) {
      if (p.sku) { const k = normCodeKey(p.sku); if (!byCode.has(k)) byCode.set(k, p); }
      if (p.article) { const k = normCodeKey(p.article); if (!byCode.has(k)) byCode.set(k, p); }
      const nk = normNameKey(p.name);
      if (!byName.has(nk)) byName.set(nk, p);
    }

    const matched: any[] = [];
    const unmatched: any[] = [];
    const seen = new Set<string>();
    let skippedNoPrice = 0;
    for (const it of items) {
      if (it.price == null) { skippedNoPrice++; continue; }
      let p = it.article ? byCode.get(normCodeKey(it.article)) : undefined;
      let matchedBy = p ? 'article' : undefined;
      if (!p) { p = byName.get(normNameKey(it.name)); matchedBy = p ? 'name' : undefined; }
      if (p && seen.has(p.id)) {
        unmatched.push({ ...it, duplicate: true });
        continue; // товар уже встречался в файле — помечаем как дубль, не перезаписываем молча
      }
      if (p) {
        seen.add(p.id);
        matched.push({
          row: it.row, productId: p.id, name: it.name, productName: p.name, article: it.article,
          oldPrice: p.prices[0]?.price ?? null, newPrice: it.price, matchedBy,
        });
      } else {
        unmatched.push({ ...it });
      }
    }
    res.json({ matched, unmatched, skippedNoPrice });
  } catch (err: any) {
    console.error('[products:import-xls:preview]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/products/import-xls/apply
 * Применяет импорт: обновляет цену выбранного вида у существующих товаров
 * (с записью в историю цен) и создаёт новые товары в выбранной категории.
 */
router.post('/import-xls/apply', async (req, res) => {
  try {
    const user = (req as any).user;
    const { priceTypeId, updates, creates, createCategoryId, variantKeyField, variantKeyFields: variantKeyFieldsBody } = req.body || {};
    const priceType = await prisma.priceType.findUnique({ where: { id: priceTypeId } });
    if (!priceType) return res.status(400).json({ error: 'Вид цены не найден' });
    if (priceType.kind === 'dependent') return res.status(400).json({ error: 'Зависимый вид цен вычисляется автоматически — импорт в него недоступен. Импортируйте в базовый вид цен.' });

    const cleanCreates = (Array.isArray(creates) ? creates : []).filter(c => c && String(c.name ?? '').trim() && Number.isFinite(Number(c.price)));
    let categoryNode: { id: string } | null = null;
    let categoryPath: string | null = null;
    if (cleanCreates.length) {
      if (!createCategoryId) return res.status(400).json({ error: 'Выберите категорию для новых товаров' });
      categoryNode = await prisma.productCategory.findUnique({ where: { id: createCategoryId } });
      if (!categoryNode) return res.status(400).json({ error: 'Категория не найдена' });
      categoryPath = await categoryPathString(categoryNode.id);
    }

    // Вариативные группы из файла (опционально): u.variantGroupName / c.variantGroupName
    const vKeyFields: string[] = Array.isArray(variantKeyFieldsBody)
      ? [...new Set((variantKeyFieldsBody as any[]).map(String).filter((f: string) => !!VARIANT_KEY_FIELDS[f]))].slice(0, 4)
      : [];
    const vKeyField = vKeyFields[0] || (VARIANT_KEY_FIELDS[String(variantKeyField)] ? String(variantKeyField) : 'width');
    const vKeyFieldsJson = vKeyFields.length > 1 ? JSON.stringify(vKeyFields) : null;
    const variantGroupsCache = new Map<string, string>();
    const attachToVariantGroup = async (productId: string, groupName?: any) => {
      const gname = String(groupName ?? '').trim().slice(0, 200);
      if (!gname) return;
      let gid = variantGroupsCache.get(gname);
      if (!gid) {
        const existing = await prisma.variantGroup.findFirst({ where: { name: gname } });
        if (existing) gid = existing.id;
        else {
          const g = await prisma.variantGroup.create({ data: { name: gname, keyField: vKeyField, keyFields: vKeyFieldsJson, mainProductId: productId } });
          gid = g.id;
        }
        variantGroupsCache.set(gname, gid);
      }
      const p = await prisma.product.findUnique({ where: { id: productId }, select: { variantGroupId: true } });
      if (p && !p.variantGroupId) await prisma.product.update({ where: { id: productId }, data: { variantGroupId: gid } });
    };

    let updated = 0;
    const cleanUpdates = (Array.isArray(updates) ? updates : []).filter(u => u && u.productId && Number.isFinite(Number(u.price)));
    for (let i = 0; i < cleanUpdates.length; i += 200) {
      const chunk = cleanUpdates.slice(i, i + 200);
      const existing = await prisma.productPrice.findMany({
        where: { priceTypeId, productId: { in: chunk.map(u => u.productId) } },
      });
      const oldByProduct = new Map(existing.map(e => [e.productId, e.price]));
      await prisma.$transaction(async (tx) => {
        for (const u of chunk) {
          await tx.productPrice.upsert({
            where: { productId_priceTypeId: { productId: u.productId, priceTypeId } },
            create: { productId: u.productId, priceTypeId, price: Number(u.price) },
            update: { price: Number(u.price) },
          });
          await tx.priceHistory.create({
            data: {
              productId: u.productId, priceTypeId,
              oldPrice: oldByProduct.get(u.productId) ?? 0,
              newPrice: Number(u.price),
              userId: user?.id,
              source: 'import-xls',
            },
          });
          updated++;
        }
      });
      for (const u of chunk) {
        if ((u as any).variantGroupName) await attachToVariantGroup(u.productId, (u as any).variantGroupName);
      }
    }

    let created = 0;
    const errors: string[] = [];
    for (const c of cleanCreates) {
      try {
        const name = String(c.name).trim().slice(0, 500);
        const article = await generateUniqueArticle();
        const product = await prisma.product.create({
          data: {
            article,
            source: 'system',
            name,
            sku: c.article ? String(c.article).trim().slice(0, 100) : null,
            kind: 'product',
            categoryId: categoryNode!.id,
            category: categoryPath,
            unit: 'шт',
          },
        });
        await prisma.productPrice.create({ data: { productId: product.id, priceTypeId, price: Number(c.price) } });
        await prisma.priceHistory.create({
          data: { productId: product.id, priceTypeId, oldPrice: 0, newPrice: Number(c.price), userId: user?.id, source: 'import-xls' },
        });
        if ((c as any).variantGroupName) await attachToVariantGroup(product.id, (c as any).variantGroupName);
        created++;
      } catch (err: any) {
        if (err.code === 'P2002') errors.push(`${String(c.name).slice(0, 60)}: артикул уже занят`);
        else errors.push(`${String(c.name).slice(0, 60)}: ${err.message}`);
      }
    }
    res.json({ updated, created, errors });
  } catch (err: any) {
    console.error('[products:import-xls:apply]', err);
    res.status(500).json({ error: err.message });
  }
});

export default router;
