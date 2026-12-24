import { prisma } from './prisma.js';
import { attachDependentPrices } from './dependent-prices.js';

const round2 = (n: number) => Math.round(n * 100) / 100;
const digits = (s: string) => (s || '').replace(/\D/g, '');

export interface CartItemIn { productId: string; quantity: number }

// Поиск контакта по телефону (последние 10 цифр) или email (без учёта регистра)
export async function findContactByIdentity(client: any, phone?: string | null, email?: string | null) {
  const or: any[] = [];
  const em = (email || '').trim().toLowerCase();
  if (em) {
    or.push({ email: { equals: em, mode: 'insensitive' } }, { emails: { has: em } });
  }
  const phDigits = digits(phone || '');
  if (phDigits.length >= 6) {
    const last10 = phDigits.slice(-10);
    or.push({ phone: { contains: last10 } });
  }
  if (!or.length) return null;
  let contact = await client.contact.findFirst({ where: { OR: or }, orderBy: { createdAt: 'desc' } });
  if (!contact && phDigits.length >= 10) {
    // Дополнительно ищем по массиву phones (форматированные номера)
    const rows = await client.$queryRawUnsafe(
      `SELECT * FROM contacts WHERE EXISTS (SELECT 1 FROM unnest(phones) p WHERE regexp_replace(p, '\\D', '', 'g') LIKE $1) LIMIT 1`,
      `%${phDigits.slice(-10)}`,
    ) as any[];
    if (rows?.length) contact = rows[0];
  }
  return contact;
}

export async function getActiveCampaigns(client: any = prisma) {
  const list = await client.discountCampaign.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
  });
  const now = Date.now();
  return list.filter((c: any) => {
    if (c.startAt && new Date(c.startAt).getTime() > now) return false;
    if (c.endAt && new Date(c.endAt).getTime() < now) return false;
    if (c.limitUses != null && c.usedCount >= c.limitUses) return false;
    return true;
  });
}

function buildChildrenMap(cats: { id: string; parentId: string | null }[]) {
  const map = new Map<string, string[]>();
  for (const c of cats) {
    const p = c.parentId || '';
    if (!map.has(p)) map.set(p, []);
    map.get(p)!.push(c.id);
  }
  return map;
}

function subtreeIds(rootId: string, children: Map<string, string[]>): Set<string> {
  const out = new Set<string>([rootId]);
  const stack = [rootId];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const ch of children.get(cur) || []) {
      if (!out.has(ch)) { out.add(ch); stack.push(ch); }
    }
  }
  return out;
}

// Расчёт корзины: скидка на позицию — максимальная из подходящих (products / category / промокод-%),
// скидки от суммы заказа (order_sum и фикс. промокод) не суммируются — берётся максимальная.
export async function computeCart(client: any, input: { items: CartItemIn[]; promoCode?: string | null }) {
  const promoCode = (input.promoCode || '').trim();
  const items = (input.items || []).filter(i => i && i.productId && Number(i.quantity) > 0);
  const [campaigns, categories] = await Promise.all([
    getActiveCampaigns(client),
    client.productCategory.findMany({ select: { id: true, parentId: true } }),
  ]);
  const children = buildChildrenMap(categories);
  const subtreeCache = new Map<string, Set<string>>();
  const inCategory = (catId: string | null | undefined, rootId?: string | null) => {
    if (!rootId) return true;
    if (!catId) return false;
    if (!subtreeCache.has(rootId)) subtreeCache.set(rootId, subtreeIds(rootId, children));
    return subtreeCache.get(rootId)!.has(catId);
  };

  const productIds = [...new Set(items.map(i => i.productId))];
  const products = productIds.length ? await client.product.findMany({
    where: { id: { in: productIds } },
    include: { prices: { include: { priceType: { select: { label: true } } } } },
  }) : [];
  await attachDependentPrices(products as any);
  const flaggedRows = await client.$queryRawUnsafe(`SELECT id FROM price_types WHERE for_vitrine = true`) as any[];
  const flaggedIds = new Set((flaggedRows || []).map(r => r.id));
  const prodMap = new Map<string, any>(products.map((p: any) => [p.id, p]));

  const basePriceOf = (p: any) => {
    const all = (p?.prices || []).filter((x: any) => Number(x.price) > 0).sort((a: any, b: any) => Number(a.price) - Number(b.price));
    const fl = all.filter((x: any) => flaggedIds.has(x.priceTypeId));
    return Number((fl.length ? fl : all)[0]?.price ?? 0);
  };

  const codeUp = promoCode.toUpperCase();
  const promoCampaigns = promoCode
    ? campaigns.filter((c: any) => c.kind === 'promocode' && c.promoCode && String(c.promoCode).trim().toUpperCase() === codeUp)
    : [];
  const promoMatched = promoCampaigns.length > 0;

  // Область действия промокода: категории (categoryIds / старое categoryId) и/или конкретные товары (productIds).
  // Если ограничения не выбраны — действует на всю корзину. Категории включают подкатегории.
  const promoCatList = (c: any): string[] => (Array.isArray(c.categoryIds) && c.categoryIds.length ? c.categoryIds : (c.categoryId ? [c.categoryId] : []));
  const promoHasScope = (c: any) => promoCatList(c).length > 0 || (Array.isArray(c.productIds) && c.productIds.length > 0);
  const promoCoversItem = (c: any, pid: string, catId?: string | null) => {
    if (!promoHasScope(c)) return true;
    const prodOk = Array.isArray(c.productIds) && c.productIds.includes(pid);
    const catOk = promoCatList(c).some((cid: string) => inCategory(catId, cid));
    return prodOk || catOk;
  };

  const lineDiscounts = new Map<string, { amount: number; campaignId: string; campaignTitle: string }>();
  for (const it of items) {
    const p = prodMap.get(it.productId);
    const qty = Number(it.quantity);
    const basePrice = basePriceOf(p);
    const lineBase = round2(basePrice * qty);
    let best: { amount: number; campaignId: string; campaignTitle: string } | null = null;
    for (const c of campaigns) {
      let applies = false;
      if (c.kind === 'products') {
        applies = Array.isArray(c.productIds) && c.productIds.includes(it.productId);
      } else if (c.kind === 'category') {
        applies = inCategory(p?.categoryId, c.categoryId);
      } else if (c.kind === 'promocode' && promoCampaigns.some((pc: any) => pc.id === c.id) && c.valueType === 'percent') {
        applies = promoCoversItem(c, it.productId, p?.categoryId);
      }
      if (!applies) continue;
      const amount = c.valueType === 'percent'
        ? round2(lineBase * Math.min(Number(c.value) || 0, 100) / 100)
        : round2(Math.min(lineBase, (Number(c.value) || 0) * qty));
      if (amount > 0 && (!best || amount > best.amount)) {
        best = { amount, campaignId: c.id, campaignTitle: c.title };
      }
    }
    if (best) lineDiscounts.set(it.productId, best);
  }

  const subtotal = round2(items.reduce((s, it) => s + basePriceOf(prodMap.get(it.productId)) * Number(it.quantity), 0));
  const lines = items.map(it => {
    const p = prodMap.get(it.productId);
    const qty = Number(it.quantity);
    const basePrice = basePriceOf(p);
    const ld = lineDiscounts.get(it.productId);
    const lineBase = round2(basePrice * qty);
    const disc = ld?.amount || 0;
    return {
      productId: it.productId, name: p?.name || '', unit: p?.unit || 'шт', kind: p?.kind || 'product',
      quantity: qty, basePrice, lineBase, lineDiscount: disc, adjusted: round2(lineBase - disc),
      unitPrice: basePrice, lineTotal: round2(lineBase - disc),
      discountPercent: lineBase > 0 ? Math.round((disc / lineBase) * 100) : 0,
      campaignId: ld?.campaignId || null, campaignTitle: ld?.campaignTitle || null,
    };
  });
  const afterLine = round2(lines.reduce((s, l) => s + l.adjusted, 0));

  // Скидки от суммы заказа: order_sum по порогу и фиксированный промокод — берём максимальную
  let orderDisc: { amount: number; campaignId: string | null; eligibleIds: Set<string> | null } = { amount: 0, campaignId: null, eligibleIds: null };
  const allLineIds = new Set(lines.map(l => l.productId));
  for (const c of campaigns) {
    let amount = 0;
    let eligIds: Set<string> | null = null;
    if (c.kind === 'order_sum') {
      if (c.minOrderSum != null && afterLine < Number(c.minOrderSum)) continue;
      amount = c.valueType === 'percent' ? round2(afterLine * Math.min(Number(c.value) || 0, 100) / 100) : round2(Math.min(afterLine, Number(c.value) || 0));
      eligIds = null;
    } else if (c.kind === 'promocode' && promoCampaigns.some((pc: any) => pc.id === c.id) && c.valueType === 'fixed') {
      const covered = new Set(lines.filter(l => promoCoversItem(c, l.productId, prodMap.get(l.productId)?.categoryId)).map(l => l.productId));
      const eligBase = round2(lines.filter(l => covered.has(l.productId)).reduce((s, l) => s + l.adjusted, 0));
      if (eligBase <= 0) continue;
      amount = round2(Math.min(eligBase, Number(c.value) || 0));
      eligIds = covered;
    } else continue;
    if (amount > orderDisc.amount) orderDisc = { amount, campaignId: c.id, eligibleIds: eligIds };
  }

  if (orderDisc.amount > 0 && afterLine > 0) {
    // Распределяем скидку заказа пропорционально по позициям, к которым она относится
    const targetLines = lines.filter(l => !orderDisc.eligibleIds || orderDisc.eligibleIds.has(l.productId));
    const targetSum = targetLines.reduce((s, l) => s + l.adjusted, 0) || afterLine;
    let allocated = 0;
    targetLines.forEach((l, idx) => {
      const share = idx === targetLines.length - 1 ? round2(orderDisc.amount - allocated) : round2(orderDisc.amount * (l.adjusted / targetSum));
      allocated = round2(allocated + share);
      l.lineTotal = Math.max(0, round2(l.lineTotal - share));
      l.unitPrice = l.quantity > 0 ? Number((l.lineTotal / l.quantity).toFixed(2)) : 0;
      l.discountPercent = l.lineBase > 0 ? Math.round(((l.lineBase - l.lineTotal) / l.lineBase) * 100) : 0;
    });
  } else {
    lines.forEach(l => { l.unitPrice = l.quantity > 0 ? Number((l.lineTotal / l.quantity).toFixed(2)) : 0; });
  }

  const totalBeforePoints = round2(lines.reduce((s, l) => s + l.lineTotal, 0));
  const appliedIds = new Set<string>();
  lines.forEach(l => { if (l.campaignId && l.lineDiscount > 0) appliedIds.add(l.campaignId); });
  if (orderDisc.campaignId && orderDisc.amount > 0) appliedIds.add(orderDisc.campaignId);
  // Для кэшбэка учитываем применённые кампании скидок; если скидок не было — кампании с кэшбэком,
  // охватывающие позиции заказа (кэшбэк может работать и без скидки)
  if (!appliedIds.size) {
    for (const c of campaigns) {
      if (!c.cashbackPercent || c.cashbackPercent <= 0) continue;
      if (c.kind === 'promocode') continue; // кэшбэк промокода только при применённом коде
      const hit = lines.some(l => (c.kind === 'products' && c.productIds?.includes(l.productId)) || (c.kind === 'category' && inCategory(prodMap.get(l.productId)?.categoryId, c.categoryId)) || c.kind === 'order_sum');
      if (hit) appliedIds.add(c.id);
    }
  }
  let cashbackPercent = 0;
  for (const c of campaigns) {
    if (appliedIds.has(c.id) && Number(c.cashbackPercent) > cashbackPercent) cashbackPercent = Number(c.cashbackPercent);
  }
  const discountSum = round2(subtotal - totalBeforePoints);
  // Проверяем, попала ли хоть одна позиция под ограничения промокода (иначе покажем понятную причину)
  let promoScopeMiss = false;
  if (promoCode && promoMatched && promoCampaigns.length) {
    const anyCovers = lines.some(l => promoCampaigns.some((pc: any) => promoCoversItem(pc, l.productId, prodMap.get(l.productId)?.categoryId)));
    promoScopeMiss = !anyCovers;
  }
  return {
    lines, subtotal, discountSum, totalBeforePoints, cashbackPercent,
    appliedCampaignIds: [...appliedIds],
    promoMatched,
    promoScopeMiss,
    promoError: promoCode
      ? (!promoMatched ? 'Промокод не найден или неактивен' : (promoScopeMiss ? 'Этот промокод действует только на определённые товары или категории — в вашей корзине их сейчас нет' : null))
      : null,
  };
}

export const maxSpendablePoints = (totalBeforePoints: number, balance: number) =>
  Math.max(0, Math.min(round2(balance), Math.floor(round2(totalBeforePoints) * 0.5 * 100) / 100));
