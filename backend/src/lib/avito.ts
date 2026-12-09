// ===== Плагин «Авито»: выгрузка товаров и услуг витрины на Авито =====
// Механика Авито: публичный API — только чтение объявлений + update_price.
// Создание/обновление/снятие объявлений — через Автозагрузку (XML-фид):
// CRM отдаёт XML по секретному URL, Авито забирает его по расписанию из кабинета.
// Эндпоинты (проверены вручную 2026-12-07):
//   GET  /core/v1/accounts/self                    — профиль (id аккаунта)
//   GET  /core/v1/items?page=&per_page=            — список объявлений (импорт)
//   GET  /core/v1/accounts/{id}/items/{item_id}    — одно объявление
//   POST /core/v1/items/{item_id}/update_price     — смена цены
// Создания/статуса через JSON-API у Авито нет.
import { prisma } from './prisma.js';
import { generateUniqueArticle } from './article.js';

const AVITO_TOKEN_URL = 'https://api.avito.ru/token';
const AVITO_API = 'https://api.avito.ru/core/v1';
const SLEEP = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

/** Базовый вызов Авито API (core/v1). Ретраи на 429/5xx; детерминированные — fail-fast. */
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
      const msg = data?.error?.message || data?.message || data?.error?.meaning || '';
      throw new Error(`Авито ${method} ${apiPath}: HTTP ${res.status} ${msg}`.trim());
    }
    return data;
  }
  throw lastErr || new Error(`Авито: исчерпаны попытки (${method} ${apiPath})`);
}

// id аккаунта Авито (кэш в памяти)
let accountIdCache: { id: string; expiresAt: number } | null = null;

export async function getAvitoAccountId(): Promise<string> {
  if (accountIdCache && accountIdCache.expiresAt > Date.now()) return accountIdCache.id;
  const data = await avitoApi('GET', '/accounts/self');
  const id: string = String(data?.id || '');
  if (!id) throw new Error('Авито: не удалось определить id аккаунта (/core/v1/accounts/self)');
  accountIdCache = { id, expiresAt: Date.now() + 24 * 3600 * 1000 };
  return id;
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

function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Публичный URL XML-фида (Автозагрузка) для этого тенанта */
export async function getAvitoFeedUrl(origin: string): Promise<string | null> {
  const s = await prisma.avitoSettings.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!s?.feedToken) return null;
  return `${origin}/api/avito-settings/feed/${s.feedToken}`;
}

/**
 * XML-фид Автозагрузки (формат v3) по всем позициям с отметкой «Авито».
 * Статус объявления: «Активно» / «Снято с публикации» (нулевой складской остаток).
 * Id объявления = артикул позиции (стабилен между выгрузками).
 * Категория/состояние/адрес — из настроек плагина (feedCategory/feedCity):
 * <Category> и <Address> обязательны для Автозагрузки, без них валидатор
 * Авито отклоняет объявление («Категория: не задана»). Товары новые — <Condition>Новый</Condition>.
 */
export async function buildAvitoFeed(): Promise<string> {
  const products = await prisma.product.findMany({
    where: { syncToAvito: true, isActive: true },
    include: {
      images: { orderBy: { sortOrder: 'asc' }, take: 10 },
      stocks: true,
    },
    orderBy: { article: 'asc' },
  });

  const settings = await prisma.avitoSettings.findFirst({ orderBy: { createdAt: 'asc' } });
  const feedCategory = xmlEscape((settings?.feedCategory || '').trim());
  const feedCity = xmlEscape((settings?.feedCity || '').trim());
  const feedGoodsType = xmlEscape((settings?.feedGoodsType || '').trim());

  const ads: string[] = [];
  for (const product of products) {
    const price = await getAvitoPrice(product.id);
    const inStock = (product.stocks || []).reduce((sum: number, s: any) => sum + (s.quantity || 0), 0) > 0;
    const adStatus = inStock ? 'Активно' : 'Снято с публикации';
    const title = xmlEscape((product.name || '').slice(0, 50));
    const description = xmlEscape(stripHtml(product.description || `Товар «${product.name}». Артикул: ${product.article}`).slice(0, 3000));
    const images = (product.images || [])
      .map((img: any) => img?.url || '')
      .filter(Boolean)
      .slice(0, 10)
      .map((u: string) => `      <Image url="${xmlEscape(u.startsWith('http') ? u : `https://welans.cc${u}`)}"/>`)
      .join('\n');
    ads.push(`    <Ad status="${adStatus}">
      <Id>${xmlEscape(product.article ?? '')}</Id>
${feedCategory ? `      <Category>${feedCategory}</Category>\n      <GoodsType>${feedGoodsType}</GoodsType>\n      <Condition>Новое</Condition>\n      <AdType>Товар приобретен на продажу</AdType>\n` : ''}${feedCity ? `      <Address>${feedCity}</Address>\n` : ''}      <Title>${title}</Title>
      <Description>${description}</Description>
${price != null && price > 0 ? `      <Price currency="RUB">${Math.round(price)}</Price>\n` : ''}${images ? `      <Images>\n${images}\n      </Images>\n` : ''}    </Ad>`);
  }

  return `<?xml version="1.0" encoding="utf-8"?>
<Ads formatVersion="3" target="Avito.ru">
${ads.join('\n')}
</Ads>
`;
}

export interface SyncSummary {
  feedProducts: number;
  priced: number;
  failed: number;
  errors: string[];
}

/** «Экспорт в Авито»: пересобрать фид + выгрузить цены уже привязанных объявлений */
export async function syncProductsToAvito(): Promise<SyncSummary> {
  await getAvitoToken(); // проверка подключения
  const summary: SyncSummary = { feedProducts: 0, priced: 0, failed: 0, errors: [] };

  const products = await prisma.product.findMany({
    where: { syncToAvito: true, isActive: true },
    orderBy: { name: 'asc' },
  });
  summary.feedProducts = products.length;

  // цены по уже выгруженным (фид забрать Авито по расписанию из кабинета)
  const linked = products.filter((p: any) => p.avitoItemId);
  for (const product of linked) {
    try {
      const price = await getAvitoPrice(product.id);
      if (price == null || price <= 0) continue;
      await avitoApi('POST', `/items/${product.avitoItemId}/update_price`, { price: Math.round(price) });
      summary.priced++;
    } catch (err: any) {
      summary.failed++;
      summary.errors.push(`${product.name}: ${err.message}`);
    }
    await SLEEP(400);
  }
  await recordSyncResult({ kind: 'export-to-avito', ...summary, hint: 'Создание/обновление объявлений выполняет Автозагрузка по XML-фиду из настроек плагина' });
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

/** «В Авито»: выгрузить розничные цены привязанных объявлений */
export async function syncPricesToAvito(): Promise<PricesSyncSummary> {
  await getAvitoToken();
  const summary: PricesSyncSummary = { updated: 0, failed: 0, errors: [] };

  const products = await prisma.product.findMany({
    where: { syncToAvito: true, isActive: true, avitoItemId: { not: null } },
    orderBy: { name: 'asc' },
  });

  for (const product of products) {
    try {
      const price = await getAvitoPrice(product.id);
      if (price == null) { summary.failed++; summary.errors.push(`${product.name}: нет розничной цены`); continue; }
      await avitoApi('POST', `/items/${product.avitoItemId}/update_price`, { price: Math.round(price) });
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

/** «С Авито»: прочитать цены объявлений и записать в CRM (розничный вид цен) */
export async function syncPricesFromAvito(): Promise<PricesSyncSummary> {
  await getAvitoToken();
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
  const accountId = await getAvitoAccountId();

  for (const product of products) {
    try {
      const item = await avitoApi('GET', `/accounts/${accountId}/items/${product.avitoItemId}`);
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

export interface ImportSummary {
  created: number;
  linked: number;
  skipped: number;
  errors: string[];
}

/** «Импорт из Авито»: список объявлений → привязка к позициям CRM */
export async function importAvitoItems(): Promise<ImportSummary> {
  await getAvitoToken();
  const summary: ImportSummary = { created: 0, linked: 0, skipped: 0, errors: [] };

  const allItems: any[] = [];
  for (let page = 1; page <= 40; page++) {
    const data = await avitoApi('GET', `/items?page=${page}&per_page=100`);
    const items = data?.resources || [];
    allItems.push(...items);
    const totalPages = data?.meta?.last_page || data?.meta?.total_pages || page;
    if (page >= totalPages || items.length === 0) break;
    await SLEEP(400);
  }

  const flaggedRows = await prisma.$queryRawUnsafe(`SELECT id FROM price_types WHERE for_avito = true AND is_active = true LIMIT 1`) as any[];
  let retailType = flaggedRows[0] ? { id: flaggedRows[0].id } : null;
  if (!retailType) retailType = await prisma.priceType.findFirst({ where: { name: 'retail', isActive: true } });
  if (!retailType) retailType = await prisma.priceType.findFirst({ where: { isActive: true }, orderBy: { sortOrder: 'desc' } });

  for (const item of allItems) {
    try {
      const avitoId: string = String(item.id ?? '');
      const title: string = (item.title || '').trim();
      if (!avitoId || !title) { summary.skipped++; continue; }

      const byAvito = await prisma.product.findFirst({ where: { avitoItemId: avitoId } });
      if (byAvito) {
        await prisma.product.update({ where: { id: byAvito.id }, data: { syncToAvito: true } });
        summary.linked++;
        continue;
      }
      const byName = await prisma.product.findFirst({ where: { name: title } });
      if (byName) {
        await prisma.product.update({ where: { id: byName.id }, data: { avitoItemId: avitoId, syncToAvito: true } });
        summary.linked++;
        continue;
      }

      const description: string = stripHtml(item.description || '');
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
      summary.created++;
    } catch (err: any) {
      summary.errors.push(`${item.title || item.id}: ${err.message}`);
    }
  }
  await recordSyncResult({ kind: 'import', ...summary });
  return summary;
}

/** Профиль аккаунта Авито (/core/v1/accounts/self), кэш 1 час */
let accountInfoCache: { data: any; expiresAt: number } | null = null;

export async function getAvitoAccountInfo(): Promise<any | null> {
  if (accountInfoCache && accountInfoCache.expiresAt > Date.now()) return accountInfoCache.data;
  const acc = await avitoApi('GET', '/accounts/self');
  const data = acc ? {
    id: acc.id,
    name: acc.name,
    email: acc.email,
    phone: acc.phone,
    profileUrl: acc.profile_url,
  } : null;
  accountInfoCache = { data, expiresAt: Date.now() + 3600_000 };
  return data;
}

// ===== Пользовательский токен (OAuth authorization_code) =====
// Нужен для методов, недоступных client_credentials: отчёты Автозагрузки, чат.

/** Пользовательский токен: из БД, при просрочке — обновление через refresh_token */
export async function getAvitoUserToken(): Promise<string> {
  const s = await prisma.avitoSettings.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!s) throw new Error('Авито не подключён');
  if (!s.userAccessToken) {
    throw new Error('Пользовательский доступ не подключён: откройте Настройки → Авито → «Подключить вход в Авито»');
  }
  if (s.userTokenExpiresAt && s.userTokenExpiresAt.getTime() > Date.now() + 60_000) {
    return s.userAccessToken;
  }
  if (!s.userRefreshToken) {
    throw new Error('Пользовательский токен Авито просрочен и нет refresh_token — подключите вход заново');
  }
  const res = await fetch(AVITO_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: s.userRefreshToken,
      client_id: s.clientId,
      client_secret: s.clientSecret,
    }),
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.access_token) {
    throw new Error(`Авито refresh токена: HTTP ${res.status} ${(data && (data.error_description || data.error)) || ''}`.trim());
  }
  await prisma.avitoSettings.update({
    where: { id: s.id },
    data: {
      userAccessToken: data.access_token,
      ...(data.refresh_token ? { userRefreshToken: data.refresh_token } : {}),
      userTokenExpiresAt: new Date(Date.now() + (Number(data.expires_in) || 86400) * 1000),
    },
  });
  return data.access_token;
}

/** Отчёт последней Автозагрузки (требует пользовательский токен) */
export async function fetchAutoloadReport(): Promise<any> {
  const accountId = await getAvitoAccountId();
  const token = await getAvitoUserToken();
  const res = await fetch(`https://api.avito.ru/autoload/v2/reports/last?user_id=${accountId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error?.description || data?.error?.code || data?.title || data?.message || '';
    throw new Error(`Отчёт Автозагрузки Авито: HTTP ${res.status} ${msg}`.trim());
  }
  return data;
}
