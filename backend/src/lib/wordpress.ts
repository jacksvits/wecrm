// Клиент WooCommerce REST API v3 для плагина «WordPress».
// Документация: https://woocommerce.github.io/woocommerce-rest-api-docs
// Аутентификация — Consumer Key / Consumer Secret (basic auth в URL, стандарт WC).
import { prisma } from './prisma.js';

export interface WpSettings {
  id: number;
  isActive: boolean;
  siteUrl: string;
  consumerKey: string;
  consumerSecret: string;
  warehouseId: string | null;
  pullProducts: boolean;
  pushProducts: boolean;
  syncPrice: boolean;
  syncStock: boolean;
  importOrders: boolean;
  orderStatusMap: string;
  descriptionTemplate: string;
  lastProductSyncAt: Date | null;
  lastOrderSyncAt: Date | null;
  updatedAt: Date;
}

export async function getWpSettings(): Promise<WpSettings | null> {
  return (await prisma.wordpressSettings.findUnique({ where: { id: 1 } })) as WpSettings | null;
}

// Базовый URL API магазина: https://site.com → https://site.com/wp-json/wc/v3
export function wooBaseUrl(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, '') + '/wp-json/wc/v3';
}

// Единый вызов API WooCommerce. method: GET|POST|PUT|DELETE
export async function wooApi(
  method: string,
  path: string,
  settings: Pick<WpSettings, 'siteUrl' | 'consumerKey' | 'consumerSecret'>,
  body?: any,
): Promise<any> {
  const base = wooBaseUrl(settings.siteUrl);
  const key = encodeURIComponent(settings.consumerKey);
  const secret = encodeURIComponent(settings.consumerSecret);
  const url = `${base}${path}${path.includes('?') ? '&' : '?'}consumer_key=${key}&consumer_secret=${secret}`;
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = data?.message || data?.error || text.slice(0, 300) || `HTTP ${res.status}`;
    throw new Error(`WooCommerce API ${res.status}: ${msg}`);
  }
  return data;
}

// Постраничное получение всех записей (WC пагинирует по 100, заголовок X-WP-TotalPages)
export async function wooListAll(
  path: string,
  settings: Pick<WpSettings, 'siteUrl' | 'consumerKey' | 'consumerSecret'>,
  maxPages = 50,
): Promise<any[]> {
  const out: any[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const res = await fetch(
      `${wooBaseUrl(settings.siteUrl)}${path}${sep}per_page=100&page=${page}&consumer_key=${encodeURIComponent(settings.consumerKey)}&consumer_secret=${encodeURIComponent(settings.consumerSecret)}`,
      { signal: AbortSignal.timeout(30000) },
    );
    const text = await res.text();
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { msg = JSON.parse(text)?.message ?? msg; } catch { /* не JSON */ }
      throw new Error(`WooCommerce API ${res.status}: ${msg}`);
    }
    const items: any[] = JSON.parse(text);
    out.push(...items);
    const totalPages = parseInt(res.headers.get('x-wp-totalpages') || '1', 10);
    if (page >= totalPages || items.length === 0) break;
  }
  return out;
}
