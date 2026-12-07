// ===== Плагин «Авито»: выгрузка товаров и услуг витрины на Авито (API core1) =====
// Структура — по образцу lib/vk-market.ts: OAuth client_credentials, ретраи,
// режимы синхронизации, запись результата в настройки плагина.
import path from 'path';
import { randomUUID } from 'crypto';
import { prisma } from './prisma.js';
import { generateUniqueArticle } from './article.js';
import { tenantUploadPrefix, uploadsRoot } from './tenant.js';

const AVITO_TOKEN_URL = 'https://api.avito.ru/token';
const AVITO_API = 'https://api.avito.ru/core1';
const SLEEP = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface AvitoSettings {
  clientId: string;
  clientSecret: string;
}

/** Настройки плагина «Авито» */
export async function getAvitoSettings(): Promise<AvitoSettings | null> {
  const settings = await prisma.avitoSettings.findFirst({
    orderBy: { createdAt: 'asc' },
  });
  if (!settings?.clientId || !settings?.clientSecret) return null;
  return { clientId: settings.clientId, clientSecret: settings.clientSecret };
}

// OAuth client_credentials: токен кэшируем в памяти процесса до expires_in - 300 с
let tokenCache: { token: string; expiresAt: number } | null = null;

async function getAvitoToken(): Promise<string> {
  if (tokenCache && tokenCache.expiresAt > Date.now()) return tokenCache.token;
  const s = await prisma.avitoSettings.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!s?.clientId || !s?.clientSecret) {
    throw new Error('Авито не подключён: укажите Client ID и Client Secret (Настройки → Авито)');
  }
  const res = await fetch(AVITO_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: s.clientId,
      client_secret: s.clientSecret,
      grant_type: 'client_credentials',
    }),
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.access_token) {
    throw new Error(`Авито OAuth: HTTP ${res.status} ${(data && (data.error_description || data.error)) || ''}`.trim());
  }
  const expiresIn = Number(data.expires_in) || 86400;
  tokenCache = { token: data.access_token, expiresAt: Date.now() + expiresIn * 1000 - 300_000 };
  return tokenCache.token;
}

/**
 * Базовый вызов Авито API (core1).
 * Ретраи на 429/5xx (до 5 попыток, паузы 5/15/30/60 с); детерминированные
 * ошибки (400/401/403/404) — fail-fast с текстом ошибки Авито.
 */
async function avitoApi(method: string, apiPath: string, body?: any): Promise<any> {
  const token = await getAvitoToken();
  let lastErr: any = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(`${AVITO_API}${apiPath}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429 || res.status >= 500) {
      lastErr = new Error(`Авито HTTP ${res.status} (${method} ${apiPath})`);
      await SLEEP([5000, 15000, 30000, 60000][attempt] || 60000);
      continue;
    }
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = data?.error?.message || data?.message || data?.errors?.map((e: any) => e?.description || e?.message).join('; ') || '';
      throw new Error(`Авито ${method} ${apiPath}: HTTP ${res.status} ${msg}`.trim());
    }
    return data;
  }
  throw lastErr || new Error(`Авито: исчерпаны попытки (${method} ${apiPath})`);
}

/** Розничная цена позиции (для Авито): вид цен for_avito=true → 'retail' → max sortOrder */
async function getAvitoPrice(productId: string): Promise<number | null> {
  const flagged = await prisma.$queryRawUnsafe(`SELECT id FROM price_types WHERE for_avito = true AND is_active = true LIMIT 1`) as any[];
  let retail = flagged[0] ? { id: flagged[0].id } : null;
  if (!retail) retail = await prisma.priceType.findFirst({ where: { name: 'retail', isActive: true } });
  if (!retail) retail = await prisma.priceType.findFirst({ where: { isActive: true }, orderBy: { sortOrder: 'desc' } });
  if (!retail) return null;
  const price = await prisma.productPrice.findUnique({
    where: { productId_priceTypeId: { productId, priceTypeId: retail.id } },
  });
  return price ? price.price : null;
}

/** Скачать файл по URL в локальное хранилище, вернуть dbPath (с tenant-префиксом) */
async function downloadToUploads(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    const ext = path.extname(new URL(url).pathname).split('?')[0] || '.jpg';
    const filename = `${randomUUID()}${ext}`;
    const root = uploadsRoot();
    if (!root) return null;
    const fs = await import('fs');
    if (!fs.existsSync(root)) fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, filename), buffer);
    return `${tenantUploadPrefix() || '/uploads'}/${filename}`;
  } catch {
    return null;
  }
}

export interface ImportSummary {
  created: number;
  linked: number;
  skipped: number;
  errors: string[];
}

/**
 * Импорт всех объявлений Авито в проект (первый импорт).
 * Существующие позиции (по avitoItemId или точному совпадению названия) привязываются, не дублируются.
 */
export async function importAvitoItems(): Promise<ImportSummary> {
  const settings = await getAvitoSettings();
  if (!settings) throw new Error('Авито не подключён: укажите Client ID и Client Secret (Настройки → Авито)');
  const summary: ImportSummary = { created: 0, linked: 0, skipped: 0, errors: [] };

  // GET /items/ отдаёт ресурсы постранично (page/per_page); выкачиваем до 20 страниц
  const allItems: any[] = [];
  for (let page = 1; page <= 20; page++) {
    const data = await avitoApi('GET', `/items/?page=${page}&per_page=100`);
    const items = data?.resources || [];
    allItems.push(...items);
    const total = data?.pagination?.total_pages || page;
    if (page >= total || items.length === 0) break;
    await SLEEP(400);
  }

  // Розничный вид цен (создаём привязку цен, если найден)
  const flaggedRows = await prisma.$queryRawUnsafe(`SELECT id FROM price_types WHERE for_avito = true AND is_active = true LIMIT 1`) as any[];
  let retailType = flaggedRows[0] ? { id: flaggedRows[0].id } : null;
  if (!retailType) retailType = await prisma.priceType.findFirst({ where: { name: 'retail', isActive: true } });
  if (!retailType) retailType = await prisma.priceType.findFirst({ where: { isActive: true }, orderBy: { sortOrder: 'desc' } });

  for (const item of allItems) {
    try {
      const avitoId: string = String(item.id ?? '');
      const title: string = (item.title || '').trim();
      if (!avitoId || !title) { summary.skipped++; continue; }

      // уже привязана?
      const byAvito = await prisma.product.findFirst({ where: { avitoItemId: avitoId } });
      if (byAvito) {
        await prisma.product.update({ where: { id: byAvito.id }, data: { syncToAvito: true } });
        summary.linked++;
        continue;
      }
      // совпадение по названию?
      const byName = await prisma.product.findFirst({ where: { name: title } });
      if (byName) {
        await prisma.product.update({ where: { id: byName.id }, data: { avitoItemId: avitoId, syncToAvito: true } });
        summary.linked++;
        continue;
      }

      const description: string = item.description || '';
      const priceAmount: number = Number(item.price) || 0;

      const product = await prisma.product.create({
        data: {
          article: await generateUniqueArticle(),
          source: 'avito',
          name: title,
          kind: 'product',
          sku: `AV-${avitoId}`,
          description,
          syncToAvito: true,
          avitoItemId: avitoId,
        },
      });

      if (retailType && priceAmount > 0) {
        await prisma.productPrice.create({
          data: { productId: product.id, priceTypeId: retailType.id, price: priceAmount },
        });
      }

      // фото: первое → изображение позиции
      const photoUrl: string | undefined = Array.isArray(item.photos) && item.photos.length
        ? (item.photos[0]['140x105'] || item.photos[0]['640x480'] || item.photos[0].self)
        : undefined;
      if (photoUrl) {
        const dbPath = await downloadToUploads(photoUrl);
        if (dbPath) {
          const filename = dbPath.split('/').pop()!;
          const firstUser = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });
          const attachment = await prisma.fileAttachment.create({
            data: {
              entityType: 'product',
              entityId: product.id,
              filename,
              originalName: filename,
              mimeType: 'image/jpeg',
              size: 0,
              path: dbPath,
              authorId: firstUser?.id || '',
            },
          });
          await prisma.productImage.create({
            data: { productId: product.id, attachmentId: attachment.id, url: dbPath, sortOrder: 0 },
          });
        }
      }
      summary.created++;
    } catch (err: any) {
      summary.errors.push(`${item.title || item.id}: ${err.message}`);
    }
    await SLEEP(400);
  }
  await recordSyncResult({ kind: 'import', ...summary });
  return summary;
}

export interface SyncSummary {
  created: number;
  updated: number;
  failed: number;
  errors: string[];
}

/** «Мёртвая» привязка: объявления нет на Авито (удалено или отклонено модерацией) */
function isAvitoItemNotFound(err: any): boolean {
  return /HTTP 404/.test(err?.message || '');
}

/**
 * Выгрузить все позиции с отметкой «Авито» в кабинет Авито.
 * Тело объявления минимально необходимое: Авито вернёт детальные ошибки
 * валидации по обязательным полям (категория, локация) — они показываются как есть.
 */
export async function syncProductsToAvito(): Promise<SyncSummary> {
  const settings = await getAvitoSettings();
  if (!settings) throw new Error('Авито не подключён: укажите Client ID и Client Secret (Настройки → Авито)');
  const summary: SyncSummary = { created: 0, updated: 0, failed: 0, errors: [] };

  const products = await prisma.product.findMany({
    where: { syncToAvito: true, isActive: true },
    include: { images: { orderBy: { sortOrder: 'asc' }, take: 1 } },
    orderBy: { name: 'asc' },
  });

  for (const product of products) {
    try {
      const price = await getAvitoPrice(product.id);
      const description = (product.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
        || `Товар «${product.name}». Артикул: ${product.article}`;
      const body: any = {
        title: product.name.slice(0, 50),
        description: description.slice(0, 3000),
      };
      if (price != null && price > 0) body.price = Math.round(price);

      if (product.avitoItemId) {
        try {
          await avitoApi('PATCH', `/items/${product.avitoItemId}/`, body);
          summary.updated++;
        } catch (err: any) {
          // HTTP 404: объявление удалено на Авито — снимаем привязку и пересоздаём
          if (!isAvitoItemNotFound(err)) throw err;
          await prisma.product.update({ where: { id: product.id }, data: { avitoItemId: null } });
          const created = await avitoApi('POST', '/items/', body);
          const newId = created?.id;
          if (newId) {
            await prisma.product.update({ where: { id: product.id }, data: { avitoItemId: String(newId) } });
          }
          summary.created++;
        }
      } else {
        const created = await avitoApi('POST', '/items/', body);
        const newId = created?.id;
        if (newId) {
          await prisma.product.update({ where: { id: product.id }, data: { avitoItemId: String(newId) } });
        }
        summary.created++;
      }
    } catch (err: any) {
      summary.failed++;
      summary.errors.push(`${product.name}: ${err.message}`);
    }
    // пауза между объявлениями — у Авито лимит ~3 запроса/сек
    await SLEEP(400);
  }
  await recordSyncResult({ kind: 'products-to-avito', ...summary });
  return summary;
}

/** Записать результат последней синхронизации в настройки плагина */
async function recordSyncResult(summary: Record<string, unknown>): Promise<void> {
  try {
    const s = await prisma.avitoSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    if (!s) return;
    await prisma.avitoSettings.update({
      where: { id: s.id },
      data: { lastSyncAt: new Date(), lastSyncResult: JSON.stringify(summary) },
    });
  } catch (err) {
    console.error('[Avito] recordSyncResult failed:', err);
  }
}

export interface PricesSyncSummary { updated: number; failed: number; errors: string[] }

/** «В Авито»: выгрузить розничные цены товаров с отметкой «Авито» */
export async function syncPricesToAvito(): Promise<PricesSyncSummary> {
  const settings = await getAvitoSettings();
  if (!settings) throw new Error('Авито не подключён: укажите Client ID и Client Secret (Настройки → Авито)');
  const summary: PricesSyncSummary = { updated: 0, failed: 0, errors: [] };

  const products = await prisma.product.findMany({
    where: { syncToAvito: true, isActive: true, avitoItemId: { not: null } },
    orderBy: { name: 'asc' },
  });

  for (const product of products) {
    try {
      const price = await getAvitoPrice(product.id);
      if (price == null) { summary.failed++; summary.errors.push(`${product.name}: нет розничной цены`); continue; }
      await avitoApi('PATCH', `/items/${product.avitoItemId}/`, { price: Math.round(price) });
      summary.updated++;
    } catch (err: any) {
      summary.failed++;
      summary.errors.push(`${product.name}: ${err.message}`);
    }
    await SLEEP(400);
  }
  await recordSyncResult({ kind: 'prices-to-avito', ...summary });
  return summary;
}

/** «В Авито»: скрывать объявления без складского остатка, восстанавливать при появлении */
export async function syncStocksToAvito(): Promise<PricesSyncSummary> {
  const settings = await getAvitoSettings();
  if (!settings) throw new Error('Авито не подключён: укажите Client ID и Client Secret (Настройки → Авито)');
  const summary: PricesSyncSummary = { updated: 0, failed: 0, errors: [] };

  const products = await prisma.product.findMany({
    where: { syncToAvito: true, isActive: true, avitoItemId: { not: null } },
    include: { stocks: true },
    orderBy: { name: 'asc' },
  });

  for (const product of products) {
    try {
      const inStock = (product.stocks || []).reduce((sum: number, s: any) => sum + (s.quantity || 0), 0) > 0;
      // статус объявления: активно → скрыть, неактивно → восстановить
      const item = await avitoApi('GET', `/items/${product.avitoItemId}/`).catch((e: any) => {
        if (isAvitoItemNotFound(e)) return null;
        throw e;
      });
      if (!item) continue; // объявление удалено на стороне Авито — пересоздаст sync товаров
      const status: string = item.status || '';
      if (!inStock && status === 'active') {
        await avitoApi('POST', `/items/${product.avitoItemId}/deactivate`);
        summary.updated++;
      } else if (inStock && (status === 'inactive' || status === 'blocked_by_limit')) {
        await avitoApi('POST', `/items/${product.avitoItemId}/activate`);
        summary.updated++;
      }
    } catch (err: any) {
      summary.failed++;
      summary.errors.push(`${product.name}: ${err.message}`);
    }
    await SLEEP(400);
  }
  await recordSyncResult({ kind: 'stocks-to-avito', ...summary });
  return summary;
}

/** «С Авито»: прочитать цены из объявлений и записать в CRM (розничный вид цен) */
export async function syncPricesFromAvito(): Promise<PricesSyncSummary> {
  const settings = await getAvitoSettings();
  if (!settings) throw new Error('Авито не подключён: укажите Client ID и Client Secret (Настройки → Авито)');
  const summary: PricesSyncSummary = { updated: 0, failed: 0, errors: [] };

  const flaggedRows = await prisma.$queryRawUnsafe(`SELECT id FROM price_types WHERE for_avito = true AND is_active = true LIMIT 1`) as any[];
  let retailType = flaggedRows[0] ? { id: flaggedRows[0].id } : null;
  if (!retailType) retailType = await prisma.priceType.findFirst({ where: { name: 'retail', isActive: true } });
  if (!retailType) retailType = await prisma.priceType.findFirst({ where: { isActive: true }, orderBy: { sortOrder: 'desc' } });
  if (!retailType) throw new Error('Нет ни одного вида цен — создайте вид цен для записи цен из Авито');

  const products = await prisma.product.findMany({
    where: { avitoItemId: { not: null } },
    orderBy: { name: 'asc' },
  });

  for (const product of products) {
    try {
      const item = await avitoApi('GET', `/items/${product.avitoItemId}/`);
      const price = Number(item?.price);
      if (!Number.isFinite(price) || price <= 0) continue;
      await prisma.productPrice.upsert({
        where: { productId_priceTypeId: { productId: product.id, priceTypeId: retailType.id } },
        update: { price },
        create: { productId: product.id, priceTypeId: retailType.id, price },
      });
      summary.updated++;
    } catch (err: any) {
      summary.failed++;
      summary.errors.push(`${product.name}: ${err.message}`);
    }
    await SLEEP(400);
  }
  await recordSyncResult({ kind: 'prices-from-avito', ...summary });
  return summary;
}
