// ===== Плагин «Дром BAZA»: инкрементальная синхронизация прайс-листа =====
// API: POST https://baza.drom.ru/good/packet/api/sync (multipart/form-data)
//   packetId — id прайс-листа из URL кабинета (…/good/packet/edit/<packetId>)
//   auth     — sha512(API-ключ) в hex (ключ в открытом виде не передаётся)
//   data     — файл синхронизации (XLS/CSV/XML ≤ 5 МБ) в формате исходного прайса:
//              позиция в файле → добавить/изменить, количество 0 → удалить с сайта.
// Коды ошибок: PACKET_NOT_FOUND | AUTH_FAILED | EMPTY_REQUEST.
// Обязательно полное обновление прайса раз в 14 дней — кнопка в настройках плагина.
// Документация: https://baza.drom.ru/help/API
import crypto from 'crypto';
import { computeDependentPrice } from './dependent-prices.js';
import { prisma } from './prisma.js';

const DROM_SYNC_URL = 'https://baza.drom.ru/good/packet/api/sync';
const MAX_DATA_BYTES = 5 * 1024 * 1024; // лимит Дрома на один запрос

export interface DromBazaSyncSummary {
  products: number;  // выгружено позиций
  updated: number;   // принято Дромом
  deleted: number;   // снято с сайта (количество 0)
  packets: number;   // отправлено пакетов ≤ 5 МБ
  failed: number;    // пропущено без цены
  errors: string[];
}

/** Подпись запроса: sha512(API-ключа) в hex */
function dromAuth(apiKey: string): string {
  return crypto.createHash('sha512').update(apiKey, 'utf8').digest('hex');
}

/** Цена для выгрузки: активный вид цен с флагом for_drom либо розничный. Зависимые виды цен пересчитываются от базового. */
async function getDromPrice(productId: string, priceView: string): Promise<number | null> {
  const prices = await prisma.productPrice.findMany({ where: { productId }, include: { priceType: true } });
  // Подставляем вычисленные значения зависимых видов цен (строк в product_prices для них нет)
  const depTypes = await prisma.priceType.findMany({ where: { kind: 'dependent', isActive: true } });
  for (const dep of depTypes as any[]) {
    if (!dep.basePriceTypeId) continue;
    const base = prices.find((b: any) => b.priceTypeId === dep.basePriceTypeId);
    if (!base) continue;
    const value = computeDependentPrice(Number(base.price), dep);
    const existing = prices.find((x: any) => x.priceTypeId === dep.id);
    if (existing) existing.price = value as any;
    else prices.push({ productId, priceTypeId: dep.id, price: value, priceType: dep } as any);
  }
  if (priceView === 'for_drom') {
    const p = prices.find((x: any) => x.priceType.isActive && x.priceType.forDrom);
    return p ? p.price : null;
  }
  const retail = prices.find((x: any) => x.priceType.isActive && x.priceType.isRetail);
  return retail ? retail.price : (prices.length ? prices[0].price : null);
}

/** Свободный остаток по складам: сумма (quantity − reserved), отрицательное не уходит на сайт */
async function getDromQty(productId: string): Promise<number> {
  const stocks = await prisma.stockBalance.findMany({ where: { productId } });
  return stocks.reduce((sum: number, s: any) => sum + Math.max(0, s.quantity - s.reserved), 0);
}

/** CSV-данные синхронизации в формате прайс-листа Дром (разделитель «;») */
function buildDromCsv(rows: Array<{ name: string; description: string; price: number | null; qty: number }>): string {
  const esc = (v: string) => '"' + v.replace(/"/g, '""') + '"';
  const lines = ['Название;Описание;Цена;Количество'];
  for (const r of rows) {
    lines.push([esc(r.name), esc(r.description || ''), r.price != null ? String(r.price) : '', String(r.qty)].join(';'));
  }
  return lines.join('\r\n');
}

/** Отправка одного пакета данных; бросает Error с текстом ответа Дрома */
async function sendDromPacket(settings: { packetId: string; apiKey: string }, csv: string): Promise<void> {
  const form = new FormData();
  form.append('packetId', settings.packetId);
  form.append('auth', dromAuth(settings.apiKey));
  form.append('data', new Blob([csv], { type: 'text/csv' }), 'sync.csv');
  const res = await fetch(DROM_SYNC_URL, { method: 'POST', body: form });
  const text = await res.text();
  // Дром сообщает об ошибках телом ответа, HTTP-статус может остаться 200
  if (!res.ok || /PACKET_NOT_FOUND|AUTH_FAILED|EMPTY_REQUEST/i.test(text)) {
    throw new Error(`Дром BAZA отклонил запрос (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
}

/**
 * Инкрементальная синхронизация прайс-листа с baza.drom.ru.
 * productIds — только эти позиции (автосинк при изменении товара);
 * без аргумента — все активные товары с флагом syncToDromBaza.
 */
export async function syncDromBaza(productIds?: string[]): Promise<DromBazaSyncSummary> {
  const settings = await prisma.dromBazaSettings.findFirst();
  if (!settings || !settings.isActive || !settings.packetId || !settings.apiKey) {
    throw new Error('Дром BAZA не подключён: укажите id прайс-листа и API-ключ в настройках');
  }
  const summary: DromBazaSyncSummary = { products: 0, updated: 0, deleted: 0, packets: 0, failed: 0, errors: [] };
  const where: any = { syncToDromBaza: true };
  if (productIds?.length) where.id = { in: productIds };
  else where.isActive = true;
  const products = await prisma.product.findMany({ where, orderBy: { name: 'asc' } });
  summary.products = products.length;

  const rows: Array<{ name: string; description: string; price: number | null; qty: number }> = [];
  for (const p of products) {
    const qty = Math.round(await getDromQty(p.id));
    const price = qty > 0 ? await getDromPrice(p.id, settings.priceView) : null;
    if (qty > 0 && price == null) {
      summary.failed++;
      summary.errors.push('«' + p.name + '»: нет цены для выгрузки');
      continue;
    }
    if (qty <= 0) summary.deleted++;
    rows.push({ name: p.name, description: (p.description || '').slice(0, 3000), price, qty });
  }

  // Нарезка на пакеты ≤ 5 МБ (лимит Дрома на один запрос)
  let packet: typeof rows = [];
  let packetBytes = 0;
  const flush = async () => {
    if (!packet.length) return;
    await sendDromPacket(settings, buildDromCsv(packet));
    summary.packets++;
    summary.updated += packet.length;
    packet = [];
    packetBytes = 0;
  };
  for (const r of rows) {
    const lineBytes = Buffer.byteLength(JSON.stringify(r), 'utf8');
    if (packet.length && packetBytes + lineBytes > MAX_DATA_BYTES) await flush();
    packet.push(r);
    packetBytes += lineBytes;
  }
  await flush();

  await prisma.dromBazaSettings.update({
    where: { id: settings.id },
    data: {
      lastSyncAt: new Date(),
      lastSyncResult: `OK: отправлено ${summary.updated} позиций (снято: ${summary.deleted}, пакетов: ${summary.packets}, ошибок: ${summary.errors.length})`,
    },
  });
  return summary;
}

/** Автосинк одной позиции после изменения товара (fire-and-forget из routes/products) */
export function autoSyncDromBaza(productId: string): void {
  void (async () => {
    try {
      const s = await prisma.dromBazaSettings.findFirst();
      if (!s?.isActive || !s.autoSync || !s.packetId || !s.apiKey) return;
      await syncDromBaza([productId]);
    } catch (e: any) {
      console.error('[drom:auto-sync]', e?.message || e);
    }
  })();
}

/** Полный прайс CSV для обязательного обновления раз в 14 дней (кнопка в настройках) */
export async function buildDromBazaFullPrice(): Promise<string> {
  const settings = await prisma.dromBazaSettings.findFirst();
  const priceView = settings?.priceView || 'base';
  const products = await prisma.product.findMany({ where: { syncToDromBaza: true, isActive: true }, orderBy: { name: 'asc' } });
  const rows: Array<{ name: string; description: string; price: number | null; qty: number }> = [];
  for (const p of products) {
    const qty = Math.round(await getDromQty(p.id));
    const price = await getDromPrice(p.id, priceView);
    rows.push({ name: p.name, description: (p.description || '').slice(0, 3000), price, qty });
  }
  return buildDromCsv(rows);
}
