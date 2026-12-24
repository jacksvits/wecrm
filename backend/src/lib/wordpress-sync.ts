// Логика синхронизации WordPress (WooCommerce): товары (включая картинки) и заказы.
// Используется роутами (ручные кнопки) и фоновым воркером (авто-синхронизация).
import fs from 'fs';
import path from 'path';
import { prisma } from './prisma.js';
import { getWpSettings, wooApi, wooListAll } from './wordpress.js';
import { generateUniqueArticle } from './article.js';
import { shopDirFor, shopUrlPrefix } from './shop-dir.js';

export interface SyncResult {
  stats: Record<string, number>;
  errors: string[];
}

// Настройки плагина: активны и заполнены ключи
async function requireSettings() {
  const s = await getWpSettings();
  if (!s || !s.isActive) throw new Error('Плагин «WordPress» не активен — включите интеграцию в настройках');
  if (!s.siteUrl || !s.consumerKey || !s.consumerSecret) throw new Error('Заполните адрес сайта и ключи REST API WooCommerce');
  return s;
}

// Вид цен для синхронизации с WooCommerce: с флагом forWordpress, иначе розничный
async function getWpPriceType() {
  return (
    (await prisma.priceType.findFirst({ where: { forWordpress: true, isActive: true }, orderBy: { sortOrder: 'asc' } })) ??
    (await prisma.priceType.findFirst({ where: { isRetail: true, isActive: true }, orderBy: { sortOrder: 'asc' } })) ??
    (await prisma.priceType.findFirst({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }))
  );
}

async function setProductPrice(productId: string, priceTypeId: string, price: number) {
  await prisma.productPrice.upsert({
    where: { productId_priceTypeId: { productId, priceTypeId } },
    update: { price },
    create: { productId, priceTypeId, price },
  });
}

async function getProductPrice(productId: string, priceTypeId: string): Promise<number> {
  const p = await prisma.productPrice.findUnique({ where: { productId_priceTypeId: { productId, priceTypeId } } });
  return p?.price ?? 0;
}

// Сводный остаток товара по всем складам (для выгрузки на сайт)
async function getStockTotal(productId: string): Promise<number> {
  const rows = await prisma.stockBalance.findMany({ where: { productId }, select: { quantity: true, reserved: true } });
  return rows.reduce((s, r) => s + Math.max((r.quantity ?? 0) - (r.reserved ?? 0), 0), 0);
}

// Шаблон описания: {{name}}, {{sku}}, {{description}} → текст; пустой шаблон = описание из карточки
function renderDescription(template: string, product: { name: string; sku: string | null; description: string | null }): string {
  const src = (template || '{{description}}')
    .replace(/\{\{name\}\}/g, product.name)
    .replace(/\{\{sku\}\}/g, product.sku ?? '')
    .replace(/\{\{description\}\}/g, product.description ?? '');
  return src.trim();
}

// Этапы берём из настроенных статусов сделок тенанта (а не из жёсткого списка)
async function dealStageNames(): Promise<{ names: Set<string>; fallback: string }> {
  const rows = await prisma.status.findMany({ where: { entityType: 'deal', isActive: true }, select: { name: true, isDefault: true } });
  return { names: new Set(rows.map(r => r.name)), fallback: rows.find(r => r.isDefault)?.name ?? rows[0]?.name ?? 'lead' };
}

// Скачать изображения товара WooCommerce в CRM (только если у товара ещё нет фото).
// Первое фото — <article>.<ext>, остальные — <article>-<n>.<ext> (как при загрузке вручную).
async function pullProductImages(product: { id: string; article: string | null; source: string }, images: any[], errors: string[]) {
  if (!Array.isArray(images) || !images.length) return 0;
  const existing = await prisma.productImage.count({ where: { productId: product.id } });
  if (existing > 0) return 0;
  let article = product.article;
  if (!article) {
    article = await generateUniqueArticle();
    await prisma.product.update({ where: { id: product.id }, data: { article } });
  }
  const author = await prisma.user.findFirst({ select: { id: true }, orderBy: { createdAt: 'asc' } });
  if (!author) return 0;
  const shopDir = shopDirFor(article, product.source);
  if (!fs.existsSync(shopDir)) fs.mkdirSync(shopDir, { recursive: true });
  let saved = 0;
  const list = images.filter((i: any) => i && typeof i.src === 'string' && /^https:\/\//i.test(i.src)).slice(0, 10);
  for (const [i, img] of list.entries()) {
    try {
      const resp = await fetch(img.src, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const mime = resp.headers.get('content-type')?.split(';')[0] || '';
      if (!mime.startsWith('image/')) throw new Error('не изображение');
      const buf = Buffer.from(await resp.arrayBuffer());
      if (!buf.length || buf.length > 10 * 1024 * 1024) throw new Error('пустое или >10 МБ');
      const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' } as any)[mime] || 'jpg';
      const filename = i === 0 ? `${article}.${ext}` : `${article}-${i}.${ext}`;
      fs.writeFileSync(path.join(shopDir, filename), buf);
      const originalName = String(img.name || img.src.split('/').pop()?.split('?')[0] || filename);
      const attachment = await prisma.fileAttachment.create({
        data: {
          entityType: 'product',
          entityId: product.id,
          filename,
          originalName,
          mimeType: mime,
          size: buf.length,
          path: `${shopUrlPrefix(article, product.source)}/${filename}`,
          authorId: author.id,
        },
      });
      await prisma.productImage.create({
        data: { productId: product.id, attachmentId: attachment.id, url: attachment.path, sortOrder: i },
      });
      saved++;
    } catch (e: any) {
      errors.push(`Фото ${i + 1} товара ${product.id}: ${e.message}`);
    }
  }
  return saved;
}

// Двусторонняя синхронизация товаров (сайт → CRM, CRM → сайт)
export async function syncProductsNow(): Promise<SyncResult> {
  const errors: string[] = [];
  const stats: Record<string, number> = { pulled: 0, pushed: 0, created: 0, updated: 0, images: 0, errors: 0 };
  const s = await requireSettings();
  const priceType = await getWpPriceType();
  if (!priceType) throw new Error('Нет активного вида цен для записи цен из сайта');

  // === ТЯНЕМ С САЙТА: товары WooCommerce → CRM (карточки, цены, остатки, фото) ===
  if (s.pullProducts) {
    const wooProducts = await wooListAll('/products?status=any', s);
    for (const w of wooProducts) {
      try {
        const sku: string = w.sku ?? '';
        let product = w.id ? await prisma.product.findFirst({ where: { wooProductId: w.id } }) : null;
        if (!product && sku) product = await prisma.product.findFirst({ where: { sku } });
        if (!product) {
          product = await prisma.product.create({
            data: {
              name: String(w.name ?? sku ?? `Товар с сайта #${w.id}`),
              sku: sku || null,
              source: 'wordpress',
              description: typeof w.description === 'string' ? w.description : null,
              wooProductId: w.id,
            },
          });
          stats.created++;
        } else {
          await prisma.product.update({ where: { id: product.id }, data: { wooProductId: w.id } });
        }
        if (s.syncPrice) await setProductPrice(product.id, priceType.id, Number(w.price ?? 0));
        if (s.syncStock && s.warehouseId) {
          const qty = Number(w.stock_quantity ?? 0);
          await prisma.stockBalance.upsert({
            where: { productId_warehouseId: { productId: product.id, warehouseId: s.warehouseId } },
            update: { quantity: qty },
            create: { productId: product.id, warehouseId: s.warehouseId, quantity: qty },
          });
        }
        // Картинки сайта → CRM (только если у товара в CRM ещё нет фото)
        stats.images += await pullProductImages(product as any, w.images ?? [], errors);
        await prisma.wordpressProductLink.upsert({
          where: { productId: product.id },
          update: { wooProductId: w.id, wooSku: sku, wooPrice: Number(w.price ?? 0), wooStock: Number(w.stock_quantity ?? 0), lastSyncAt: new Date() },
          create: { productId: product.id, wooProductId: w.id, wooSku: sku, wooPrice: Number(w.price ?? 0), wooStock: Number(w.stock_quantity ?? 0) },
        });
        stats.pulled++;
      } catch (e: any) {
        errors.push(`Товар #${w?.id}: ${e.message}`);
        stats.errors++;
      }
    }
  }

  // === ВЫГРУЖАЕМ НА САЙТ: отмеченные товары CRM → WooCommerce (цены, остатки) ===
  if (s.pushProducts) {
    const products = await prisma.product.findMany({ where: { syncToWordpress: true, kind: 'product' }, take: 500 });
    for (const p of products) {
      try {
        const sku = p.sku || p.article;
        if (!sku) { errors.push(`«${p.name}»: нет артикула/SKU — не выгружен`); stats.errors++; continue; }
        const price = priceType ? await getProductPrice(p.id, priceType.id) : 0;
        const stock = await getStockTotal(p.id);
        const payload: any = {
          name: p.name,
          sku,
          regular_price: String(price ?? 0),
          description: renderDescription(s.descriptionTemplate, p as any),
          status: 'publish',
          type: 'simple',
        };
        if (s.syncStock) payload.stock_quantity = Math.max(0, Math.round(stock));
        let wooId = p.wooProductId;
        if (!wooId) {
          const found = await wooApi('GET', `/products?sku=${encodeURIComponent(sku)}`, s);
          wooId = Array.isArray(found) && found.length ? found[0].id : null;
        }
        if (wooId) {
          await wooApi('PUT', `/products/${wooId}`, s, payload);
          stats.updated++;
        } else {
          const created = await wooApi('POST', '/products', s, payload);
          wooId = created?.id;
          stats.pushed++;
        }
        if (wooId) {
          await prisma.product.update({ where: { id: p.id }, data: { wooProductId: wooId, wooSyncedAt: new Date() } });
          await prisma.wordpressProductLink.upsert({
            where: { productId: p.id },
            update: { wooProductId: wooId, wooSku: sku, wooPrice: price, wooStock: stock, lastSyncAt: new Date() },
            create: { productId: p.id, wooProductId: wooId, wooSku: sku, wooPrice: price, wooStock: stock },
          });
        }
      } catch (e: any) {
        errors.push(`«${p.name}»: ${e.message}`);
        stats.errors++;
      }
    }
  }

  await prisma.wordpressSettings.update({ where: { id: 1 }, data: { lastProductSyncAt: new Date() } });
  return { stats, errors: errors.slice(0, 50) };
}

// Импорт заказов сайта в CRM (сделки + контакты)
export async function syncOrdersNow(after?: string): Promise<SyncResult> {
  const errors: string[] = [];
  const stats: Record<string, number> = { fetched: 0, imported: 0, updated: 0, skipped: 0, errors: 0 };
  const s = await requireSettings();
  let statusMap: Record<string, string> = {};
  try { statusMap = JSON.parse(s.orderStatusMap || '{}'); } catch { /* пусто */ }
  const afterIso = after ?? s.lastOrderSyncAt?.toISOString();
  const path = '/orders?status=any' + (afterIso ? `&modified_after=${encodeURIComponent(afterIso)}` : '');
  const orders = await wooListAll(path, s);
  stats.fetched = orders.length;

  for (const o of orders) {
    try {
      const existing = await prisma.wordpressOrder.findUnique({ where: { wooOrderId: o.id } });
      if (existing) {
        await prisma.wordpressOrder.update({
          where: { id: existing.id },
          data: { status: o.status ?? '', total: Number(o.total ?? 0), number: String(o.number ?? ''), raw: JSON.stringify(o).slice(0, 20000) },
        });
        stats.updated++;
        continue;
      }
      if (!s.importOrders) { stats.skipped++; continue; }

      const billing = o.billing ?? {};
      const customer = {
        name: `${billing.first_name ?? ''} ${billing.last_name ?? ''}`.trim() || 'Покупатель сайта',
        email: billing.email ?? '',
        phone: billing.phone ?? '',
        address: [billing.address_1, billing.city].filter(Boolean).join(', '),
      };
      let contact = null;
      if (customer.email) contact = await prisma.contact.findFirst({ where: { OR: [{ email: customer.email }, { emails: { has: customer.email } }] } });
      if (!contact && customer.phone) {
        const digits = customer.phone.replace(/\D/g, '');
        if (digits.length >= 10) contact = await prisma.contact.findFirst({ where: { OR: [{ phone: { contains: digits.slice(-10) } }, { phones: { hasSome: [customer.phone] } }] } });
      }
      if (!contact) {
        contact = await prisma.contact.create({
          data: {
            name: customer.name,
            email: customer.email || null,
            emails: customer.email ? [customer.email] : [],
            phone: customer.phone || null,
            phones: customer.phone ? [customer.phone] : [],
            description: `Клиент интернет-магазина (WordPress)\nАдрес: ${customer.address || '—'}`,
          },
        });
      }

      const items: any[] = [];
      for (const li of (o.line_items ?? [])) {
        let productId: string | null = null;
        const liSku: string = li.sku ?? '';
        if (liSku) {
          const p = await prisma.product.findFirst({ where: { sku: liSku } });
          if (p) productId = p.id;
        }
        items.push({ productId, sku: liSku, name: li.name ?? '', quantity: Number(li.quantity ?? 0), price: Number(li.total ?? 0) / Math.max(Number(li.quantity ?? 1), 1) });
      }

      const { names, fallback } = await dealStageNames();
      const stage = statusMap[o.status] && names.has(statusMap[o.status]) ? statusMap[o.status] : fallback;
      const deal = await prisma.deal.create({
        data: {
          title: `Сайт: заказ №${o.number ?? o.id}${customer.name ? ` — ${customer.name}` : ''}`,
          value: Math.round(Number(o.total ?? 0)),
          currency: String(o.currency ?? 'RUB'),
          stage,
          contactId: contact.id,
        },
      });
      await prisma.wordpressOrder.create({
        data: {
          wooOrderId: o.id,
          number: String(o.number ?? ''),
          status: o.status ?? '',
          total: Number(o.total ?? 0),
          currency: String(o.currency ?? 'RUB'),
          customer: JSON.stringify(customer),
          items: JSON.stringify(items),
          contactId: contact.id,
          dealId: deal.id,
          raw: JSON.stringify(o).slice(0, 20000),
        },
      });
      stats.imported++;
    } catch (e: any) {
      errors.push(`Заказ #${o?.number ?? o?.id}: ${e.message}`);
      stats.errors++;
    }
  }

  await prisma.wordpressSettings.update({ where: { id: 1 }, data: { lastOrderSyncAt: new Date() } });
  return { stats, errors: errors.slice(0, 50) };
}
