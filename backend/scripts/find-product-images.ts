/**
 * Массовый поиск картинок товаров по дилерским sitemap/поиску (без поисковиков).
 * tsx scripts/find-product-images.ts <tenantHost> [--limit N] [--dry] [--only-brand RE]
 * Лог: /tmp/find-images-<tenant>.jsonl (построчный JSON, можно докручивать)
 */
import { resolveTenantByHost, tenantContext, getTenantPrisma } from '../src/lib/tenant.js';
import { shopDirFor, shopUrlPrefix } from '../src/lib/shop-dir.js';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36';
const host = process.argv[2] || 'stihlpsk.welans.cc';
const arg = (n: string, d: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const LIMIT = Number(arg('--limit', '0'));
const DRY = process.argv.includes('--dry');
const ONLY = arg('--only-brand', '');
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const logFile = `/tmp/find-images-${host.split('.')[0]}.jsonl`;
const log = (o: any) => fs.appendFileSync(logFile, JSON.stringify(o) + '\n');

/* ---------- HTTP ---------- */
async function fetchText(url: string): Promise<{ text: string; finalUrl: string } | null> {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ru-RU,ru;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    return { text: await r.text(), finalUrl: r.url };
  } catch { return null; }
}
async function fetchBuf(url: string): Promise<Buffer | null> {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Referer': 'https://www.google.com/' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const b = Buffer.from(await r.arrayBuffer());
    return b.length > 8000 && b.length < 12 * 1024 * 1024 ? b : null;
  } catch { return null; }
}

/* ---------- индексы sitemap ---------- */
type Site = {
  name: string;
  brandRe: RegExp | null;
  urls: string[];
  load: () => Promise<string[]>;
  toPage?: (hit: string) => string;
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-zа-я0-9]/gi, '');
const TR: Record<string, string> = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya' };
const translit = (s: string) => s.toLowerCase().split('').map(ch => TR[ch] ?? ch).join('').replace(/[^a-z0-9]/g, '');

const SITES: Site[] = [
  {
    name: 'vihr', brandRe: /вихр/i,
    urls: [],
    load: async () => (await fetchText('https://vihr.ru/sitemap.xml'))?.text.match(/https:\/\/vihr\.ru\/products\/[^\s<"]+/g) || [],
  },
  {
    name: 'huter', brandRe: /huter/i,
    urls: [],
    load: async () => (await fetchText('https://huter.ru/sitemap.xml'))?.text.match(/https:\/\/huter\.ru\/products\/[^\s<"]+/g) || [],
  },
  {
    name: 'resanta', brandRe: /ресанта|resanta/i,
    urls: [],
    load: async () => {
      const t = (await fetchText('https://resanta.ru/sitemap-shop.xml'))?.text || '';
      const cats = (t.match(/https:\/\/resanta\.ru\/category\/[^\s<"]+/g) || []);
      const prods = new Set<string>();
      for (const c of cats) {
        const p = await fetchText(c.replace(/\/$/, '') + '/');
        if (!p) continue;
        for (const m of p.text.matchAll(/https:\/\/resanta\.ru\/([a-z0-9\-]+)\//g)) {
          const slug = m[1];
          if (slug && slug.includes('-') && !['category','about','contacts','news','delivery','catalog','brands','info','service','articles','cart','compare','search','login','signup','my','webasyst','shop','blog','tags','actions','actions','opt','help','privacy','terms','vacancy','sitemap','pricelist'].includes(slug)) prods.add('https://resanta.ru/' + slug + '/');
        }
        await new Promise(r => setTimeout(r, 200));
      }
      return [...prods];
    },
  },
  {
    name: 'eurolux', brandRe: /eurolux|евролюкс/i,
    urls: [],
    load: async () => {
      const t = (await fetchText('https://www.eurolux-russia.ru/sitemap-shop.xml'))?.text || '';
      const cats = (t.match(/https:\/\/resanta\.ru\/category\/[^\s<"]+/g) || []);
      const prods = new Set<string>();
      for (const c of cats) {
        const p = await fetchText(c.replace(/\/$/, '') + '/');
        if (!p) continue;
        for (const m of p.text.matchAll(/https:\/\/resanta\.ru\/([a-z0-9\-]+)\//g)) {
          const slug = m[1];
          if (slug && slug.includes('-') && !['category','about','contacts','news','delivery','catalog','brands','info','service','articles','cart','compare','search','login','signup','my','webasyst','shop','blog','tags','actions','actions','opt','help','privacy','terms','vacancy','sitemap','pricelist'].includes(slug)) prods.add('https://www.eurolux-russia.ru/' + slug + '/');
        }
        await new Promise(r => setTimeout(r, 200));
      }
      return [...prods];
    },
  },
  {
    name: 'sadteh', brandRe: null,
    urls: [],
    load: async () => {
      const bySlug = new Map<string, string>();
      for (const i of [1, 2, 3]) {
        const t = (await fetchText(`https://sadteh24.ru/sitemap-shop-${i}.xml`))?.text || '';
        for (const m of t.matchAll(/https:\/\/sadteh24\.ru\/[a-z]+\/product\/[^\s<"]+/g)) {
          const u = m[0].replace(/\/$/, '');
          const slug = u.split('/product/')[1] || '';
          if (/[a-zа-я]/i.test(slug) && !bySlug.has(slug)) bySlug.set(slug, u);
        }
      }
      return [...bySlug.values()];
    },
  },
  {
    name: 'champion', brandRe: /champion/i,
    urls: [],
    load: async () => {
      const t = (await fetchText('https://championtool.ru/sitemap.xml'))?.text || '';
      const all = t.match(/https:\/\/championtool\.ru\/[^\s<"]+/g) || [];
      const sections = new Set(['tehnika', 'catalog', 'about', 'news', 'contacts', 'service', 'gde-kupit', 'index.php']);
      return all.filter(u => { const seg = u.split('/')[3] || ''; return seg && !sections.has(seg) && !seg.includes('?'); });
    },
  },
];

/* ---------- живые поиски ---------- */
async function zubrCandidates(q: string): Promise<string[]> {
  const r = await fetchText(`https://www.zubr.ru/search/?q=${encodeURIComponent(q)}`);
  if (!r) return [];
  if (r.finalUrl !== `https://www.zubr.ru/search/?q=${encodeURIComponent(q)}` && r.finalUrl.includes('zubr.ru')) return [r.finalUrl];
  const m = r.text.match(/https?:\/\/(?:www\.)?zubr\.ru\/[a-z0-9\-\/]+\/?/gi) || [];
  return [...new Set(m.filter(u => u.split('/').filter(Boolean).length >= 4))].slice(0, 5);
}
async function stihlCandidates(q: string): Promise<string[]> {
  const r = await fetchText(`https://detal-v.ru/search/index.php?q=${encodeURIComponent(q)}`);
  if (!r) return [];
  const m = r.text.match(/href="(\/catalog\/[^"]+\/\d+\/)"/g) || [];
  return [...new Set(m.map(x => x.replace(/href="|"$/g, '')))].slice(0, 5).map(p => 'https://detal-v.ru' + p);
}

/* ---------- извлечение картинки со страницы ---------- */
function imageUrls(html: string): string[] {
  const wa = new Set<string>();
  for (const m of html.matchAll(/\/(wa-data\/public\/shop\/products\/[^"\s]+\.(?:jpg|jpeg|png))/gi)) {
    wa.add(('https://sadteh24.ru/' + m[1]).replace(/\.\d+@2x\./, '.750x0.').replace(/\.\d+x\d+\./, '.750x0.'));
  }
  const out = new Set<string>();
  for (const m of html.matchAll(/<meta[^>]+(?:property|name)="(?:og:image|twitter:image|image_src)"[^>]+content="([^"]+)"/gi)) out.add(m[1].replace(/&amp;/g, '&'));
  for (const m of html.matchAll(/<link[^>]+rel="image_src"[^>]+href="([^"]+)"/gi)) out.add(m[1].replace(/&amp;/g, '&'));
  for (const m of html.matchAll(/"image"\s*:\s*"([^"]+)"/g)) out.add(m[1].replace(/&amp;/g, '&'));
  for (const m of html.matchAll(/itemprop="image"[^>]+content="([^"]+)"/gi)) out.add(m[1].replace(/&amp;/g, '&'));
  const meta = [...out].map(u => u
    .replace('/media/cache/product_thumb/', '/')
    .replace(/\/pictures\/product\/middle\/(\d+)_middle\./, '/pictures/product/big/$1_big.'));
  return [...wa, ...meta];
}

async function whiteBgOk(buf: Buffer): Promise<boolean> {
  try {
    const meta = await sharp(buf).metadata();
    if (!meta.width || !meta.height || meta.width < 300 || meta.height < 300) return false;
    const w = meta.width, h = meta.height;
    let white = 0;
    for (const [x, y] of [[0, 0], [w - 24, 0], [0, h - 24], [w - 24, h - 24]]) {
      const s = await sharp(buf).extract({ left: Math.max(0, x), top: Math.max(0, y), width: Math.min(24, w), height: Math.min(24, h) }).stats();
      const [r, g, b] = s.channels.map(c => c.mean);
      if (r > 175 && g > 175 && b > 175) white++;
    }
    return white >= 3;
  } catch { return false; }
}

/* ---------- токены модели из названия ---------- */
function modelTokens(name: string, sku: string | null): string[] {
  const raw = new Set<string>();
  for (const m of name.matchAll(/[A-Za-zА-Яа-я]{1,7}[-\s]?\d[0-9A-Za-zА-Яа-я\-\/]{0,16}/g)) {
    const t = m[0].trim();
    if (/^(шт|см|мм|вт|об|квт|м3|лс|rpm|без|для|см3)$/i.test(t)) continue;
    if (norm(t).length >= 3) raw.add(t.split(/\s+/)[0] || t);
  }
  const bm = name.match(/(?:champion|зубр)\s+([A-ZА-Я0-9][\w\-/"]{1,15})/i);
  if (bm) raw.add(bm[1]);
  if (sku) raw.add(sku.trim());
  return [...raw];
}
const tokenKeys = (t: string) => {
  const ks = new Set<string>();
  const n = norm(t); if (n.length >= 4) ks.add(n);
  const tr = translit(t); if (tr.length >= 4) ks.add(tr);
  return [...ks];
};

/* ---------- привязка (как POST /:id/images) ---------- */
let ADMIN_ID = '';
async function attach(prisma: any, p: { id: string; article: string; source: string }, buf: Buffer, mime: string, srcUrl: string): Promise<string | null> {
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const fname = `${p.article}.${ext}`;
  const dir = shopDirFor(p.article, p.source || 'system');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, fname), buf);
  const url = `${shopUrlPrefix(p.article, p.source || 'system')}/${fname}`;
  const att = await prisma.fileAttachment.create({ data: {
    filename: fname, originalName: srcUrl.split('/').pop()?.slice(0, 120) || fname,
    mimeType: mime, size: buf.length, path: url,
    entityType: 'product', entityId: p.id, authorId: ADMIN_ID,
  } });
  await prisma.productImage.create({ data: { productId: p.id, attachmentId: att.id, url, sortOrder: 0 } });
  return url;
}

/* ---------- main ---------- */
async function main() {
  const tenant = await resolveTenantByHost(host);
  if (!tenant) throw new Error('tenant не найден: ' + host);
  console.log('tenant:', tenant.slug);
  for (const s of SITES) {
    const cache = `/tmp/img-index-${s.name}.json`;
    if (fs.existsSync(cache)) s.urls = JSON.parse(fs.readFileSync(cache, 'utf8'));
    else { s.urls = await s.load(); fs.writeFileSync(cache, JSON.stringify(s.urls)); }
    console.log(`index ${s.name}: ${s.urls.length} urls`);
  }

  await tenantContext.run(tenant, async () => {
    const prisma = getTenantPrisma(tenant.dbName) as any;
    const admin = await prisma.user.findFirst({ select: { id: true } });
    ADMIN_ID = admin?.id || '';
    const where: any = { kind: 'product', images: { none: {} } };
    if (ONLY) where.name = { contains: ONLY, mode: 'insensitive' };
    const products = await prisma.product.findMany({ where, select: { id: true, name: true, sku: true, article: true, source: true }, orderBy: { name: 'asc' }, take: LIMIT || 100000 });
    console.log('товаров без картинок:', products.length);
    let ok = 0, fail = 0, skipped = 0;
    for (let i = 0; i < products.length; i++) {
      const p = products[i];
      const hasBrand = SITES.some(x => x.brandRe && x.brandRe.test(p.name));
      const raws = hasBrand ? modelTokens(p.name, p.sku) : (p.sku ? [p.sku] : []);
      const tokens = [...new Set(raws.flatMap(tokenKeys))].sort((a, b) => b.length - a.length).slice(0, 8);
      let done: { buf: Buffer; mime: string; src: string } | null = null;
      // 1) sitemap-индексы (только сайты бренда из названия; для прочего — все)
      const eligible = SITES.filter(s => !s.brandRe || s.brandRe.test(p.name) || !SITES.some(x => x.brandRe && x.brandRe.test(p.name)));
      outer: for (const s of eligible) {
        for (const tok of tokens) {
          const hits = s.urls.filter(u => norm(u).includes(tok)).slice(0, 3);
          for (const hit of hits) {
            const page = await fetchText(hit);
            if (!page) continue;
            const titleM = page.text.match(/<title[^>]*>([^<]*)<\/title>/i);
            const titleN = norm(titleM ? titleM[1] : '');
            if (!tokens.some(k => k.length >= 4 && titleN.includes(k))) continue; // защита: модель должна быть в заголовке страницы
            for (const iu of imageUrls(page.text).slice(0, 6)) {
              const buf = await fetchBuf(iu);
              if (buf && (await whiteBgOk(buf))) { done = { buf, mime: 'image/jpeg', src: iu }; break outer; }
            }
          }
        }
      }
      // 2) ЗУБР — живой поиск
      if (!done && /зубр/i.test(p.name)) {
        for (const rt of raws) {
          for (const cu of await zubrCandidates(rt)) {
            const segs = norm(cu).split('/').filter(Boolean);
            const lastSeg = segs[segs.length - 1] || '';
            if (!tokens.some(k => k.length >= 4 && (norm(cu).includes(k) || lastSeg.startsWith(k)))) continue; // защита: модель или её семейство
            const page = await fetchText(cu);
            if (!page) continue;
            const imgs = [...imageUrls(page.text)];
            for (const m of page.text.matchAll(/(?:src|href)="(\/upload\/iblock\/[^"]+\.(?:jpg|jpeg|png|webp))/gi)) {
              if (!imgs.includes('https://zubr.ru' + m[1])) imgs.push('https://zubr.ru' + m[1]);
            }
            for (const iu of imgs.slice(0, 10)) {
              const buf = await fetchBuf(iu);
              if (buf && (await whiteBgOk(buf))) { done = { buf, mime: 'image/jpeg', src: iu }; break; }
            }
            if (done) break;
          }
          if (done) break;
        }
      }
      // 3) STIHL — живой поиск detal-v
      if (!done && /stihl|штиль/i.test(p.name)) {
        const model = (p.name.match(/\b(FS|MS|HS|BT|BR|SE|RE|MSE|RMA|FSA|HSA|BGA|KGA|RGA|RB)\s?[\w-]{1,10}/i)?.[0] || '').replace(/\s+/g, ' ');
        if (model) {
          for (const cu of await stihlCandidates(model)) {
            const page = await fetchText(cu);
            if (!page) continue;
            for (const iu of imageUrls(page.text).slice(0, 6)) {
              const buf = await fetchBuf(iu);
              if (buf && (await whiteBgOk(buf))) { done = { buf, mime: 'image/jpeg', src: iu }; break; }
            }
            if (done) break;
          }
        } else skipped++;
      }
      if (done) {
        if (!DRY) {
          try {
            const dbPath = await attach(prisma, p, done.buf, done.mime, done.src);
            ok++;
            log({ sku: p.sku, name: p.name.slice(0, 60), ok: true, src: done.src, path: dbPath });
          } catch (e: any) {
            fail++;
            log({ sku: p.sku, name: p.name.slice(0, 60), ok: false, error: String(e?.message || e).slice(0, 200), src: done.src });
          }
        } else {
          ok++;
          log({ sku: p.sku, name: p.name.slice(0, 60), ok: true, dry: true, src: done.src });
        }
      } else {
        fail++;
        log({ sku: p.sku, name: p.name.slice(0, 60), ok: false, tokens });
      }
      if ((i + 1) % 25 === 0) console.log(`progress ${i + 1}/${products.length} ok=${ok} fail=${fail} skipped=${skipped}`);
      await sleep(350);
    }
    console.log(`DONE ok=${ok} fail=${fail} skipped=${skipped} dry=${DRY}`);
  });
}
main().catch(e => { console.error('FATAL', e); process.exit(1); });
