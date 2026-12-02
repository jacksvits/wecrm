/**
 * Пилотный поиск картинок товаров по дилерским сайтам (без поисковиков).
 * tsx backend/scripts/find-images-pilot.ts <tenantHost> <limit>
 */
import { resolveTenantByHost, withTenant } from '../src/lib/tenant.js';
import { getTenantPrisma } from '../src/lib/tenant.js';
import { shopDirFor, shopUrlPrefix } from '../src/lib/shop-dir.js';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36';
const host = process.argv[2] || 'stihlpsk.welans.cc';
const limit = Number(process.argv[3] || 20);

const BRANDS: { re: RegExp; sites: (q: string) => string[] }[] = [
  { re: /зубр/i, sites: (q) => [`https://www.zubr.ru/search/?q=${encodeURIComponent(q)}`] },
  { re: /huter/i, sites: (q) => [`https://huter.ru/search?q=${encodeURIComponent(q)}`] },
  { re: /вихр/i, sites: (q) => [`https://vihr.ru/?s=${encodeURIComponent(q)}`] },
];

function extractProductUrls(html: string, base: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/https?:\/\/[^"'\s<>]+/g)) {
    const u = m[0].replace(/&amp;/g, '&');
    if (/\/(products?|product|catalog)\//.test(u) && !u.includes('{{')) out.add(u.split('?')[0]);
  }
  for (const m of html.matchAll(/href="([^"]+)"/g)) {
    let u = m[1].replace(/&amp;/g, '&');
    if (u.startsWith('/')) u = new URL(base).origin + u;
    if (/^https?:\/\/.+\/(products?|catalog)\//.test(u) && !u.includes('{{') && !/catalog$|catalog\//.test(u.replace(/\/$/,''))) out.add(u.split('?')[0]);
  }
  return [...out].filter(u => !/\.(jpg|png|webp|css|js)(\?|$)/i.test(u)).slice(0, 8);
}

function extractImageUrls(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/<meta[^>]+(?:og:image|twitter:image)[^>]+content="([^"]+)"/gi)) out.add(m[1].replace(/&amp;/g, '&'));
  for (const m of html.matchAll(/"image"\s*:\s*"([^"]+)"/g)) out.add(m[1].replace(/&amp;/g, '&'));
  for (const m of html.matchAll(/"(?:url|src)"\s*:\s*"(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp))"/gi)) out.add(m[1].replace(/&amp;/g, '&'));
  return [...out];
}

async function whiteBgOk(buf: Buffer): Promise<boolean> {
  try {
    const img = sharp(buf).rotate();
    const meta = await img.metadata();
    if (!meta.width || !meta.height) return false;
    if (meta.width < 400 || meta.height < 400) return false;
    const w = meta.width, h = meta.height;
    const corners = [
      await sharp(buf).extract({ left: 0, top: 0, width: Math.min(24, w), height: Math.min(24, h) }).stats(),
      await sharp(buf).extract({ left: Math.max(0, w - 24), top: 0, width: Math.min(24, w), height: Math.min(24, h) }).stats(),
      await sharp(buf).extract({ left: 0, top: Math.max(0, h - 24), width: Math.min(24, w), height: Math.min(24, h) }).stats(),
      await sharp(buf).extract({ left: Math.max(0, w - 24), top: Math.max(0, h - 24), width: Math.min(24, w), height: Math.min(24, h) }).stats(),
    ];
    let white = 0;
    for (const s of corners) {
      const [r, g, b] = s.channels.map(c => c.mean);
      if (r > 235 && g > 235 && b > 235) white++;
    }
    return white >= 3;
  } catch { return false; }
}

async function fetchHtml(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ru-RU,ru;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(12000) });
    if (!r.ok) return null;
    return await r.text();
  } catch { return null; }
}

async function fetchBuf(url: string): Promise<Buffer | null> {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const b = Buffer.from(await r.arrayBuffer());
    return b.length > 10000 && b.length < 10 * 1024 * 1024 ? b : null;
  } catch { return null; }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function main() {
  const tenant = await resolveTenantByHost(host);
  if (!tenant) throw new Error('tenant не найден');
  await withTenant(tenant, async () => {
    const prisma = getTenantPrisma(tenant.dbName) as any;
    const brandRes = [
      /зубр/i, /huter/i, /вихр/i,
    ];
    const products: any[] = [];
    for (const bre of brandRes) {
      const found = await prisma.product.findMany({
        where: { kind: 'product', images: { none: {} }, name: { contains: bre.source.replace(/\\/g, ''), mode: 'insensitive' } },
        select: { id: true, name: true, sku: true, article: true, source: true },
        take: 4,
      });
      products.push(...found);
    }
    let done = 0;
    const report: any[] = [];
    for (const p of products) {
      if (done >= limit) break;
      const q = p.sku || p.name.slice(0, 40);
      const brand = BRANDS.find(b => b.re.test(p.name));
      const searchUrls = brand ? brand.sites(q) : [];
      let found: Buffer | null = null;
      let foundUrl = '';
      for (const su of searchUrls) {
        const shtml = await fetchHtml(su);
        if (!shtml) continue;
        const urls = extractProductUrls(shtml, su);
        for (const pu of urls.slice(0, 5)) {
          const phtml = await fetchHtml(pu);
          if (!phtml) continue;
          for (const iu of extractImageUrls(phtml).slice(0, 6)) {
            const buf = await fetchBuf(iu);
            if (buf && await whiteBgOk(buf)) { found = buf; foundUrl = iu; break; }
          }
          if (found) break;
        }
        if (found) break;
      }
      report.push({ sku: p.sku, name: p.name.slice(0, 50), brand: brand ? 'Y' : '-', ok: !!found, url: foundUrl.slice(0, 90) });
      if (found) done++;
      await sleep(400);
    }
    console.log(JSON.stringify(report, null, 1));
  });
}
main().catch(e => { console.error('FATAL', e); process.exit(1); });
