import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma.js';
import { authMiddleware } from '../middleware/auth.js';
import { buildSalePdf } from '../lib/sale-pdf.js';
import { amountToWords, buildPkoPdf, formatDate } from '../lib/pko.js';
import { buildAktPdf, buildUpdPdf, buildUpdXml } from '../lib/akt-upd.js';
import { currentTenant, uploadsRoot } from '../lib/tenant.js';
import { getSalePrefix, formatSaleNumber } from '../lib/number-prefixes.js';

const router = Router();
router.use(authMiddleware);

// Список продаж (реализаций): на чьё имя, какие товары, на какую сумму
router.get('/', async (req: any, res) => {
  // Админ и менеджер видят все заказы, остальные — только свои
  const isPrivileged = ['admin', 'manager'].includes(req.user?.role) || !!req.user?.stockAccess;
  const list = await prisma.sale.findMany({
    where: isPrivileged ? {} : { userId: req.user?.id },
    orderBy: { number: 'desc' },
    include: { contact: true, warehouse: true, user: true, items: { include: { product: true } } },
  });
  res.json(list);
});

// Создание продажи из корзины витрины: проверка остатков, списание (реализация),
// номер автоинкремент. Оплата (интернет-эквайринг) подключается позже —
// поля status/paymentMethod/paymentId/paidAt зарезервированы.
router.post('/', async (req: any, res) => {
  const { contactId, warehouseId, comment, items, paymentMethod } = req.body || {};
  if (!Array.isArray(items) || !items.length) {
    return res.status(400).json({ error: 'Позиции обязательны' });
  }
  // Контрагент не выбран — подставляем личный контакт автора продажи (ищем по e-mail, иначе создаём)
  let resolvedContactId = contactId;
  if (!resolvedContactId) {
    const email = req.user?.email;
    let personal = email
      ? await prisma.contact.findFirst({ where: { OR: [{ email }, { emails: { has: email } }] } })
      : null;
    if (!personal) {
      personal = await prisma.contact.create({
        data: { name: req.user?.name || 'Пользователь', email: email || null, emails: email ? [email] : [] },
      });
    }
    resolvedContactId = personal.id;
  }
  const PAYMENT_METHODS = ['cash', 'card', 'invoice', 'postpone'];
  const pm = PAYMENT_METHODS.includes(paymentMethod) ? paymentMethod : null;
  const whId = warehouseId || (await prisma.warehouse.findFirst())?.id;
  if (!whId) return res.status(400).json({ error: 'Склад не найден' });

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Виды позиций: услуги не требуют остатка и не списываются со склада
      const kinds = new Map(
        (await tx.product.findMany({ where: { id: { in: items.map((i: any) => i.productId) } }, select: { id: true, kind: true } }))
          .map((p) => [p.id, p.kind]),
      );
      for (const it of items) {
        if (kinds.get(it.productId) === 'service') continue;
        const stock = await tx.stockBalance.findFirst({
          where: { productId: it.productId, warehouseId: whId },
        });
        const free = (stock?.quantity ?? 0) - (stock?.reserved ?? 0);
        if (it.quantity > free) {
          const p = await tx.product.findUnique({ where: { id: it.productId } });
          throw new Error(`Недостаточно остатка: ${p?.name} (свободно ${free} ${p?.unit || ''})`);
        }
      }
      const last = await tx.sale.findFirst({ orderBy: { number: 'desc' } });
      const number = (last?.number ?? 0) + 1;
      let total = 0;
      const s = await tx.sale.create({
        data: { number, contactId: resolvedContactId, warehouseId: whId, userId: req.user?.id, comment, paymentMethod: pm, total: 0 },
      });
      for (const it of items) {
        const sum = it.quantity * it.price;
        total += sum;
        await tx.saleItem.create({
          data: { saleId: s.id, productId: it.productId, quantity: it.quantity, price: it.price, sum },
        });
        // Реализация: списываем товар со склада (в отличие от резерва, где инкремент reserved).
        // Услуги складского учёта не ведут — списание пропускаем
        if (kinds.get(it.productId) !== 'service') {
          await tx.stockBalance.updateMany({
            where: { productId: it.productId, warehouseId: whId },
            data: { quantity: { decrement: it.quantity } },
          });
        }
      }
      return tx.sale.update({
        where: { id: s.id },
        data: { total },
        include: { items: { include: { product: true } }, contact: true },
      });
    });
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message || 'Ошибка создания продажи' });
  }
});

// Смена статуса: «Отменён» однократно возвращает остатки на склад
// и замораживает документ (дальнейшие изменения запрещены)
router.patch('/:id', async (req: any, res) => {
  const { status } = (req.body || {}) as { status?: string };
  if (!['new', 'paid', 'cancelled', 'refund'].includes(status || '')) {
    return res.status(400).json({ error: 'Недопустимый статус' });
  }
  // Смена статуса заказа — администратор, менеджер или пользователь с доступом к складу
  if (!['admin', 'manager'].includes(req.user?.role) && !req.user?.stockAccess) {
    return res.status(403).json({ error: 'Только администратор или менеджер может менять статусы заказов' });
  }
  try {
    const result = await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findUnique({ where: { id: req.params.id }, include: { items: true } });
      if (!sale) throw new Error('Продажа не найдена');
      if (sale.status === 'cancelled') throw new Error('Отменённый документ не редактируется');
      if (status === 'cancelled') {
        // Возврат остатков — только для товаров (услуги не списывались)
        const kinds = new Map(
          (await tx.product.findMany({ where: { id: { in: sale.items.map((i) => i.productId) } }, select: { id: true, kind: true } }))
            .map((p) => [p.id, p.kind]),
        );
        for (const it of sale.items) {
          if (kinds.get(it.productId) === 'service') continue;
          await tx.stockBalance.updateMany({
            where: { productId: it.productId, warehouseId: sale.warehouseId! },
            data: { quantity: { increment: Number(it.quantity) } },
          });
        }
      }
      // Возврат баллов по отмене заказа витрины: списанные возвращаем, кэшбэк забираем (без минуса на кошельке)
      try {
        const sp = Number((sale as any).pointsSpent || 0);
        const pe = Number((sale as any).pointsEarned || 0);
        if (status === 'cancelled' && (sp > 0 || pe > 0)) {
          const w = await (tx as any).contactWallet.findUnique({ where: { contactId: sale.contactId } });
          if (w) {
            let delta = sp - pe;
            if (w.balance + delta < 0) delta = -w.balance;
            if (delta !== 0) {
              await (tx as any).contactWallet.update({ where: { contactId: sale.contactId }, data: { balance: w.balance + delta } });
              await (tx as any).walletTransaction.create({ data: { contactId: sale.contactId, amount: delta, reason: 'refund', saleId: sale.id, comment: 'Возврат баллов по отмене заказа' } });
            }
          }
        }
      } catch { /* таблицы кошелька могут отсутствовать до миграции */ }
      return tx.sale.update({
        where: { id: sale.id },
        data: { status },
        include: { items: { include: { product: true } }, contact: true, warehouse: true, user: true },
      });
    });
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message || 'Ошибка смены статуса' });
  }
});

// Накладная по бланку (PDF)
router.get('/:id/pdf', async (req, res) => {
  const s = await prisma.sale.findUnique({
    where: { id: req.params.id },
    include: { items: { include: { product: true } }, contact: true, warehouse: true, user: true },
  });
  if (!s) return res.status(404).json({ error: 'Продажа не найдена' });
  const requisites = await prisma.organizationRequisites.findFirst();
  const doc = buildSalePdf({
    number: formatSaleNumber(await getSalePrefix(), s.number),
    createdAt: s.createdAt,
    total: Number(s.total),
    contact: s.contact,
    user: s.user,
    items: s.items.map(it => ({ quantity: Number(it.quantity), price: Number(it.price), sum: Number(it.sum), product: it.product })),
  }, requisites);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="nakladnaya-${formatSaleNumber(await getSalePrefix(), s.number)}.pdf"`);
  doc.pipe(res);
  doc.end();
});

// Приходный кассовый ордер (ПКО) по заказу витрины
router.get('/:id/pko.pdf', async (req: any, res) => {
  try {
    const s = await prisma.sale.findUnique({
      where: { id: req.params.id },
      include: { items: { include: { product: true } }, contact: true, warehouse: true, user: true },
    });
    if (!s) return res.status(404).json({ error: 'Продажа не найдена' });

    const isPrivileged = ['admin', 'manager'].includes(req.user?.role) || !!req.user?.stockAccess;
    if (!isPrivileged && s.userId !== req.user?.id) {
      return res.status(403).json({ error: 'Нет доступа к заказу' });
    }

    const number = formatSaleNumber(await getSalePrefix(), s.number);
    const amount = Number(s.total);
    const tenant = currentTenant();
    const requisites = await prisma.organizationRequisites.findFirst();
    const operationDate = s.paidAt ? new Date(s.paidAt) : new Date(s.createdAt);
    const orderDate = new Date(s.createdAt);
    const orderReference = `Заказ ${number} от ${formatDate(orderDate)}`;
    const pdf = await buildPkoPdf({
      number,
      date: formatDate(operationDate),
      dateShort: formatDate(operationDate),
      organization: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting',
      payer: [s.contact?.name || '—', s.contact?.inn ? `ИНН ${s.contact.inn}` : '', s.contact?.kpp ? `КПП ${s.contact.kpp}` : ''].filter(Boolean).join(', '),
      basis: orderReference,
      amount,
      amountWords: amountToWords(amount),
      attachment: orderReference,
      directorName: requisites?.directorName || '',
      directorPosition: requisites?.directorPosition || '',
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="PKO-${number}.pdf"; filename*=UTF-8''${encodeURIComponent(`PKO-${number}.pdf`)}`);
    res.send(pdf);
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Ошибка формирования ПКО' });
  }
});

// АВР — акт выполненных работ по заказу
router.get('/:id/akt.pdf', async (req: any, res) => {
  try {
    const s = await prisma.sale.findUnique({
      where: { id: req.params.id },
      include: { items: { include: { product: true } }, contact: true, warehouse: true, user: true },
    });
    if (!s) return res.status(404).json({ error: 'Продажа не найдена' });
    const isPrivileged = ['admin', 'manager'].includes(req.user?.role) || !!req.user?.stockAccess;
    if (!isPrivileged && s.userId !== req.user?.id) {
      return res.status(403).json({ error: 'Нет доступа к заказу' });
    }
    const number = formatSaleNumber(await getSalePrefix(), s.number);
    const items = s.items.map((it: any) => ({
      name: it.product?.name || 'Товар',
      qty: Number(it.quantity),
      price: Number(it.price),
      sum: Number(it.sum ?? Number(it.quantity) * Number(it.price)),
      unit: it.product?.unit || 'шт',
      article: it.product?.article || it.product?.sku || '',
      kind: it.product?.kind || 'product',
    }));
    const total = items.reduce((acc: number, it: any) => acc + it.sum, 0);
    const tenant = currentTenant();
    const requisites = await prisma.organizationRequisites.findFirst();
    let logoBuf: Buffer | null = null;
    try {
      const branding = await prisma.branding.findFirst();
      if (branding?.logoPath) {
        const logoFile = path.join(uploadsRoot(), 'branding', 'logo.png');
        if (fs.existsSync(logoFile)) logoBuf = fs.readFileSync(logoFile);
      }
    } catch {
      // При недоступном файле используется логотип платформы по умолчанию.
    }
    const pdf = await buildAktPdf({
      number,
      date: formatDate(new Date(s.createdAt)),
      organization: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting',
      customer: s.contact?.name || '—',
      basis: `Заказ витрины ${number} от ${formatDate(new Date(s.createdAt))}`,
      basisName: 'Заказ клиента',
      seller: { ...(requisites as any), fullName: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting' },
      buyer: s.contact as any,
      items,
      total,
      totalWords: amountToWords(total),
      directorName: requisites?.directorName || '',
      directorPosition: requisites?.directorPosition || '',
    }, logoBuf);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="AVR-${number}.pdf"; filename*=UTF-8''${encodeURIComponent(`АВР-${number}.pdf`)}`);
    res.send(pdf);
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Ошибка формирования АВР' });
  }
});

// УПД — универсальный передаточный документ по заказу
router.get('/:id/upd.pdf', async (req: any, res) => {
  try {
    const s = await prisma.sale.findUnique({
      where: { id: req.params.id },
      include: { items: { include: { product: true } }, contact: true, warehouse: true, user: true },
    });
    if (!s) return res.status(404).json({ error: 'Продажа не найдена' });
    const isPrivileged = ['admin', 'manager'].includes(req.user?.role) || !!req.user?.stockAccess;
    if (!isPrivileged && s.userId !== req.user?.id) {
      return res.status(403).json({ error: 'Нет доступа к заказу' });
    }
    const number = formatSaleNumber(await getSalePrefix(), s.number);
    const items = s.items.map((it: any) => ({
      name: it.product?.name || 'Товар',
      qty: Number(it.quantity),
      price: Number(it.price),
      sum: Number(it.sum ?? Number(it.quantity) * Number(it.price)),
      unit: it.product?.unit || 'шт',
      article: it.product?.article || it.product?.sku || '',
      kind: it.product?.kind || 'product',
    }));
    const total = items.reduce((acc: number, it: any) => acc + it.sum, 0);
    const tenant = currentTenant();
    const requisites = await prisma.organizationRequisites.findFirst();
    const pdf = await buildUpdPdf({
      number,
      date: formatDate(new Date(s.createdAt)),
      organization: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting',
      customer: s.contact?.name || '—',
      basis: `Заказ витрины ${number} от ${formatDate(new Date(s.createdAt))}`,
      basisName: 'Заказ клиента',
      seller: { ...(requisites as any), fullName: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting' },
      buyer: s.contact as any,
      items,
      total,
      totalWords: amountToWords(total),
      directorName: requisites?.directorName || '',
      directorPosition: requisites?.directorPosition || '',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="UPD-${number}.pdf"; filename*=UTF-8''${encodeURIComponent(`УПД-${number}.pdf`)}`);
    res.send(pdf);
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Ошибка формирования УПД' });
  }
});

// Электронный УПД по заказу — XML 5.03, PDF выше остаётся для предпросмотра.
router.get('/:id/upd.xml', async (req: any, res) => {
  try {
    const s = await prisma.sale.findUnique({
      where: { id: req.params.id },
      include: { items: { include: { product: true } }, contact: true, warehouse: true, user: true },
    });
    if (!s) return res.status(404).json({ error: 'Продажа не найдена' });
    const isPrivileged = ['admin', 'manager'].includes(req.user?.role) || !!req.user?.stockAccess;
    if (!isPrivileged && s.userId !== req.user?.id) return res.status(403).json({ error: 'Нет доступа к заказу' });
    const number = formatSaleNumber(await getSalePrefix(), s.number);
    const items = s.items.map((it: any) => ({
      name: it.product?.name || 'Товар',
      qty: Number(it.quantity),
      price: Number(it.price),
      sum: Number(it.sum ?? Number(it.quantity) * Number(it.price)),
      unit: it.product?.unit || 'шт',
      article: it.product?.article || it.product?.sku || '',
      kind: it.product?.kind || 'product',
    }));
    const tenant = currentTenant();
    const requisites = await prisma.organizationRequisites.findFirst();
    const xml = buildUpdXml({
      number,
      date: formatDate(new Date(s.createdAt)),
      organization: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting',
      customer: s.contact?.name || '—',
      basis: `Заказ витрины ${number} от ${formatDate(new Date(s.createdAt))}`,
      basisName: 'Заказ клиента',
      seller: { ...(requisites as any), fullName: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting' },
      buyer: s.contact as any,
      items,
      total: items.reduce((sum: number, item: any) => sum + item.sum, 0),
      totalWords: '',
      directorName: requisites?.directorName || '',
      directorPosition: requisites?.directorPosition || '',
    });
    res.setHeader('Content-Type', 'application/xml; charset=windows-1251');
    res.setHeader('Content-Disposition', `attachment; filename="${xml.fileName}"`);
    res.send(xml.content);
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Ошибка формирования XML УПД' });
  }
});

export default router;
