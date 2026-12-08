// ===== Плагин «Яндекс Маркет»: цены, остатки и заказы через Partner API =====
// Документация: https://yandex.ru/dev/market/partner-api/doc/ru/
// База: https://api.partner.market.yandex.ru, авторизация: Authorization: OAuth <токен>
//   GET  /campaigns                              — список магазинов (кампаний)
//   GET/PUT /campaigns/{id}/offer-prices         — цены (GET — постранично, PUT — до 500/запрос)
//   GET/PUT /campaigns/{id}/offers/stocks        — остатки (PUT — до 2000/запрос)
//   GET  /campaigns/{id}/orders                  — заказы (status/substatus/creationDate/items)
// Токен выпускается в кабинете Маркета: Настройки → API ключи → OAuth-токен для Partner API.
import { prisma } from './prisma.js';
import { getDefaultTaskAssigneeIds } from './task-defaults.js';

const YM_API = 'https://api.partner.market.yandex.ru';
const SLEEP = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getYmSettings() {
  const s = await prisma.yandexMarketSettings.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!s) throw new Error('Яндекс Маркет не подключён: укажите OAuth-токен (Настройки → Яндекс Маркет)');
  return s;
}

/** Базовый вызов Partner API. Ретраи на 429/5xx (5 попыток, паузы 5/15/30/60 с) — по образцу Авито. */
async function ymApi(method: string, apiPath: string, body?: any): Promise<any> {
  const s = await getYmSettings();
  if (!s.accessToken) throw new Error('Яндекс Маркет: не задан OAuth-токен');
  let lastErr: any = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(`${YM_API}${apiPath}`, {
      method,
      headers: {
        Authorization: `OAuth ${s.accessToken}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429 || res.status >= 500) {
      lastErr = new Error(`Яндекс Маркет HTTP ${res.status} (${method} ${apiPath})`);
      await SLEEP([5000, 15000, 30000, 60000][attempt] || 60000);
      continue;
    }
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = (data?.errors?.map((e: any) => e?.message).filter(Boolean).join('; '))
        || data?.error?.message || data?.message || '';
      throw new Error(`Яндекс Маркет ${method} ${apiPath}: HTTP ${res.status} ${msg}`.trim());
    }
    return data;
  }
  throw lastErr || new Error(`Яндекс Маркет: исчерпаны попытки (${method} ${apiPath})`);
}

/** campaignId из настроек (с проверкой) */
async function getCampaignId(): Promise<string> {
  const s = await getYmSettings();
  if (!s.campaignId) throw new Error('Яндекс Маркет: не выбран магазин (кампания) в настройках плагина');
  return s.campaignId;
}

/** Список магазинов (кампаний) аккаунта — для выпадающего списка в настройках */
export async function listYmCampaigns(): Promise<any[]> {
  const data = await ymApi('GET', '/campaigns');
  return (data?.campaigns || []).map((c: any) => ({
    id: String(c.id ?? ''),
    domain: c.domain || '',
    clientId: c.clientId != null ? String(c.clientId) : '',
    business: c.business ? { id: String(c.business.id), name: c.business.name || '' } : null,
  })).filter((c: any) => c.id);
}

/** Проверка подключения: список кампаний должен ответить без ошибки */
export async function testYmConnection(): Promise<{ ok: boolean; campaigns: number; error?: string }> {
  try {
    const campaigns = await listYmCampaigns();
    return { ok: true, campaigns: campaigns.length };
  } catch (err: any) {
    return { ok: false, campaigns: 0, error: err.message };
  }
}

/** Вид цен для Маркета: целевой (for_yandex_market) → «Розничная» → max sortOrder */
async function getYmRetailPriceType(): Promise<{ id: string } | null> {
  let flagged: any[] = [];
  try {
    flagged = await prisma.$queryRawUnsafe(`SELECT id FROM price_types WHERE for_yandex_market = true AND is_active = true LIMIT 1`) as any[];
  } catch { /* колонки может не быть — работаем без неё */ }
  let retail = flagged[0] ? { id: flagged[0].id } : null;
  if (!retail) retail = await prisma.priceType.findFirst({ where: { name: 'retail', isActive: true } });
  if (!retail) retail = await prisma.priceType.findFirst({ where: { isActive: true }, orderBy: { sortOrder: 'desc' } });
  return retail;
}

async function getYmPrice(productId: string): Promise<number | null> {
  const retail = await getYmRetailPriceType();
  if (!retail) return null;
  const price = await prisma.productPrice.findUnique({
    where: { productId_priceTypeId: { productId, priceTypeId: retail.id } },
  });
  return price ? price.price : null;
}

/** Отмеченные флагом позиции; offerId = привязанный id либо артикул */
async function getYmProducts() {
  return prisma.product.findMany({
    where: { syncToYandexMarket: true, isActive: true },
    include: { stocks: true },
    orderBy: { name: 'asc' },
  });
}

const ymOfferId = (p: any): string => p.yandexMarketOfferId || p.article;

async function recordSyncResult(summary: Record<string, unknown>): Promise<void> {
  try {
    const s = await prisma.yandexMarketSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    if (!s) return;
    await prisma.yandexMarketSettings.update({
      where: { id: s.id },
      data: { lastSyncAt: new Date(), lastSyncResult: JSON.stringify(summary) },
    });
  } catch (err) { console.error('[YandexMarket] recordSyncResult failed:', err); }
}

async function recordOrdersResult(summary: Record<string, unknown>): Promise<void> {
  try {
    const s = await prisma.yandexMarketSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    if (!s) return;
    await prisma.yandexMarketSettings.update({
      where: { id: s.id },
      data: { lastOrdersSyncAt: new Date(), lastOrdersSyncResult: JSON.stringify(summary) },
    });
  } catch (err) { console.error('[YandexMarket] recordOrdersResult failed:', err); }
}

export interface YmSyncSummary { updated: number; failed: number; errors: string[] }

/** «В Маркет»: выгрузить цены привязанных позиций (чанки по 500 — лимит Partner API) */
export async function syncPricesToYm(): Promise<YmSyncSummary> {
  const campaignId = await getCampaignId();
  const summary: YmSyncSummary = { updated: 0, failed: 0, errors: [] };
  const products = await getYmProducts();

  const offers: any[] = [];
  for (const p of products) {
    const price = await getYmPrice(p.id);
    if (price == null || price <= 0) { summary.failed++; summary.errors.push(`${p.name}: нет розничной цены`); continue; }
    offers.push({ offerId: ymOfferId(p), price: { currencyId: 'RUR', value: price.toFixed(2) } });
  }

  for (let i = 0; i < offers.length; i += 500) {
    const chunk = offers.slice(i, i + 500);
    try {
      const r = await ymApi('PUT', `/campaigns/${campaignId}/offer-prices`, { prices: chunk });
      const errs = r?.prices?.errors || [];
      summary.updated += chunk.length - errs.length;
      summary.failed += errs.length;
      for (const e of errs.slice(0, 20)) summary.errors.push(`${e.offerId || '—'}: ${e.code || ''} ${e.message || ''}`.trim());
      if (offers.length > 500) await SLEEP(1000);
    } catch (err: any) {
      summary.failed += chunk.length;
      summary.errors.push(`чанк ${i / 500 + 1}: ${err.message}`);
    }
  }
  await recordSyncResult({ kind: 'prices-to-ym', ...summary });
  return summary;
}

/** «С Маркета»: прочитать цены офферов и записать в CRM (розничный вид цен) */
export async function syncPricesFromYm(): Promise<YmSyncSummary> {
  const campaignId = await getCampaignId();
  const summary: YmSyncSummary = { updated: 0, failed: 0, errors: [] };
  const retail = await getYmRetailPriceType();
  if (!retail) throw new Error('Нет ни одного вида цен — создайте вид цен для записи цен из Яндекс Маркета');

  const products = await getYmProducts();
  const byOfferId = new Map(products.map((p: any) => [ymOfferId(p), p]));

  let pageToken: string | null = null;
  let pages = 0;
  do {
    const q = pageToken ? `?page_token=${encodeURIComponent(pageToken)}&limit=200` : '?limit=200';
    const data = await ymApi('GET', `/campaigns/${campaignId}/offer-prices${q}`);
    pages++;
    const offers = data?.result?.offers || [];
    for (const o of offers) {
      const product = byOfferId.get(String(o.offerId || ''));
      if (!product) continue;
      const value = Number(o?.price?.value);
      if (!Number.isFinite(value) || value <= 0) continue;
      await prisma.productPrice.upsert({
        where: { productId_priceTypeId: { productId: product.id, priceTypeId: retail.id } },
        update: { price: value },
        create: { productId: product.id, priceTypeId: retail.id, price: value },
      });
      summary.updated++;
    }
    pageToken = data?.paging?.nextPageToken || null;
    if (pageToken) await SLEEP(500);
  } while (pageToken && pages < 50);

  await recordSyncResult({ kind: 'prices-from-ym', ...summary });
  return summary;
}

/** «В Маркет»: выгрузить складские остатки (чанки по 2000 — лимит Partner API) */
export async function syncStocksToYm(): Promise<YmSyncSummary> {
  const campaignId = await getCampaignId();
  const summary: YmSyncSummary = { updated: 0, failed: 0, errors: [] };
  const products = await getYmProducts();

  const offers = products.map((p: any) => ({
    offerId: ymOfferId(p),
    stock: {
      quantity: {
        type: 'ABSOLUTE',
        value: Math.max(0, (p.stocks || []).reduce((sum: number, s: any) => sum + (s.quantity || 0), 0)),
      },
    },
  }));

  for (let i = 0; i < offers.length; i += 2000) {
    const chunk = offers.slice(i, i + 2000);
    try {
      const r = await ymApi('PUT', `/campaigns/${campaignId}/offers/stocks`, { offers: chunk });
      const errs = r?.offers?.errors || [];
      summary.updated += chunk.length - errs.length;
      summary.failed += errs.length;
      for (const e of errs.slice(0, 20)) summary.errors.push(`${e.offerId || '—'}: ${e.code || ''} ${e.message || ''}`.trim());
      if (offers.length > 2000) await SLEEP(1000);
    } catch (err: any) {
      summary.failed += chunk.length;
      summary.errors.push(`чанк ${i / 2000 + 1}: ${err.message}`);
    }
  }
  await recordSyncResult({ kind: 'stocks-to-ym', ...summary });
  return summary;
}

const YM_ACTIVE_STATUSES = new Set(['RESERVED', 'PLACED', 'PROCESSING', 'DELIVERY', 'PICKUP']);

function ymOrderStatusText(status: string, substatus: string): string {
  const names: Record<string, string> = {
    RESERVED: 'Зарезервирован', PLACED: 'Оформлен', PROCESSING: 'Собирается',
    DELIVERY: 'Передан в доставку', PICKUP: 'В пункте самовывоза',
    DELIVERED: 'Доставлен', CANCELLED: 'Отменён',
  };
  return (names[status] || status) + (substatus ? ` (${substatus})` : '');
}

/**
 * Один цикл импорта заказов: активные заказы → новый заказ = задача,
 * смена статуса = комментарий в обсуждении. Дедуп по Task.yandexMarketOrderId.
 */
export async function pollYandexMarketOrders(): Promise<{ orders: number; tasks: number; comments: number; errors: string[] }> {
  const settings = await getYmSettings();
  if (!settings.importOrders) return { orders: 0, tasks: 0, comments: 0, errors: [] };
  const campaignId = await getCampaignId();
  const summary = { orders: 0, tasks: 0, comments: 0, errors: [] as string[] };

  const fromDate = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
  let page = 1;
  let allOrders: any[] = [];
  do {
    const data = await ymApi('GET', `/campaigns/${campaignId}/orders?fromDate=${encodeURIComponent(fromDate)}&page=${page}`);
    const orders = data?.orders || [];
    allOrders.push(...orders);
    const pagesCount = Number(data?.paging?.pagesCount) || 1;
    if (page >= pagesCount || !orders.length) break;
    page++;
    await SLEEP(500);
  } while (page <= 10);
  allOrders = allOrders.filter((o: any) => o?.id && o.status !== 'CANCELLED');
  summary.orders = allOrders.length;

  const firstUser = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });
  const defaultAssigneeIds = [
    ...new Set([
      ...(settings.defaultAssigneeId ? [settings.defaultAssigneeId] : []),
      ...(await getDefaultTaskAssigneeIds()),
    ]),
  ].filter(Boolean);
  const authorId = settings.defaultAssigneeId || firstUser?.id;

  for (const order of allOrders) {
    const orderId = String(order.id);
    const status = String(order.status || '');
    const substatus = String(order.substatus || '');
    try {
      const items: any[] = order.items || [];
      const itemsText = items.map((it: any) =>
        `• ${it.offerName || it.offerId || 'товар'} × ${it.count ?? 1} — ${Number(it.buyerPrice ?? 0).toFixed(2)} ₽`
      ).join('\n');
      const total = items.reduce((sum: number, it: any) => sum + Number(it.buyerPrice ?? 0) * (Number(it.count) || 1), 0);
      const description = `Заказ Яндекс Маркета №${orderId}\nСтатус: ${ymOrderStatusText(status, substatus)}\nСоздан: ${order.creationDate || '—'}\n\n${itemsText}\n\nИтого: ${total.toFixed(2)} ₽`;

      let task = await prisma.task.findFirst({ where: { yandexMarketOrderId: orderId } });
      if (!task && YM_ACTIVE_STATUSES.has(status)) {
        if (!authorId) { summary.errors.push(`заказ ${orderId}: нет пользователя для создания задачи`); continue; }
        task = await prisma.task.create({
          data: {
            title: `Яндекс Маркет: заказ №${orderId} — ${total.toFixed(0)} ₽`,
            description,
            status: 'open',
            priority: 'medium',
            creatorId: authorId,
            yandexMarketOrderId: orderId,
            yandexMarketOrderStatus: status,
            assignees: { create: defaultAssigneeIds.map((userId: string) => ({ userId })) },
          },
        });
        summary.tasks++;
      } else if (task && task.yandexMarketOrderStatus !== status) {
        // смена статуса — комментарий в обсуждении и актуализация описания/поля
        await prisma.task.update({
          where: { id: task.id },
          data: {
            yandexMarketOrderStatus: status,
            description: task.status === 'completed' ? task.description : description,
            ...(status === 'DELIVERED' && task.status !== 'completed' ? { status: 'completed' } : {}),
          },
        });
        await prisma.comment.create({
          data: {
            taskId: task.id,
            content: `Статус заказа №${orderId}: ${ymOrderStatusText(status, substatus)}`,
            authorId: authorId!,
            isInternal: false,
          },
        });
        summary.comments++;
      }
    } catch (err: any) {
      summary.errors.push(`заказ ${orderId}: ${err.message}`);
    }
  }
  await recordOrdersResult({ kind: 'orders-import', ...summary });
  return summary;
}

/** Просмотр заказов из кабинета за период (без создания задач) — для настроек */
export async function fetchYmOrders(days = 7): Promise<any[]> {
  const campaignId = await getCampaignId();
  const fromDate = new Date(Date.now() - Math.min(90, Math.max(1, days)) * 24 * 3600 * 1000).toISOString();
  const data = await ymApi('GET', `/campaigns/${campaignId}/orders?fromDate=${encodeURIComponent(fromDate)}&page=1`);
  return (data?.orders || []).map((o: any) => ({
    id: String(o.id),
    status: o.status,
    substatus: o.substatus || null,
    creationDate: o.creationDate || null,
    items: (o.items || []).map((it: any) => ({
      offerId: it.offerId || '',
      name: it.offerName || '',
      count: Number(it.count) || 0,
      price: Number(it.buyerPrice) || 0,
    })),
  }));
}
