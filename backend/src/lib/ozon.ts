import { prisma } from './prisma.js';
import fs from 'fs';
import path from 'path';
import { shopDirFor, shopUrlPrefix } from './shop-dir.js';
import { generateUniqueArticle } from './article.js';

const OZON_API = 'https://api-seller.ozon.ru';

// Аналог ozonApi, но возвращает сырые байты ответа — для PDF-наклеек OZON
export async function ozonApiRaw(path: string, method: string, body?: any): Promise<Buffer> {
  const s = await prisma.ozonSellerSettings.findUnique({ where: { id: 1 } });
  if (!s?.clientId || !s.apiKey) throw new Error('OZON не подключен');
  const r = await fetch(`${OZON_API}${path}`, {
    method,
    headers: { 'Client-Id': s.clientId, 'Api-Key': s.apiKey, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    // Жёсткий таймаут: fetch без сигнала может висеть бесконечно при обрыве
    // соединения — задача воркера замирает без единой строки в логе
    // (инцидент 28.12.2026: списания по заказам не выполнялись ~2 суток).
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    throw new Error(`OZON API ${r.status}: ${t.slice(0, 200)}`);
  }
  return Buffer.from(await r.arrayBuffer());
}

/**
 * Полный ответ OZON API без исключений: статус, content-type, тело (Buffer + текст).
 * path может быть абсолютным URL (для скачивания file_url из заданий package-label).
 * Ошибки API не бросаются — разбор на вызывающей стороне.
 */
export async function ozonApiRawFull(path: string, method: string, body?: any): Promise<{ status: number; contentType: string; buffer: Buffer; text: string }> {
  const s = await prisma.ozonSellerSettings.findUnique({ where: { id: 1 } });
  if (!s?.clientId || !s.apiKey) throw new Error('OZON не подключен');
  const url = path.startsWith('http') ? path : `${OZON_API}${path}`;
  const r = await fetch(url, {
    method,
    headers: { 'Client-Id': s.clientId, 'Api-Key': s.apiKey, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  const buffer = Buffer.from(await r.arrayBuffer());
  return { status: r.status, contentType: r.headers.get('content-type') || '', buffer, text: buffer.toString('utf8') };
}

// JSON-ответ OZON API; при ошибке — понятное сообщение из поля error
export async function ozonApiJson(path: string, method: string, body?: any): Promise<any> {
  const r = await ozonApiRawFull(path, method, body);
  if (r.status >= 400) {
    let msg = `OZON API ${r.status}`;
    try {
      const j = JSON.parse(r.text);
      msg = j?.error?.message || j?.error?.error || j?.message || msg;
    } catch { /* не JSON */ }
    throw new Error(msg);
  }
  return JSON.parse(r.text);
}
// Публичный адрес CRM — картинки товаров отдаются по нему, OZON заберёт их при импорте
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || 'https://welans.cc').replace(/\/$/, '');
const UPLOAD_ROOT = process.env.UPLOAD_ROOT || '/app/uploads';

export interface OzonCredentials {
  clientId: string;
  apiKey: string;
}

/** Настройки подключения OZON Seller */
export async function getOzonSettings() {
  const settings = await prisma.ozonSellerSettings.findUnique({ where: { id: 1 } });
  if (!settings?.clientId || !settings?.apiKey) return null;
  return settings;
}

/** Базовый вызов OZON Seller API (авторизация: Client-Id + Api-Key) */
async function ozonApi<T = any>(method: string, path: string, body: any, creds?: OzonCredentials): Promise<T> {
  const settings = creds || await getOzonSettings();
  if (!settings) throw new Error('OZON Seller не подключён: укажите Client-Id и API-ключ в настройках интеграции');
  const res = await fetch(`${OZON_API}${path}`, {
    method,
    headers: {
      'Client-Id': settings.clientId,
      'Api-Key': settings.apiKey,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    // Жёсткий таймаут: fetch без сигнала может висеть бесконечно при обрыве
    // соединения — задача воркера замирает без единой строки в логе
    // (инцидент 28.12.2026: списания по заказам не выполнялись ~2 суток).
    signal: AbortSignal.timeout(60_000),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.message || data?.error?.message || `HTTP ${res.status}`;
    throw new Error(`OZON: ${msg}`);
  }
  return data as T;
}

/** Проверка подключения: запрос списка товаров (1 шт.). Метод /v2/product/info/list удалён из API — используем /v3/product/list */
export async function testOzonConnection(creds?: OzonCredentials): Promise<{ ok: boolean; total?: number; error?: string }> {
  try {
    const data = await ozonApi('POST', '/v3/product/list', { filter: { visibility: 'ALL' }, limit: 1 }, creds);
    return { ok: true, total: data?.result?.total_items ?? data?.result?.total ?? undefined };
  } catch (e: any) {
    return { ok: false, error: e.message };
  }
}

/**
 * Атрибуты карточки CRM для передачи в OZON.
 * Бренд и ТН ВЭД — справочные атрибуты: без dictionary_value_id OZON игнорирует значение,
 * поэтому значение ищется в справочнике (/v1/description-category/attribute/values).
 * Автозаполняемые обязательные: «Название модели» = артикул, «Нужен код маркировки» = нет.
 */
async function buildOzonAttributes(product: { brand?: string | null; tnved?: string | null; article?: string | null; name?: string; description?: string | null; tags?: string[] | null }, typeId: number, descriptionCategoryId: number): Promise<any[]> {
  const attrs: any[] = [];
  const brand = product.brand?.trim();
  if (brand) {
    const brandAttrId = (await findOzonAttributeIdByName(descriptionCategoryId, typeId, 'бренд')) ?? 85;
    const dv = await findOzonDictionaryValueId(brandAttrId, descriptionCategoryId, typeId, brand);
    attrs.push({ id: brandAttrId, values: [{ value: brand, ...(dv ? { dictionary_value_id: dv } : {}) }] });
  }
  const tn = product.tnved?.trim();
  if (tn) {
    const tnAttrId = await findOzonAttributeIdByName(descriptionCategoryId, typeId, 'тн вэд');
    if (tnAttrId) {
      const code = tn.split(/\s+/)[0];
      const dv = await findOzonDictionaryValueId(tnAttrId, descriptionCategoryId, typeId, code);
      attrs.push({ id: tnAttrId, values: [{ value: code, ...(dv ? { dictionary_value_id: dv } : {}) }] });
    }
  }
  // «Название модели (для объединения в одну карточку)» = название карточки CRM
  const modelName = product.name?.trim();
  if (modelName) {
    const modelAttrId = await findOzonAttributeIdByName(descriptionCategoryId, typeId, 'название модели');
    if (modelAttrId) attrs.push({ id: modelAttrId, values: [{ value: modelName }] });
  }
  // Аннотация OZON = описание карточки CRM (атрибут «Описание», системный id 4191)
  const desc = product.description?.trim();
  if (desc) {
    const descAttrId = (await findOzonAttributeIdByName(descriptionCategoryId, typeId, 'описание')) ?? 4191;
    attrs.push({ id: descAttrId, values: [{ value: desc }] });
  }
  // Хештеги OZON = теги карточки CRM (#тег через пробел; внутри тега пробелов быть не должно — заменяем на _)
  const tagList = (product.tags || []).map((t) => String(t).trim()).filter(Boolean);
  if (tagList.length) {
    const hashAttrId = await findOzonAttributeIdByName(descriptionCategoryId, typeId, 'хештег');
    if (hashAttrId) {
      const hashStr = tagList.map((t) => {
        const clean = t.replace(/\s+/g, '_');
        return clean.startsWith('#') ? clean : `#${clean}`;
      }).join(' ');
      attrs.push({ id: hashAttrId, values: [{ value: hashStr }] });
    }
  }
  // Обязательный булев «Нужен код маркировки» → по умолчанию «нет»
  const markingAttrId = await findOzonAttributeIdByName(descriptionCategoryId, typeId, 'код маркировки');
  if (markingAttrId) attrs.push({ id: markingAttrId, values: [{ value: 'false' }] });
  // Обязательный «Тип» — значение подбираем по названию категории OZON (словарь небольшой, листаем целиком)
  const typeAttrId = await findOzonAttributeIdByName(descriptionCategoryId, typeId, 'тип');
  if (typeAttrId) {
    const catName = (await resolveOzonCategoryName(descriptionCategoryId)) || product.name || '';
    const words = catName.toLowerCase().replace(/[^a-zа-яё0-9\s]/gi, ' ').split(/\s+/).filter((w) => w.length >= 4);
    if (words.length) {
      const vals: { id: number; value: string }[] = [];
      let lastId = 0;
      for (let page = 0; page < 10; page++) {
        const body: any = { attribute_id: typeAttrId, description_category_id: descriptionCategoryId, type_id: typeId, language: 'RU', limit: 200 };
        if (lastId) body.last_value_id = lastId;
        const data = await ozonApi('POST', '/v1/description-category/attribute/values', body);
        const batch = data?.result || [];
        if (!batch.length) break;
        vals.push(...batch.map((v: any) => ({ id: Number(v.id), value: String(v.value) })));
        const next = Number(batch[batch.length - 1]?.id ?? 0);
        if (!next || next === lastId) break;
        lastId = next;
      }
      let best: { id: number; value: string; score: number } | null = null;
      for (const v of vals) {
        const vw = v.value.toLowerCase().replace(/[^a-zа-яё0-9\s]/gi, ' ').split(/\s+/);
        const score = words.filter((w) => vw.some((x) => x.startsWith(w.slice(0, 5)) || w.startsWith(x.slice(0, 5)))).length;
        if (score > 0 && (!best || score > best.score)) best = { ...v, score };
      }
      if (best) attrs.push({ id: typeAttrId, values: [{ value: best.value, dictionary_value_id: best.id }] });
    }
  }
  return attrs;
}

/** Найти в дереве OZON родительскую description_category_id для листового type_id */
async function resolveOzonDescriptionCategoryId(typeId: number): Promise<number | null> {
  try {
    const tree = await fetchOzonCategoryTree();
    const walk = (nodes: any[], parentDescId: number | null): number | null => {
      for (const n of nodes) {
        const descId = n.description_category_id ?? parentDescId;
        if (n.type_id === typeId) return parentDescId;
        if (n.children?.length) {
          const f = walk(n.children, n.description_category_id != null ? n.description_category_id : parentDescId);
          if (f) return f;
        }
      }
      return null;
    };
    return walk(tree, null);
  } catch {
    return null;
  }
}

/** Создать товары в OZON (актуальный метод /v3/product/import; /v1 и /v2 удалены из API).
 *  Важно: OZON требует ОБА идентификатора — type_id (листовой тип) и description_category_id (родительская группа типа). */
export async function ozonImportProducts(items: { offer_id: string; name: string; typeId: number; descriptionCategoryId: number; barcode?: string; price?: number; quantity?: number; images?: string[]; weight?: number | null; width?: number | null; height?: number | null; depth?: number | null; brand?: string | null; attributes?: any[] }[]): Promise<number> {
  const data = await ozonApi('POST', '/v3/product/import', {
    items: items.map((it) => ({
      offer_id: it.offer_id,
      name: it.name,
      type_id: it.typeId,
      description_category_id: it.descriptionCategoryId,
      barcode: it.barcode || undefined,
      price: it.price != null ? String(it.price) : undefined,
      quantity: it.quantity != null ? String(it.quantity) : undefined,
      images: it.images?.length ? it.images : undefined,
      // характеристики из карточки CRM: вес в граммах, габариты в миллиметрах (как в OZON)
      weight: it.weight ? String(Math.round(it.weight)) : undefined,
      weight_unit: it.weight ? 'g' : undefined,
      width: it.width ? String(Math.round(it.width)) : undefined,
      height: it.height ? String(Math.round(it.height)) : undefined,
      depth: it.depth ? String(Math.round(it.depth)) : undefined,
      dimension_unit: (it.width || it.height || it.depth) ? 'mm' : undefined,
      // атрибуты (бренд, ТН ВЭД) — с dictionary_value_id для справочных
      attributes: it.attributes ?? [],
      currency_code: 'RUB',
      vat: '0',
    })),
  });
  return data?.result?.task_id ?? 0;
}

/** Результат задачи импорта: ошибки по товарам, если есть */
export async function ozonImportTaskResult(taskId: number): Promise<string[]> {
  try {
    const data = await ozonApi('POST', '/v1/product/import/info', { task_id: taskId });
    const items = data?.result?.items || [];
    return items
      .filter((it: any) => it.errors && it.errors.length)
      .map((it: any) => `${it.offer_id}: ${it.errors.map((e: any) => e.message).join('; ')}`);
  } catch {
    return [];
  }
}

/**
 * Дождаться завершения задачи импорта (до ~60 c) и вернуть статус + ошибки по конкретному offer_id.
 * Импорт в OZON асинхронный: сразу после вызова статус может быть pending без ошибок.
 */
export async function waitOzonImportTask(taskId: number, offerId: string): Promise<{ status: string; errors: string[] }> {
  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    try {
      const data = await ozonApi('POST', '/v1/product/import/info', { task_id: taskId });
      const items = data?.result?.items || [];
      const own = items.filter((it: any) => it.offer_id === offerId);
      if (!own.length) continue;
      if (own.every((it: any) => it.status && it.status !== 'pending')) {
        return {
          status: own[0].status,
          errors: own
            .filter((it: any) => it.errors && it.errors.length)
            .map((it: any) => `${it.offer_id}: ${it.errors.map((e: any) => e.message).join('; ')}`),
        };
      }
    } catch {
      /* задача ещё не готова — повторяем */
    }
  }
  return { status: 'timeout', errors: [] };
}

/** Обновить цены существующих товаров */
export async function ozonUpdatePrices(items: { product_id: number; price: number }[]): Promise<void> {
  await ozonApi('POST', '/v1/product/import/prices', {
    prices: items.map((it) => ({ product_id: it.product_id, price: String(it.price), old_price: '', premium_price: '', currency_code: 'RUB' })),
  });
}

let warehousesCache: { at: number; ids: number[] } | null = null;

/** Список складов продавца (кэш 1 ч); остатки в OZON обязательно привязаны к складу */
export async function getOzonWarehouseIds(): Promise<number[]> {
  if (warehousesCache && Date.now() - warehousesCache.at < 60 * 60 * 1000) return warehousesCache.ids;
  const data = await ozonApi('POST', '/v2/warehouse/list', {});
  const ids = (data?.warehouses || []).map((w: any) => Number(w.warehouse_id));
  warehousesCache = { at: Date.now(), ids };
  return ids;
}

/** Обновить остатки существующих товаров (на первом складе продавца) */
export async function ozonUpdateStocks(items: { product_id: number; stock: number }[], warehouseId: number): Promise<void> {
  await ozonApi('POST', '/v2/products/stocks', {
    stocks: items.map((it) => ({ product_id: it.product_id, stock: it.stock, warehouse_id: warehouseId })),
  });
}

/**
 * Остатки товаров из кабинета OZON: offer_id → суммарный остаток (present) по всем складам продавца.
 * Чтение через /v4/product/info/stocks (постранично по cursor).
 * Используется, когда в настройках плагина источник остатков — «С OZON».
 */
export async function fetchOzonStocks(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  let cursor = '';
  for (let page = 0; page < 200; page++) {
    const data = await ozonApi('POST', '/v4/product/info/stocks', {
      filter: { visibility: 'ALL' },
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    const items = data?.items || data?.result?.items || [];
    if (!items.length) break;
    for (const it of items) {
      const offerId = String(it.offer_id ?? '');
      if (!offerId) continue;
      const stock = (it.stocks || []).reduce((sum: number, w: any) => sum + (Number(w.present) || 0), 0);
      map.set(offerId, (map.get(offerId) || 0) + stock);
    }
    const next = String(data?.cursor ?? '');
    if (!next || next === cursor) break;
    cursor = next;
  }
  return map;
}

/**
 * Цены товаров из кабинета OZON: offer_id → текущая цена продажи.
 * Чтение через /v5/product/info/prices (постранично по cursor).
 * Используется в режиме цен «С Озона».
 */
export async function fetchOzonPrices(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  let cursor = '';
  for (let page = 0; page < 200; page++) {
    const data = await ozonApi('POST', '/v5/product/info/prices', {
      filter: { visibility: 'ALL' },
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    const items = data?.items || [];
    if (!items.length) break;
    for (const it of items) {
      const offerId = String(it.offer_id ?? '');
      const price = Number(it?.price?.price) || 0;
      if (offerId && price > 0) map.set(offerId, price);
    }
    const next = String(data?.cursor ?? '');
    if (!next || next === cursor) break;
    cursor = next;
  }
  return map;
}

/**
 * Записать остаток из кабинета OZON в складской учёт CRM (склад задаётся вызовом).
 * Баланс обновляется как корректировка (абсолютное значение) с движением «Синхронизация OZON»;
 * если остаток не изменился — записей не создаётся.
 */
async function applyOzonStockToWarehouse(productId: string, quantity: number, warehouseId: string): Promise<boolean> {
  const qty = Math.max(0, Math.round(quantity));
  const balance = await prisma.stockBalance.findUnique({
    where: { productId_warehouseId: { productId, warehouseId } },
  });
  if (balance && Math.round(balance.quantity) === qty) return false;
  await prisma.$transaction(async (tx) => {
    await tx.stockMovement.create({
      data: { productId, warehouseId, type: 'adjust', quantity: qty, comment: 'Синхронизация OZON' },
    });
    await tx.stockBalance.upsert({
      where: { productId_warehouseId: { productId, warehouseId } },
      create: { productId, warehouseId, quantity: qty },
      update: { quantity: qty },
    });
  });
  return true;
}

/**
 * Записать цену товара в вид цен с записью в историю (аналог ручного изменения цены).
 * Возвращает true, если цена реально изменилась.
 */
export async function writeProductPrice(productId: string, priceTypeId: string, price: number): Promise<boolean> {
  const existing = await prisma.productPrice.findUnique({
    where: { productId_priceTypeId: { productId, priceTypeId } },
  });
  if (existing && Math.abs(existing.price - price) < 0.005) return false;
  await prisma.productPrice.upsert({
    where: { productId_priceTypeId: { productId, priceTypeId } },
    create: { productId, priceTypeId, price },
    update: { price },
  });
  await prisma.priceHistory.create({
    data: { productId, priceTypeId, oldPrice: existing?.price ?? 0, newPrice: price },
  });
  return true;
}

/**
 * Список отправлений (заказов) из кабинета OZON за последние `days` дней.
 * Чтение через актуальный v4 API (v3 объявлен obsolete) — статусы и
 * состав товаров приходят в одном ответе, пагинация по cursor.
 */
export async function fetchOzonPostings(days = 30): Promise<any[]> {
  const settings = await getOzonSettings();
  if (!settings) throw new Error('OZON Seller не подключён: укажите Client-Id и API-ключ в настройках интеграции');
  const postings: any[] = [];
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const to = new Date().toISOString();
  let cursor = '';
  for (let page = 0; page < 50; page++) {
    const data = await ozonApi('POST', '/v4/posting/fbs/list', {
      dir: 'DESC',
      filter: { since, to },
      limit: 50,
      ...(cursor ? { cursor } : {}),
    });
    const batch = data?.postings || [];
    if (!batch.length) break;
    postings.push(...batch);
    if (!data?.has_next || !data?.cursor || data.cursor === cursor) break;
    cursor = data.cursor;
  }
  return postings;
}

/** Итог одной синхронизационной задачи (цены/остатки) */
export interface OzonJobSummary {
  updated: number;
  skipped: number;
  failed: number;
  errors: string[];
}

/** Сохранить результат задачи в настройках плагина (время и JSON-итог с типом задачи) */
async function saveOzonJobResult(kind: 'products' | 'prices' | 'stocks', summary: unknown): Promise<void> {
  await prisma.ozonSellerSettings.update({
    where: { id: 1 },
    data: { lastSyncAt: new Date(), lastSyncResult: JSON.stringify({ kind, ...(summary as object) }) },
  }).catch(() => {});
}

/**
 * Цены «В Озон»: выгрузить цены (вид «Ozon», иначе розничный) по товарам, привязанным к кабинету.
 */
export async function syncPricesToOzon(): Promise<OzonJobSummary> {
  const settings = await getOzonSettings();
  if (!settings) throw new Error('OZON Seller не подключён: укажите Client-Id и API-ключ в настройках интеграции');
  const summary: OzonJobSummary = { updated: 0, skipped: 0, failed: 0, errors: [] };
  const priceType = await resolveOzonPriceType();
  if (!priceType) throw new Error('Не задан вид цен для OZON: отметьте опцию «Ozon» у вида цен либо создайте активный вид цен');
  const products = await prisma.product.findMany({
    where: { syncToOzon: true, isActive: true, kind: 'product', ozonProductId: { not: null } },
    include: { prices: true },
  });
  const items: { product_id: number; price: number }[] = [];
  for (const product of products) {
    const row = product.prices.find((p) => p.priceTypeId === priceType.id);
    if (row) items.push({ product_id: Number(product.ozonProductId), price: Math.round(row.price) });
    else summary.skipped++;
  }
  for (let i = 0; i < items.length; i += 100) {
    const chunk = items.slice(i, i + 100);
    try {
      await ozonUpdatePrices(chunk);
      summary.updated += chunk.length;
    } catch (err: any) {
      summary.failed += chunk.length;
      summary.errors.push(err.message);
    }
  }
  await saveOzonJobResult('prices', summary);
  return summary;
}

/**
 * Цены «С Озона»: прочитать цены из кабинета и записать в CRM в вид цен «Ozon» (иначе розничный).
 */
export async function syncPricesFromOzon(): Promise<OzonJobSummary> {
  const settings = await getOzonSettings();
  if (!settings) throw new Error('OZON Seller не подключён: укажите Client-Id и API-ключ в настройках интеграции');
  const summary: OzonJobSummary = { updated: 0, skipped: 0, failed: 0, errors: [] };
  const priceType = await resolveOzonPriceType();
  if (!priceType) throw new Error('Не задан вид цен для OZON: отметьте опцию «Ozon» у вида цен либо создайте активный вид цен');
  const prices = await fetchOzonPrices();
  const products = await prisma.product.findMany({
    where: { syncToOzon: true, isActive: true, kind: 'product' },
    include: { prices: true },
  });
  for (const product of products) {
    const offerId = product.article || product.sku || product.id;
    const price = prices.get(offerId);
    if (!price) { summary.skipped++; continue; }
    try {
      if (await writeProductPrice(product.id, priceType.id, price)) summary.updated++;
      else summary.skipped++;
    } catch (err: any) {
      summary.failed++;
      summary.errors.push(`${offerId}: ${err.message}`);
    }
  }
  await saveOzonJobResult('prices', summary);
  return summary;
}

/**
 * Остатки «В Озон»: выгрузить суммарные остатки складского учёта на первый склад продавца.
 */
export async function syncStocksToOzon(): Promise<OzonJobSummary> {
  const settings = await getOzonSettings();
  if (!settings) throw new Error('OZON Seller не подключён: укажите Client-Id и API-ключ в настройках интеграции');
  const summary: OzonJobSummary = { updated: 0, skipped: 0, failed: 0, errors: [] };
  const warehouseId = (await getOzonWarehouseIds())[0];
  if (!warehouseId) throw new Error('В кабинете OZON нет складов — создайте склад, чтобы выгружать остатки');
  const products = await prisma.product.findMany({
    where: { syncToOzon: true, isActive: true, kind: 'product', ozonProductId: { not: null } },
    include: { stocks: true },
  });
  // Активные резервы кабинета вычитаем из выгружаемого остатка (см. fetchOzonActiveReservations).
  // Ошибка чтения резервов не должна ронять всю выгрузку: пишем предупреждение и
  // выгружаем остаток как есть (прежнее поведение).
  const reservedMap = await fetchOzonActiveReservations().catch((e: any) => {
    summary.errors.push(`резервы OZON не учтены: ${e.message}`);
    return new Map<string, number>();
  });
  const items: { product_id: number; stock: number }[] = [];
  let reservedTotal = 0;
  for (const product of products) {
    const quantity = product.stocks.reduce((sum: number, s: any) => sum + (Number(s.quantity) || 0), 0);
    const reserved = reservedMap.get(Number(product.ozonProductId)) || 0;
    if (reserved > 0) reservedTotal += reserved;
    items.push({ product_id: Number(product.ozonProductId), stock: Math.max(0, Math.round(quantity) - reserved) });
  }
  for (let i = 0; i < items.length; i += 100) {
    const chunk = items.slice(i, i + 100);
    try {
      await ozonUpdateStocks(chunk, warehouseId);
      summary.updated += chunk.length;
    } catch (err: any) {
      summary.failed += chunk.length;
      summary.errors.push(err.message);
    }
  }
  await saveOzonJobResult('stocks', { ...summary, reserved: reservedTotal });
  return summary;
}

/**
 * Активные резервы OZON: offer_id → суммарное количество в отправлениях, которые
 * ещё не переданы в доставку (awaiting_packaging / awaiting_deliver). CRM списывает
 * заказ только на delivering/delivered, поэтому пока отправление в резерве, в
 * кабинет нужно выгружать остаток МИНУС резерв — иначе на OZON доступно на
 * зарезервированное количество больше, чем есть физически (риск перепродажи,
 * расхождения «OZON = CRM + 1» при сверке 28.12.2026).
 */
/**
 * Карта offer_id → product_id кабинета OZON (по листингу товаров, постранично).
 * Нужна, потому что offer_id в кабинете не всегда совпадает с article/sku в CRM
 * (переименования, старые карточки) — по 130 таким карточкам sk-knife матчинг
 * по артикулу молча не срабатывал: резервы не вычитались, заказы не списывались.
 */
export async function fetchOzonOfferIdToProductId(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  let cursor = '';
  for (let page = 0; page < 200; page++) {
    const data = await ozonApi('POST', '/v3/product/list', {
      filter: { visibility: 'ALL' },
      limit: 100,
      ...(cursor ? { last_cursor: cursor } : {}),
    });
    const items = data?.result?.items || data?.items || [];
    if (!items.length) break;
    for (const it of items) {
      const offerId = String(it.offer_id ?? '');
      const productId = Number(it.product_id);
      if (offerId && productId) map.set(offerId, productId);
    }
    const next = data?.result?.cursor ?? data?.cursor ?? '';
    if (!next || next === cursor) break;
    cursor = next;
  }
  return map;
}

/**
 * Активные резервы OZON: product_id кабинета → суммарное количество в отправлениях,
 * которые ещё не переданы в доставку (awaiting_packaging / awaiting_deliver). CRM списывает
 * заказ только на delivering/delivered, поэтому пока отправление в резерве, в
 * кабинет нужно выгружать остаток МИНУС резерв — иначе на OZON доступно на
 * зарезервированное количество больше, чем есть физически (риск перепродажи,
 * расхождения «OZON = CRM + 1» при сверке 28.12.2026).
 * Ключ — product_id кабинета (не offer_id): offer_id в кабинете может отличаться
 * от article/sku в CRM, тогда матчинг по артикулу молча не срабатывает.
 */
export async function fetchOzonActiveReservations(): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  const [postings, offerMap] = await Promise.all([fetchOzonPostings(14), fetchOzonOfferIdToProductId()]);
  for (const p of postings) {
    const status = String(p.status ?? '');
    if (status !== 'awaiting_packaging' && status !== 'awaiting_deliver') continue;
    for (const it of p.products || []) {
      const offerId = String(it.offer_id ?? '');
      const productId = offerId ? offerMap.get(offerId) : undefined;
      if (!productId) continue;
      const qty = Math.max(1, Math.round(Number(it.quantity) || 1));
      map.set(productId, (map.get(productId) || 0) + qty);
    }
  }
  return map;
}

/**
 * Остатки «С Озона»: прочитать остатки из кабинета и записать в складской учёт CRM
 * (выбранный в настройках активный склад, иначе первый активный).
 */
export async function syncStocksFromOzon(): Promise<OzonJobSummary> {
  const settings = await getOzonSettings();
  if (!settings) throw new Error('OZON Seller не подключён: укажите Client-Id и API-ключ в настройках интеграции');
  const summary: OzonJobSummary = { updated: 0, skipped: 0, failed: 0, errors: [] };
  const ozonStocks = await fetchOzonStocks();
  const warehouse = (await prisma.warehouse.findFirst({ where: { id: settings.stockWarehouseId || '', isActive: true } }))
    ?? (await prisma.warehouse.findFirst({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }));
  if (!warehouse) throw new Error('В CRM нет активного склада — создайте склад, чтобы сохранять остатки из OZON');
  const products = await prisma.product.findMany({
    where: { syncToOzon: true, isActive: true, kind: 'product' },
  });
  for (const product of products) {
    const offerId = product.article || product.sku || product.id;
    try {
      if (await applyOzonStockToWarehouse(product.id, ozonStocks.get(offerId) ?? 0, warehouse.id)) summary.updated++;
      else summary.skipped++;
    } catch (err: any) {
      summary.failed++;
      summary.errors.push(`${offerId}: ${err.message}`);
    }
  }
  await saveOzonJobResult('stocks', summary);
  return summary;
}

/**
 * Полная синхронизация по настройкам режимов: товары, цены и остатки —
 * каждый блок в своём направлении («В Озон» / «С Озона»). Используется ручной кнопкой.
 */
export async function runOzonFullSync(userId?: string): Promise<{
  products?: unknown; prices?: unknown; stocks?: unknown;
}> {
  const settings = await getOzonSettings();
  if (!settings) throw new Error('OZON Seller не подключён: укажите Client-Id и API-ключ в настройках интеграции');
  const result: { products?: unknown; prices?: unknown; stocks?: unknown } = {};
  try {
    result.products = settings.productsMode === 'from_ozon' ? await importOzonProducts(userId) : await syncProductsToOzon();
  } catch (err: any) {
    result.products = { error: err.message };
  }
  try {
    result.prices = settings.pricesMode === 'from_ozon' ? await syncPricesFromOzon() : await syncPricesToOzon();
  } catch (err: any) {
    result.prices = { error: err.message };
  }
  try {
    result.stocks = settings.stocksMode === 'from_ozon' ? await syncStocksFromOzon() : await syncStocksToOzon();
  } catch (err: any) {
    result.stocks = { error: err.message };
  }
  return result;
}

let categoryTreeCache: { at: number; tree: any[] } | null = null;

/** Дерево категорий OZON (кэш 24 ч) — для выбора категории по умолчанию в настройках плагина */
export async function fetchOzonCategoryTree(): Promise<any[]> {
  if (categoryTreeCache && Date.now() - categoryTreeCache.at < 24 * 60 * 60 * 1000) return categoryTreeCache.tree;
  const data = await ozonApi('POST', '/v1/description-category/tree', { category_id: 0, language: 'RU' });
  const tree = data?.result || [];
  categoryTreeCache = { at: Date.now(), tree };
  return tree;
}

/** Найти АКТИВНЫЙ товар в OZON по offer_id (архивные не подходят — их нельзя обновить) */
export async function ozonFindProductId(offerId: string): Promise<number | null> {
  try {
    const data = await ozonApi('POST', '/v3/product/list', {
      filter: { offer_id: [offerId] },
      limit: 1,
    });
    const items = data?.result?.items || [];
    if (!items.length) return null;
    // фильтр visibility в /v3/product/list игнорируется — проверяем флаг напрямую
    const info = await ozonApi('POST', '/v3/product/info/list', { offer_id: [offerId], limit: 1 });
    const it = (info?.items || [])[0];
    if (it?.is_archived) return null;
    return items[0].product_id ?? null;
  } catch {
    return null;
  }
}

export interface OzonSyncSummary {
  created: number;
  updated: number;
  failed: number;
  errors: string[];
}

/** Розничный вид цен: флаг for_vk → retail/«розничный» → «(фз)» (прайс для физлиц) → первый активный */
export async function resolveRetailType(): Promise<{ id: string } | null> {
  const flaggedVkRows = await prisma.$queryRawUnsafe(`SELECT id FROM price_types WHERE for_vk = true AND is_active = true LIMIT 1`) as any[];
  if (flaggedVkRows[0]?.id) return { id: flaggedVkRows[0].id };
  const named = await prisma.priceType.findFirst({
    where: { isActive: true, OR: [{ name: { contains: 'retail', mode: 'insensitive' } }, { name: { contains: 'розничн', mode: 'insensitive' } }, { name: { contains: '(фз)', mode: 'insensitive' } }] },
    orderBy: { sortOrder: 'asc' },
  });
  if (named) return { id: named.id };
  const any = await prisma.priceType.findFirst({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } });
  return any ? { id: any.id } : null;
}

/**
 * Вид цен для выгрузки в OZON: АКТИВНЫЙ вид цен с опцией «Ozon» (price_types.for_ozon) —
 * задаётся в карточке вида цен (Склад → Виды цен). Если опция не включена ни для одного
 * вида цен — обычная розничная логика (как для ВК и импорта).
 */
export async function resolveOzonPriceType(): Promise<{ id: string } | null> {
  try {
    const ozonType = await prisma.priceType.findFirst({ where: { forOzon: true, isActive: true } });
    if (ozonType) return { id: ozonType.id };
  } catch {
    // колонка for_ozon ещё не применена (миграция) — работаем по прежней схеме
  }
  return resolveRetailType();
}

/** ID товаров из OZON (product_id + offer_id) через /v3/product/list */
export async function fetchOzonProductIds(): Promise<{ productId: number; offerId: string }[]> {
  const out: { productId: number; offerId: string }[] = [];
  let lastId = '';
  for (let page = 0; page < 50; page++) {
    const data = await ozonApi('POST', '/v3/product/list', {
      filter: { visibility: 'ALL' },
      limit: 100,
      last_id: lastId || undefined,
    });
    const items = data?.result?.items || [];
    for (const it of items) out.push({ productId: Number(it.product_id), offerId: String(it.offer_id ?? '') });
    const next = data?.result?.last_id;
    if (!items.length || !next || next === lastId) break;
    lastId = next;
  }
  return out;
}

/**
 * Полная информация о товарах (/v3/product/info/list): название, цены, штрихкоды, архивность, SKU.
 * ВАЖНО по документации: offer_id / product_id / sku передаются на ВЕРХНЕМ уровне тела запроса.
 */
export async function fetchOzonProductInfos(productIds: number[]): Promise<any[]> {
  const all: any[] = [];
  for (let i = 0; i < productIds.length; i += 100) {
    const chunk = productIds.slice(i, i + 100);
    const data = await ozonApi('POST', '/v3/product/info/list', { product_id: chunk, limit: 100 });
    all.push(...(data?.items || []));
  }
  return all;
}

/** Характеристики товаров: вес (г), габариты (мм), штрихкод (/v4/product/info/attributes) */
export async function fetchOzonAttributes(offerIds: string[]): Promise<Map<string, any>> {
  const map = new Map<string, any>();
  for (let i = 0; i < offerIds.length; i += 100) {
    const chunk = offerIds.slice(i, i + 100);
    const data = await ozonApi('POST', '/v4/product/info/attributes', { filter: { offer_id: chunk }, limit: 100 });
    for (const it of data?.result || []) map.set(String(it.offer_id), it);
  }
  return map;
}

const catAttrCache = new Map<string, { at: number; promise: Promise<Map<number, string>> }>();

/** Атрибуты категории OZON: id → название (для поиска Бренд/ТН ВЭД/Хештеги по имени).
 *  Пустой результат не кэшируем навсегда — повторяем при следующем запросе. */
function fetchOzonCategoryAttributes(descriptionCategoryId: number, typeId: number): Promise<Map<number, string>> {
  const key = `${descriptionCategoryId}:${typeId}`;
  const cached = catAttrCache.get(key);
  if (cached && Date.now() - cached.at < 60 * 60 * 1000) return cached.promise;
  // definite assignment: IIFE ссылается на promise после первого await — в рантайме присвоен уже выполнился
  let promise!: Promise<Map<number, string>>;
  promise = (async () => {
    const map = new Map<number, string>();
    try {
      const data = await ozonApi('POST', '/v1/description-category/attribute', { description_category_id: descriptionCategoryId, type_id: typeId, language: 'RU' });
      for (const a of data?.result || []) map.set(Number(a.id), String(a.name ?? ''));
    } catch { /* нет доступа — определим по известным id */ }
    // резервные известные идентификаторы OZON
    if (!map.get(85)) map.set(85, 'Бренд');
    // пустой результат не кэшируем (удалим запись)
    if (map.size <= 1) catAttrCache.delete(key);
    else catAttrCache.set(key, { at: Date.now(), promise });
    return map;
  })();
  if (!catAttrCache.has(key)) catAttrCache.set(key, { at: Date.now(), promise });
  return promise;
}

/** ID атрибута категории по названию (сначала точное совпадение, затем по подстроке) */
async function findOzonAttributeIdByName(descriptionCategoryId: number, typeId: number, needle: string): Promise<number | null> {
  const map = await fetchOzonCategoryAttributes(descriptionCategoryId, typeId);
  const n = needle.toLowerCase();
  for (const [id, name] of map) {
    if (name.toLowerCase() === n) return id;
  }
  for (const [id, name] of map) {
    if (name.toLowerCase().includes(n)) return id;
  }
  return null;
}

const dictCache = new Map<string, Promise<number | null>>();

/**
 * dictionary_value_id значения справочника OZON (для бренда, ТН ВЭД и др.).
 * search_value в API не фильтрует — листаем справочник курсором last_value_id до точного совпадения.
 * Никогда не возвращает «первое попавшееся» значение — лучше отправить текст без ID, чем неверный ID.
 */
function findOzonDictionaryValueId(attributeId: number, descriptionCategoryId: number, typeId: number, search: string): Promise<number | null> {
  const key = `${attributeId}:${descriptionCategoryId}:${typeId}:${search.toLowerCase()}`;
  if (!dictCache.has(key)) {
    dictCache.set(key, (async () => {
      try {
        const target = search.toLowerCase().trim();
        let lastId = 0;
        for (let page = 0; page < 100; page++) {
          const body: any = {
            attribute_id: attributeId,
            description_category_id: descriptionCategoryId,
            type_id: typeId,
            language: 'RU',
            limit: 200,
          };
          if (lastId) body.last_value_id = lastId;
          const data = await ozonApi('POST', '/v1/description-category/attribute/values', body);
          const vals = data?.result || [];
          if (!vals.length) return null;
          // точное совпадение (для ТН ВЭД — по коду, для бренда — по названию)
          const exact = vals.find((v: any) => String(v.value).toLowerCase().trim() === target)
            || vals.find((v: any) => String(v.value).toLowerCase().startsWith(target));
          if (exact) return Number(exact.id);
          const next = Number(vals[vals.length - 1]?.id ?? 0);
          if (!next || next === lastId) return null;
          lastId = next;
        }
        return null;
      } catch {
        return null;
      }
    })());
  }
  return dictCache.get(key)!;
}

/** Извлечь значение атрибута по имени (регистронезависимо, по подстроке) */
function attrValueByName(attrs: any[], nameMap: Map<number, string>, needle: string): string | null {
  const n = needle.toLowerCase();
  for (const a of attrs || []) {
    const name = (nameMap.get(Number(a.id)) || '').toLowerCase();
    if (name.includes(n)) {
      const v = a.values?.[0]?.value;
      if (v != null && String(v).trim()) return String(v).trim();
    }
  }
  return null;
}

/** Название категории OZON по description_category_id (из кэшированного дерева) */
async function resolveOzonCategoryName(descriptionCategoryId: number): Promise<string | null> {
  try {
    const tree = await fetchOzonCategoryTree();
    const walk = (nodes: any[]): string | null => {
      for (const n of nodes) {
        if (Number(n.description_category_id) === descriptionCategoryId) return String(n.category_name ?? '') || null;
        if (n.children?.length) {
          const f = walk(n.children);
          if (f) return f;
        }
      }
      return null;
    };
    return walk(tree);
  } catch {
    return null;
  }
}

/** Аннотация (описание) товара из OZON, HTML (/v1/product/info/description) */
export async function fetchOzonDescription(productId: number): Promise<string | null> {
  try {
    const data = await ozonApi('POST', '/v1/product/info/description', { product_id: productId });
    const d = data?.result?.description;
    return d && String(d).trim() ? String(d) : null;
  } catch {
    return null;
  }
}

/**
 * Импорт каталога из OZON в CRM по документации api-seller.ozon.ru:
 * 1. /v3/product/list → список product_id + offer_id.
 * 2. /v3/product/info/list (product_id на верхнем уровне тела!) → реальные названия, цены, штрихкоды.
 * 3. /v4/product/info/attributes → вес, габариты, штрихкод.
 * 4. Товары CRM сопоставляются по артикулу/offer_id → привязка + ДОЗАПОЛНЕНИЕ пустых полей
 *    (название-заглушка → реальное, штрихкод, вес, габариты, цена).
 * 5. Товара нет в CRM → СОЗДАЁТСЯ автоматически с реальным названием и характеристиками.
 */
export async function importOzonProducts(authorId?: string): Promise<{ created: number; linked: number; skipped: number; errors: string[] }> {
  const settings = await getOzonSettings();
  if (!settings) throw new Error('OZON Seller не подключён: укажите Client-Id и API-ключ в настройках интеграции');
  const summary = { created: 0, linked: 0, skipped: 0, errors: [] as string[] };

  const ids = await fetchOzonProductIds();
  const infos = await fetchOzonProductInfos(ids.map((x) => x.productId));
  const attrs = await fetchOzonAttributes(infos.map((i) => String(i.offer_id ?? '')));

  // Розничный вид цен (цена из OZON ставится только если в CRM нет своей)
  const retailType = await resolveRetailType();

  // Категория для автосозданных товаров (создаётся один раз)
  let ozonCategory = await prisma.productCategory.findFirst({ where: { name: 'OZON Seller', parentId: null } });
  if (!ozonCategory) {
    ozonCategory = await prisma.productCategory.create({ data: { name: 'OZON Seller', isGroup: false } });
  }

  for (const info of infos) {
    try {
      const productId = Number(info.id);
      const offerId = String(info.offer_id ?? '').trim();
      if (!offerId) { summary.skipped++; continue; }

      const name = String(info.name ?? '').trim() || offerId;
      const price = parseFloat(String(info.price ?? '').replace(',', '.')) || null;
      // все картинки товара из OZON (primary_image и images — массивы массивов URL)
      const imageUrls: string[] = [
        ...(Array.isArray(info.primary_image?.[0]) ? info.primary_image[0] : [info.primary_image?.[0]].filter(Boolean)),
        ...(Array.isArray(info.images?.[0]) ? info.images[0] : [info.images?.[0]].filter(Boolean)),
      ].filter((u): u is string => typeof u === 'string' && !!u);
      const seen = new Set<string>();
      const uniqueImageUrls = imageUrls.filter((u) => (seen.has(u) ? false : (seen.add(u), true))).slice(0, 10);
      const a = attrs.get(offerId);
      const barcode = info.barcodes?.[0] || a?.barcode || null;

      // Бренд, ТН ВЭД, хештеги — атрибуты ищем по названию категории
      const attrNameMap = (a?.description_category_id && a?.type_id)
        ? await fetchOzonCategoryAttributes(Number(a.description_category_id), Number(a.type_id))
        : null;
      const brandVal = attrNameMap ? attrValueByName(a?.attributes || [], attrNameMap, 'бренд') : null;
      const tnvedVal = attrNameMap ? attrValueByName(a?.attributes || [], attrNameMap, 'тн вэд') : null;
      const hashtagsRaw = attrNameMap ? attrValueByName(a?.attributes || [], attrNameMap, 'хештег') : null;
      const hashtags = hashtagsRaw ? hashtagsRaw.split(/[\s,;#]+/).map((s) => s.trim()).filter(Boolean) : [];
      // аннотация (описание) из OZON
      const description = await fetchOzonDescription(productId);
      // категория OZON → категория CRM под группой «OZON Seller»
      let ozonCatId: string | null = null;
      if (a?.description_category_id) {
        const catName = await resolveOzonCategoryName(Number(a.description_category_id));
        if (catName) {
          let cat = await prisma.productCategory.findFirst({ where: { name: catName, parentId: ozonCategory.id } });
          if (!cat) cat = await prisma.productCategory.create({ data: { name: catName, isGroup: false, parentId: ozonCategory.id } });
          ozonCatId = cat.id;
        }
      }
      // OZON и CRM хранят одни единицы: вес в граммах, габариты в миллиметрах
      const weightKg = a?.weight ? Number(a.weight) : null;
      const widthCm = a?.width ? Number(a.width) : null;
      const heightCm = a?.height ? Number(a.height) : null;
      const depthCm = a?.depth ? Number(a.depth) : null;

      // уже привязана?
      const byOzon = await prisma.product.findFirst({ where: { ozonProductId: BigInt(productId) } });
      if (byOzon) {
        await fillFromOzon(byOzon.id, { name, placeholder: byOzon.article, barcode, weightKg, widthCm, heightCm, depthCm, price, retailTypeId: retailType?.id, brand: brandVal, tnved: tnvedVal, hashtags, description, ozonCatId });
        await prisma.product.update({ where: { id: byOzon.id }, data: { syncToOzon: true } });
        if (authorId) for (const u of uniqueImageUrls) await attachOzonImage(byOzon.id, u, authorId);
        summary.linked++;
        continue;
      }
      // сопоставление по артикулу / внутреннему артикулу
      const byArticle = await prisma.product.findFirst({
        where: { OR: [{ article: offerId }, { sku: offerId }] },
      });
      if (byArticle) {
        await prisma.product.update({ where: { id: byArticle.id }, data: { ozonProductId: BigInt(productId), syncToOzon: true } });
        await fillFromOzon(byArticle.id, { name, placeholder: byArticle.article, barcode, weightKg, widthCm, heightCm, depthCm, price, retailTypeId: retailType?.id, brand: brandVal, tnved: tnvedVal, hashtags, description, ozonCatId });
        if (authorId) for (const u of uniqueImageUrls) await attachOzonImage(byArticle.id, u, authorId);
        summary.linked++;
        continue;
      }
      // товара нет в CRM — создаём автоматически с реальным названием и характеристиками
      const product = await prisma.product.create({
        data: {
          article: offerId,
          source: 'ozon',
          name,
          kind: 'product',
          categoryId: ozonCatId || ozonCategory.id,
          barcode,
          weight: weightKg,
          width: widthCm,
          height: heightCm,
          depth: depthCm,
          brand: brandVal,
          tnved: tnvedVal,
          description: description || undefined,
          tags: hashtags.length ? hashtags : undefined,
          syncToOzon: true,
          ozonProductId: BigInt(productId),
        },
      });
      if (price != null && retailType) {
        await prisma.productPrice.create({ data: { productId: product.id, priceTypeId: retailType.id, price } }).catch(() => {});
      }
      if (authorId) for (const u of uniqueImageUrls) await attachOzonImage(product.id, u, authorId);
      summary.created++;
    } catch (err: any) {
      summary.errors.push(`${info.offer_id || info.id}: ${err.message}`);
    }
  }
  return summary;
}

/** Скачать картинку товара с CDN OZON (ir.ozone.ru доступен с сервера) и прикрепить к карточке CRM.
 *  Дубли по имени файла не прикрепляются; порядок сохраняется через sortOrder. */
export async function attachOzonImage(productId: string, url: string, authorId: string): Promise<boolean> {
  try {
    const origName = url.split('/').pop()?.split('?')[0] || '';
    if (origName) {
      const dup = await prisma.fileAttachment.findFirst({ where: { entityType: 'product', entityId: productId, filename: origName } });
      if (dup) return false;
    }
    const r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) return false;
    const mime = r.headers.get('content-type')?.split(';')[0] || '';
    if (!mime.startsWith('image/')) return false;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > 10 * 1024 * 1024) return false;
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[mime] || 'jpg';
    // Изображения товара — в папке каталога shop/<source>/<article> (см. lib/shop-dir.ts)
    const product = await prisma.product.findUnique({ where: { id: productId }, select: { article: true, source: true } });
    let article = product?.article;
    if (!article) {
      article = await generateUniqueArticle();
      await prisma.product.update({ where: { id: productId }, data: { article } });
    }
    const shopDir = shopDirFor(article, product?.source || 'system');
    if (!fs.existsSync(shopDir)) fs.mkdirSync(shopDir, { recursive: true });
    const filename = `product-${productId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
    fs.writeFileSync(path.join(shopDir, filename), buf);
    const maxSort = await prisma.productImage.aggregate({ where: { productId }, _max: { sortOrder: true } });
    const attachment = await prisma.fileAttachment.create({
      data: {
        entityType: 'product',
        entityId: productId,
        filename: origName || filename,
        originalName: origName || filename,
        mimeType: mime,
        size: buf.length,
        path: `${shopUrlPrefix(article, product?.source || 'system')}/${filename}`,
        authorId,
      },
    });
    await prisma.productImage.create({
      data: { productId, attachmentId: attachment.id, url: attachment.path, sortOrder: (maxSort._max.sortOrder ?? -1) + 1 },
    });
    return true;
  } catch {
    return false;
  }
}

/** Дозаполнение пустых полей карточки CRM данными из OZON (без перезаписи заполненных пользователем) */
async function fillFromOzon(productId: string, d: {
  name: string; placeholder: string | null; barcode: string | null;
  weightKg: number | null; widthCm: number | null; heightCm: number | null; depthCm: number | null;
  price: number | null; retailTypeId: string | null | undefined;
  brand: string | null; tnved: string | null; hashtags: string[]; description: string | null; ozonCatId: string | null;
}) {
  const p = await prisma.product.findUnique({ where: { id: productId } });
  if (!p) return;
  const data: any = {};
  // переименовываем только заглушку (название = артикул)
  if (d.placeholder && p.name === d.placeholder && d.name && d.name !== p.name) data.name = d.name;
  if (!p.barcode && d.barcode) data.barcode = d.barcode;
  if (p.weight == null && d.weightKg != null) data.weight = d.weightKg;
  if (p.width == null && d.widthCm != null) data.width = d.widthCm;
  if (p.height == null && d.heightCm != null) data.height = d.heightCm;
  if (p.depth == null && d.depthCm != null) data.depth = d.depthCm;
  if (!p.brand && d.brand) data.brand = d.brand;
  if (!p.tnved && d.tnved) data.tnved = d.tnved;
  if ((!p.description || !String(p.description).trim()) && d.description) data.description = d.description;
  if (!p.categoryId && d.ozonCatId) data.categoryId = d.ozonCatId;
  if (Object.keys(data).length) await prisma.product.update({ where: { id: productId }, data });
  // хештеги OZON → теги CRM (добавляем недостающие)
  if (d.hashtags.length) {
    const existing = new Set((p.tags as string[] | null) || []);
    const merged = [...existing];
    for (const h of d.hashtags) if (!existing.has(h)) merged.push(h);
    if (merged.length !== existing.size) await prisma.product.update({ where: { id: productId }, data: { tags: merged } }).catch(() => {});
  }
  // розничная цена из OZON — только если в CRM своей нет
  if (d.price != null && d.retailTypeId) {
    const has = await prisma.productPrice.findFirst({ where: { productId, priceTypeId: d.retailTypeId } });
    if (!has) await prisma.productPrice.create({ data: { productId, priceTypeId: d.retailTypeId, price: d.price } }).catch(() => {});
  }
}

/**
 * Выгрузить все позиции с отметкой «OZON Seller» в маркетплейс OZON.
 * Новые товары создаются через импорт каталога, существующие (по ozonProductId) обновляются (цена/остаток).
 */
export async function syncProductsToOzon(): Promise<OzonSyncSummary> {
  const settings = await getOzonSettings();
  if (!settings) throw new Error('OZON Seller не подключён: укажите Client-Id и API-ключ в настройках интеграции');
  const summary: OzonSyncSummary = { created: 0, updated: 0, failed: 0, errors: [] };

  const products = await prisma.product.findMany({
    where: { syncToOzon: true, isActive: true, kind: 'product' },
    include: {
      images: { orderBy: { sortOrder: 'asc' }, take: 10 },
      stocks: true,
      prices: true,
    },
    orderBy: { name: 'asc' },
  });

  // Пути вложений для первых картинок (relation у ProductImage к FileAttachment не объявлен)
  const attachmentIds = products.map((p) => p.images[0]?.attachmentId).filter(Boolean) as string[];
  const attachments = attachmentIds.length
    ? await prisma.fileAttachment.findMany({ where: { id: { in: attachmentIds } } })
    : [];
  const pathById = new Map(attachments.map((a) => [a.id, a.path]));

  // Вид цен для OZON: активный вид с опцией «Ozon», иначе розничный (прежнее поведение)
  const priceType = await resolveOzonPriceType();
  // Цены в карточку передаём только в режиме цен «В Озон»; в режиме «С Озона» цены читает отдельная задача
  const pricesToOzon = settings.pricesMode !== 'from_ozon';
  // Остатки при создании/обновлении карточки передаём только в режиме остатков «В Озон»;
  // в режиме «С Озона» остатки обновляет отдельная задача по своему расписанию
  const stocksToOzon = settings.stocksMode !== 'from_ozon';

  // Остатки в OZON обязательно привязаны к складу — берём первый склад продавца
  // (нужен только когда остатки выгружаются из CRM в OZON)
  const warehouseIds = stocksToOzon ? await getOzonWarehouseIds() : [];
  const warehouseId = warehouseIds[0] ?? null;
  const requireWarehouse = () => {
    if (!warehouseId) throw new Error('В кабинете OZON нет складов — создайте склад, чтобы выгружать остатки');
    return warehouseId;
  };

  // Карта категорий для наследования привязки к OZON: вид → группа → ... → корень → настройка по умолчанию
  const allCategories = await prisma.productCategory.findMany({ select: { id: true, parentId: true, ozonTypeId: true } });
  const catById = new Map(allCategories.map((c) => [c.id, c]));
  const resolveOzonTypeId = (categoryId: string | null): number | null => {
    let cur = categoryId ? catById.get(categoryId) : undefined;
    const guard = new Set<string>();
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id);
      if (cur.ozonTypeId) return cur.ozonTypeId;
      cur = cur.parentId ? catById.get(cur.parentId) : undefined;
    }
    return settings.defaultTypeId ?? null;
  };

  for (const product of products) {
    try {
      const offerId = product.article || product.sku || product.id;
      const priceRow = priceType ? product.prices.find((p) => p.priceTypeId === priceType!.id) : null;
      const price = priceRow?.price ?? null;
      const quantity = product.stocks.reduce((sum, s) => sum + s.quantity, 0);
      // публичные URL всех картинок (до 10) — OZON забирает файлы сам при импорте
      const firstImageUrl = (() => {
        const urls = (product.images || [])
          .map((im) => (im.attachmentId ? pathById.get(im.attachmentId) : undefined))
          .filter((p): p is string => !!p)
          .slice(0, 10)
          .map((p) => `${PUBLIC_BASE_URL}${p}`);
        return urls.length ? urls : undefined;
      })();

      if (product.ozonProductId) {
        // существующий товар в OZON — повторный полный импорт (картинка, бренд, габариты, штрихкод, цена),
        // т.к. отдельных методов обновления атрибутов в API нет; остаток обновляем отдельно по складу
        const typeIdUpd = resolveOzonTypeId(product.categoryId);
        const descCatIdUpd = typeIdUpd ? await resolveOzonDescriptionCategoryId(typeIdUpd) : null;
        if (typeIdUpd && descCatIdUpd) {
          const taskIdUpd = await ozonImportProducts([{
            offer_id: offerId,
            name: product.name,
            typeId: typeIdUpd,
            descriptionCategoryId: descCatIdUpd,
            barcode: product.barcode || undefined,
            price: price != null && pricesToOzon ? Math.round(price) : undefined,
            images: firstImageUrl,
            weight: product.weight,
            width: product.width,
            height: product.height,
            depth: product.depth,
            brand: product.brand,
            attributes: await buildOzonAttributes(product, typeIdUpd, descCatIdUpd),
          }]);
          if (taskIdUpd) {
            const t = await waitOzonImportTask(taskIdUpd, offerId);
            for (const w of t.errors) summary.errors.push(`⚠ ${w}`);
          }
        } else if (price != null && pricesToOzon) {
          // категория не определена — старое поведение: только цена
          await ozonUpdatePrices([{ product_id: Number(product.ozonProductId), price: Math.round(price) }]);
        }
        if (stocksToOzon) await ozonUpdateStocks([{ product_id: Number(product.ozonProductId), stock: Math.max(0, Math.round(quantity)) }], requireWarehouse());
        await prisma.product.update({ where: { id: product.id }, data: { ozonSyncedAt: new Date() } });
        summary.updated++;
        continue;
      }

      // пробуем найти уже созданный в OZON товар по offer_id (например, создан вручную)
      const existingId = await ozonFindProductId(offerId);
      if (existingId) {
        await prisma.product.update({ where: { id: product.id }, data: { ozonProductId: BigInt(existingId), ozonSyncedAt: new Date() } });
        if (price != null && pricesToOzon) await ozonUpdatePrices([{ product_id: existingId, price: Math.round(price) }]);
        if (stocksToOzon) await ozonUpdateStocks([{ product_id: existingId, stock: Math.max(0, Math.round(quantity)) }], requireWarehouse());
        summary.updated++;
        continue;
      }

      // создаём новый товар в OZON: категория из привязки категории CRM (с наследованием) либо из настроек плагина
      const typeId = resolveOzonTypeId(product.categoryId);
      if (!typeId) {
        throw new Error('Не задана категория OZON: привяжите категорию в карточке категории или задайте категорию по умолчанию в настройках плагина');
      }
      const descriptionCategoryId = await resolveOzonDescriptionCategoryId(typeId);
      if (!descriptionCategoryId) {
        throw new Error(`Не удалось определить description_category_id для категории OZON type_id=${typeId}`);
      }
      const taskId = await ozonImportProducts([{
        offer_id: offerId,
        name: product.name,
        typeId,
        descriptionCategoryId,
        barcode: product.barcode || undefined,
        price: price != null && pricesToOzon ? Math.round(price) : undefined,
        // остаток в кабинете при создании задаём только в режиме остатков «В Озон»;
        // в режиме «С Озона» количество обновляет отдельная задача по своему расписанию
        quantity: stocksToOzon ? Math.max(0, Math.round(quantity)) : undefined,
        // картинка из карточки CRM → OZON забирает её по публичному URL
        images: firstImageUrl,
        // характеристики из карточки CRM (вес, габариты, штрихкод, бренд)
        weight: product.weight,
        width: product.width,
        height: product.height,
        depth: product.depth,
        brand: product.brand,
        attributes: await buildOzonAttributes(product, typeId, descriptionCategoryId),
      }]);
      // результат импорта асинхронный: ждём завершения задачи; предупреждения (например, бренд) не считаем падением
      if (taskId) {
        const task = await waitOzonImportTask(taskId, offerId);
        if (task.status === 'failed' || task.status === 'timeout') {
          throw new Error(task.errors.join('; ') || `Импорт в OZON завершился со статусом ${task.status}`);
        }
        for (const w of task.errors) summary.errors.push(`⚠ ${w}`);
      }
      // product_id появится в OZON позже — пробуем найти сразу
      const newId = await ozonFindProductId(offerId);
      await prisma.product.update({
        where: { id: product.id },
        data: { ozonProductId: newId != null ? BigInt(newId) : null, ozonSyncedAt: new Date() },
      });
      summary.created++;
    } catch (err: any) {
      summary.failed++;
      summary.errors.push(`${product.name}: ${err.message}`);
    }
  }

  // сохраняем результат последней синхронизации
  await prisma.ozonSellerSettings.update({
    where: { id: 1 },
    data: { lastSyncAt: new Date(), lastSyncResult: JSON.stringify(summary) },
  }).catch(() => {});

  return summary;
}


/**
 * Товар CRM по offer_id отправления/остатка OZON (тот же маппинг, что при импорте: article || sku).
 */
async function findProductByOfferId(offerId: string): Promise<{ id: string } | null> {
  if (!offerId) return null;
  return prisma.product.findFirst({
    where: { OR: [{ article: offerId }, { sku: offerId }] },
    select: { id: true },
  });
}

/**
 * Списание со склада CRM по заказам OZON (FBS).
 * Кабинет OZON списывает резерв со склада продавца при переходе отправления в доставку
 * (статусы резерва — RESERVE_STATUSES в routes/ozon-plugin.ts) — здесь то же самое в складском
 * учёте CRM: первый переход отправления в delivering/delivered = outcome-движения по позициям,
 * отмена после списания = возврат (income). Дедуп по OzonPostingStock.postingNumber.
 * В режиме stocksMode 'from_ozon' не работает: там остатки целиком управляет кабинет.
 */
export async function syncOzonOrderStocks(): Promise<{ writtenOff: number; restored: number; skipped: number; notFound: number; errors: string[] }> {
  const settings = await getOzonSettings();
  if (!settings) throw new Error('OZON Seller не подключён: укажите Client-Id и API-ключ в настройках интеграции');
  const summary = { writtenOff: 0, restored: 0, skipped: 0, notFound: 0, errors: [] as string[] };
  if (settings.stocksMode === 'from_ozon') return summary;

  const warehouse = (await prisma.warehouse.findFirst({ where: { id: settings.stockWarehouseId || '', isActive: true } }))
    ?? (await prisma.warehouse.findFirst({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }));
  if (!warehouse) throw new Error('В CRM нет активного склада — создайте склад, чтобы списывать заказы OZON');

  const postings = await fetchOzonPostings(14);
  const processed = new Set(
    (await prisma.ozonPostingStock.findMany({ select: { postingNumber: true, action: true } }))
      .filter((r) => r.action === 'write_off')
      .map((r) => r.postingNumber),
  );

  // Резолв позиции отправления в карточку CRM. Приоритет — по product_id кабинета:
  // offer_id в кабинете не всегда совпадает с article/sku в CRM (переименования,
  // старые карточки) — по 130 таким карточкам sk-knife матч по артикулу молча
  // не срабатывал: резервы не вычитались, заказы не списывались (28.12.2026).
  const [offerMap, markedProducts] = await Promise.all([
    fetchOzonOfferIdToProductId(),
    prisma.product.findMany({
      where: { syncToOzon: true, isActive: true, kind: 'product' },
      select: { id: true, article: true, sku: true, ozonProductId: true },
    }),
  ]);
  const crmByOzonPid = new Map<string, string>();
  const crmByArticle = new Map<string, string>();
  for (const p of markedProducts) {
    if (p.ozonProductId) crmByOzonPid.set(String(Number(p.ozonProductId)), p.id);
    if (p.article) crmByArticle.set(p.article, p.id);
    if (p.sku && !crmByArticle.has(p.sku)) crmByArticle.set(p.sku, p.id);
  }
  const resolveProductId = (offerId: string): string | null => {
    if (!offerId) return null;
    const ozonPid = offerMap.get(offerId);
    if (ozonPid && crmByOzonPid.has(String(ozonPid))) return crmByOzonPid.get(String(ozonPid))!;
    return crmByArticle.get(offerId) ?? null;
  };

  for (const p of postings) {
    const postingNumber = String(p.posting_number ?? '');
    const status = String(p.status ?? '');
    if (!postingNumber) continue;
    try {
      if (status === 'cancelled') {
        if (!processed.has(postingNumber)) continue;
        for (const it of p.products || []) {
          const productId = resolveProductId(String(it.offer_id ?? ''));
          if (!productId) continue;
          const qty = Math.max(1, Math.round(Number(it.quantity) || 1));
          await prisma.$transaction(async (tx) => {
            await tx.stockMovement.create({
              data: { productId: productId, warehouseId: warehouse.id, type: 'income', quantity: qty, comment: `Возврат по заказу Ozon №${postingNumber}` },
            });
            await tx.stockBalance.upsert({
              where: { productId_warehouseId: { productId: productId, warehouseId: warehouse.id } },
              create: { productId: productId, warehouseId: warehouse.id, quantity: qty },
              update: { quantity: { increment: qty } },
            });
          });
        }
        await prisma.ozonPostingStock.update({ where: { postingNumber }, data: { action: 'restored' } });
        summary.restored++;
        continue;
      }
      if (status !== 'delivering' && status !== 'delivered') continue;
      if (processed.has(postingNumber)) { summary.skipped++; continue; }
      for (const it of p.products || []) {
        const productId = resolveProductId(String(it.offer_id ?? ''));
        if (!productId) { summary.notFound++; continue; }
        const qty = Math.max(1, Math.round(Number(it.quantity) || 1));
        await prisma.$transaction(async (tx) => {
          await tx.stockBalance.upsert({
            where: { productId_warehouseId: { productId: productId, warehouseId: warehouse.id } },
            create: { productId: productId, warehouseId: warehouse.id, quantity: 0 },
            update: {},
          });
          await tx.stockBalance.update({
            where: { productId_warehouseId: { productId: productId, warehouseId: warehouse.id } },
            data: { quantity: { decrement: qty } },
          });
          await tx.stockMovement.create({
            data: { productId: productId, warehouseId: warehouse.id, type: 'outcome', quantity: qty, price: Number(it.price) || undefined, comment: `Заказ Ozon №${postingNumber}` },
          });
        });
        summary.writtenOff++;
      }
      await prisma.ozonPostingStock.create({ data: { postingNumber, action: 'write_off' } });
    } catch (e: any) {
      summary.errors.push(`отправление ${postingNumber}: ${e.message}`);
    }
  }

  await prisma.ozonSellerSettings.update({
    where: { id: 1 },
    data: { lastSyncAt: new Date(), lastSyncResult: JSON.stringify({ kind: 'orders', ...summary }) },
  });
  return summary;
}
