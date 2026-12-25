import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { computeCart, findContactByIdentity, getActiveCampaigns, maxSpendablePoints } from '../lib/discount-calc.js';

// Публичные эндпоинты скидок и баллов витрины — БЕЗ authMiddleware (покупатели без входа в CRM).
const router = Router();

router.get('/settings', async (_req, res) => {
  try {
    const rows = await prisma.$queryRawUnsafe(`SELECT slider_style, card_style FROM vitrine_promo_settings WHERE id = 'default'`) as any[];
    const allowed = ['gloss', 'neumorph', 'coverflow', 'glass', 'luxury', 'stack'];
    const cardAllowed = ['aurora', 'neumorph', 'glass', 'ticket', 'editorial', 'neon'];
    const st = rows?.[0]?.slider_style || 'gloss';
    const cs = rows?.[0]?.card_style || 'aurora';
    res.json({ sliderStyle: allowed.includes(st) ? st : 'gloss', cardStyle: cardAllowed.includes(cs) ? cs : 'aurora' });
  } catch {
    res.json({ sliderStyle: 'gloss', cardStyle: 'aurora' });
  }
});

router.get('/campaigns', async (_req, res) => {
  try {
    const list = await getActiveCampaigns(prisma);
    res.json(list.map((c: any) => ({
      id: c.id, title: c.title, kind: c.kind, valueType: c.valueType, value: c.value,
      promoCode: c.promoCode, productIds: c.productIds, categoryId: c.categoryId,
      minOrderSum: c.minOrderSum, cashbackPercent: c.cashbackPercent,
      endAt: c.endAt, description: c.description,
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post('/cart-calc', async (req, res) => {
  try {
    const b: any = req.body || {};
    const calc = await computeCart(prisma, { items: Array.isArray(b.items) ? b.items : [], promoCode: b.promoCode });
    let walletBalance = 0;
    const contact = await findContactByIdentity(prisma, b.phone, b.email);
    if (contact) {
      const w = await prisma.contactWallet.findUnique({ where: { contactId: contact.id } });
      walletBalance = w?.balance ?? 0;
    }
    const maxPoints = maxSpendablePoints(calc.totalBeforePoints, walletBalance);
    res.json({ ...calc, walletBalance, maxSpendPoints: maxPoints, contactFound: !!contact });
  } catch (e: any) {
    console.error('[vitrine-promo:cart-calc]', e);
    res.status(500).json({ error: e.message });
  }
});

router.post('/checkout', async (req, res) => {
  const b: any = req.body || {};
  const items = Array.isArray(b.items) ? b.items.filter((i: any) => i && i.productId && Number(i.quantity) > 0) : [];
  if (!items.length) return res.status(400).json({ error: 'Корзина пуста' });
  const phone = String(b.phone || '').trim() || null;
  const email = String(b.email || '').trim().toLowerCase() || null;
  if (!phone && !email) return res.status(400).json({ error: 'Укажите телефон или email — по ним привязывается кошелёк баллов' });

  try {
    let contact = await findContactByIdentity(prisma, phone, email);
    if (!contact) {
      contact = await prisma.contact.create({
        data: {
          name: String(b.name || '').trim() || phone || email || 'Покупатель',
          phone, email, phones: phone ? [phone] : [], emails: email ? [email] : [],
        },
      });
    } else {
      // Дополняем недостающие телефон/email у найденного контакта
      const patch: any = {};
      if (phone && !contact.phone) { patch.phone = phone; patch.phones = [...(contact.phones || []), phone]; }
      if (email && !contact.email) { patch.email = email; patch.emails = [...(contact.emails || []), email]; }
      if (Object.keys(patch).length) await prisma.contact.update({ where: { id: contact.id }, data: patch });
    }

    const calc = await computeCart(prisma, { items, promoCode: b.promoCode });
    const wallet = await prisma.contactWallet.findUnique({ where: { contactId: contact.id } });
    const balanceBefore = wallet?.balance ?? 0;
    const wantPoints = Number(b.usePoints ?? 0) || 0;
    const pointsSpent = Math.min(maxSpendablePoints(calc.totalBeforePoints, balanceBefore), Math.max(0, Math.round(wantPoints * 100) / 100));
    const finalTotal = Math.max(0, Math.round((calc.totalBeforePoints - pointsSpent) * 100) / 100);
    const earnedPoints = Math.round(finalTotal * (calc.cashbackPercent / 100) * 100) / 100;

    // Склад: если не выбран явно — подбираем активный склад, где есть свободный остаток ВСЕХ позиций
    let whId = b.warehouseId as string | undefined;
    if (!whId) {
      const whs = await prisma.warehouse.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
      for (const w of whs) {
        const balances = await prisma.stockBalance.findMany({ where: { warehouseId: w.id, productId: { in: items.map((i: any) => i.productId) } } });
        const svcIds = new Set((await prisma.product.findMany({ where: { id: { in: items.map((i: any) => i.productId) }, kind: 'service' }, select: { id: true } })).map((x: any) => x.id));
        const ok = items.every((it: any) => {
          if (svcIds.has(it.productId)) return true;
          const st = balances.find((x: any) => x.productId === it.productId);
          return st ? (st.quantity - st.reserved) >= Number(it.quantity) : false;
        });
        if (ok) { whId = w.id; break; }
      }
      if (!whId) return res.status(400).json({ error: 'Ни на одном активном складе нет достаточного остатка по всем позициям корзины' });
    }
    if (!whId) return res.status(400).json({ error: 'Склад не найден' });
    const PAYMENT_METHODS = ['cash', 'card', 'invoice', 'postpone'];
    const pm = PAYMENT_METHODS.includes(b.paymentMethod) ? b.paymentMethod : null;
    const notes = [
      b.comment ? String(b.comment) : '',
      calc.discountSum > 0 ? `Скидка по акциям: −${calc.discountSum} ₽` : '',
      pointsSpent > 0 ? `Списано баллов: ${pointsSpent}` : '',
      earnedPoints > 0 ? `Начислено баллов: ${earnedPoints} (${calc.cashbackPercent}%)` : '',
    ].filter(Boolean).join('\n');

    const result = await prisma.$transaction(async (tx) => {
      const kinds = new Map(
        (await tx.product.findMany({ where: { id: { in: items.map((i: any) => i.productId) } }, select: { id: true, kind: true, name: true } }))
          .map((p: any) => [p.id, p]),
      );
      for (const it of items) {
        const prod: any = kinds.get(it.productId);
        if (prod?.kind === 'service') continue;
        const stock = await tx.stockBalance.findFirst({ where: { productId: it.productId, warehouseId: whId } });
        const free = (stock?.quantity ?? 0) - (stock?.reserved ?? 0);
        if (Number(it.quantity) > free) throw new Error(`Недостаточно остатка: ${prod?.name || ''} (свободно ${free})`);
      }
      const last = await tx.sale.findFirst({ orderBy: { number: 'desc' } });
      const number = (last?.number ?? 0) + 1;
      const s = await tx.sale.create({
        data: {
          number, contactId: contact.id, warehouseId: whId, comment: notes || null, paymentMethod: pm,
          total: finalTotal, discountSum: calc.discountSum, pointsSpent, pointsEarned: earnedPoints,
          promoCode: b.promoCode ? String(b.promoCode).trim() : null,
        },
      });
      for (const l of calc.lines) {
        await tx.saleItem.create({ data: { saleId: s.id, productId: l.productId, quantity: l.quantity, price: l.unitPrice, sum: l.lineTotal } });
        if (l.kind !== 'service') {
          await tx.stockBalance.updateMany({ where: { productId: l.productId, warehouseId: whId }, data: { quantity: { decrement: l.quantity } } });
        }
      }
      // Кошелёк: списание и начисление отдельными записями журнала
      const w = await tx.contactWallet.upsert({
        where: { contactId: contact.id }, create: { contactId: contact.id, balance: 0 }, update: {},
      });
      let bal = w.balance;
      if (pointsSpent > 0) {
        bal = Math.round((bal - pointsSpent) * 100) / 100;
        await tx.walletTransaction.create({ data: { contactId: contact.id, amount: -pointsSpent, reason: 'spend', saleId: s.id, comment: `Оплата заказа №${number} баллами` } });
      }
      if (earnedPoints > 0) {
        bal = Math.round((bal + earnedPoints) * 100) / 100;
        await tx.walletTransaction.create({ data: { contactId: contact.id, amount: earnedPoints, reason: 'cashback', campaignId: calc.appliedCampaignIds[0] || null, saleId: s.id, comment: `Кэшбэк ${calc.cashbackPercent}% по заказу №${number}` } });
      }
      if (pointsSpent > 0 || earnedPoints > 0) {
        await tx.contactWallet.update({ where: { id: w.id }, data: { balance: bal } });
      }
      if (calc.appliedCampaignIds.length) {
        await tx.discountCampaign.updateMany({ where: { id: { in: calc.appliedCampaignIds } }, data: { usedCount: { increment: 1 } } });
      }
      return { saleId: s.id, number, balanceAfter: bal };
    }, { timeout: 20000 });

    res.json({
      id: result.saleId, number: result.number, total: finalTotal,
      totalBefore: calc.totalBeforePoints, discountSum: calc.discountSum,
      pointsSpent, pointsEarned: earnedPoints, walletBalance: result.balanceAfter,
      contactId: contact.id,
    });
  } catch (e: any) {
    console.error('[vitrine-promo:checkout]', e);
    res.status(400).json({ error: e.message || 'Ошибка оформления заказа' });
  }
});

export default router;
