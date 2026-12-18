import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authMiddleware } from '../middleware/auth.js';
import fs from 'fs';
import path from 'path';
import { buildInvoicePdf } from '../lib/invoice-pdf.js';
import { uploadsRoot } from '../lib/tenant.js';
import { createNotification } from '../lib/notifications.js';
import { getReservePrefix, formatReserveNumber } from '../lib/number-prefixes.js';
import { amountToWords, formatDate } from '../lib/pko.js';
import { buildAktPdf, buildUpdPdf, buildUpdXml } from '../lib/akt-upd.js';
import { currentTenant } from '../lib/tenant.js';

const router = Router();
router.use(authMiddleware);

// Список резервов: на чьё имя, какие товары, на какую сумму
router.get('/', async (req: any, res) => {
  // Админ и менеджер видят все резервы, остальные — только свои
  const isPrivileged = ['admin', 'manager'].includes(req.user?.role) || !!req.user?.stockAccess;
  const list = await prisma.reservation.findMany({
    where: isPrivileged ? {} : { userId: req.user?.id },
    orderBy: { number: 'desc' },
    include: { contact: true, warehouse: true, user: true, items: { include: { product: true } } },
  });
  res.json(list);
});

// Детализация резерва по товару: кем и под каким номером зарезервировано
// (клик по количеству в колонке «Резерв» таблицы «Склад» складского учёта)
router.get('/by-product/:productId', async (req: any, res) => {
  const { productId } = req.params;
  const warehouseId = typeof req.query.warehouseId === 'string' && req.query.warehouseId ? req.query.warehouseId : undefined;
  const isPrivileged = ['admin', 'manager'].includes(req.user?.role) || !!req.user?.stockAccess;
  // Только активные (отложенные) резервы — именно они держат количество в колонке «Резерв»;
  // обычные пользователи видят только свои резервы (как в общем списке)
  const items = await prisma.reservationItem.findMany({
    where: {
      productId,
      quantity: { gt: 0 },
      reservation: {
        status: 'held',
        ...(warehouseId ? { warehouseId } : {}),
        ...(isPrivileged ? {} : { userId: req.user?.id }),
      },
    },
    orderBy: { reservation: { number: 'desc' } },
    include: { reservation: { include: { contact: true, user: true, warehouse: true } } },
  });
  res.json(items);
});

// Создание: только по наличию (без минуса), номер автоинкремент
router.post('/', async (req: any, res) => {
  const { contactId, warehouseId, comment, items, paymentMethod } = req.body || {};
  if (!Array.isArray(items) || !items.length) {
    return res.status(400).json({ error: 'Позиции обязательны' });
  }
  const PAYMENT_METHODS = ['cash', 'card', 'invoice', 'postpone'];
  const pm = PAYMENT_METHODS.includes(paymentMethod) ? paymentMethod : null;
  // Резерв «на себя» (роль «Пользователь»): контакт не выбирается —
  // подставляем личный контакт автора резерва (ищем по e-mail, иначе создаём)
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
  // Склад не указан — выбираем склад, где хватает остатка по всем позициям
  // (иначе резерв «Сервер Dell доступен на неосновном складе» ошибочно падает с «свободно 0»)
  let whId: string | undefined = warehouseId;
  if (!whId) {
    const warehouses = await prisma.warehouse.findMany({ orderBy: { id: 'asc' } });
    const productIds = items.map((i: any) => i.productId);
    const balances = await prisma.stockBalance.findMany({ where: { productId: { in: productIds } } });
    const freeOn = (pid: string, wid: string) => {
      const b = balances.find((x) => x.productId === pid && x.warehouseId === wid);
      return (b?.quantity ?? 0) - (b?.reserved ?? 0);
    };
    whId = warehouses.find((w) => items.every((it: any) => it.quantity <= freeOn(it.productId, w.id)))?.id;
    if (!whId) {
      // Ни на одном складе не хватает всего сразу — берём склад с максимальной доступностью,
      // чтобы сообщение об ошибке показывало реальные цифры
      whId = warehouses
        .map((w) => ({ id: w.id, fit: items.filter((it: any) => it.quantity <= freeOn(it.productId, w.id)).length }))
        .sort((a, b) => b.fit - a.fit)[0]?.id;
    }
  }
  if (!whId) return res.status(400).json({ error: 'Склад не найден' });

  // Админ/менеджер могут резервировать в минус — без проверки свободного остатка
  const canMinus = ['admin', 'manager'].includes(req.user?.role) || !!req.user?.stockAccess;
  try {
    const result = await prisma.$transaction(async (tx) => {
      // Услуги нельзя резервировать — резерв только для товаров
      const productsById = new Map(
        (await tx.product.findMany({ where: { id: { in: items.map((i: any) => i.productId) } }, select: { id: true, kind: true, name: true, unit: true } }))
          .map((p) => [p.id, p]),
      );
      for (const it of items) {
        const p = productsById.get(it.productId);
        if (p?.kind === 'service') throw new Error(`Услугу «${p.name}» нельзя зарезервировать`);
      }
      for (const it of items) {
        const stock = await tx.stockBalance.findFirst({
          where: { productId: it.productId, warehouseId: whId },
        });
        const free = (stock?.quantity ?? 0) - (stock?.reserved ?? 0);
        if (!canMinus && it.quantity > free) {
          const p = productsById.get(it.productId);
          throw new Error(`Недостаточно остатка: ${p?.name} (свободно ${free} ${p?.unit || ''})`);
        }
      }
      const last = await tx.reservation.findFirst({ orderBy: { number: 'desc' } });
      const number = (last?.number ?? 0) + 1;
      let total = 0;
      const r = await tx.reservation.create({
        data: { number, contactId: resolvedContactId, warehouseId: whId, userId: req.user?.id, comment, paymentMethod: pm, total: 0 },
      });
      for (const it of items) {
        const sum = it.quantity * it.price;
        total += sum;
        await tx.reservationItem.create({
          data: { reservationId: r.id, productId: it.productId, quantity: it.quantity, price: it.price, sum },
        });
        await tx.stockBalance.updateMany({
          where: { productId: it.productId, warehouseId: whId },
          data: { reserved: { increment: it.quantity } },
        });
      }
      return tx.reservation.update({
        where: { id: r.id },
        data: { total },
        include: { items: { include: { product: true } }, contact: true },
      });
    });
    // Уведомляем пользователей с доступом к складскому учёту о новом резерве (push + in-app)
    try {
      const recipients = await prisma.user.findMany({
        // Пользователи с доступом к складу: флаг роли или персональный флаг
        where: { OR: [{ role: { stockAccess: true } }, { stockAccess: true }] },
        select: { id: true },
      });
      const authorName = req.user?.name || 'Пользователь';
      const reservePrefix = await getReservePrefix();
      await Promise.all(
        recipients
          .filter((u) => u.id !== req.user?.id)
          .map((u) =>
            createNotification({
              userId: u.id,
              type: 'system',
              title: 'Новый резерв',
              body: `${authorName} создал резерв №${formatReserveNumber(reservePrefix, result.number)} — ${result.contact?.name} на сумму ${result.total.toFixed(2)} ₽`,
              entityType: 'reservation',
              entityId: result.id,
              url: '/products',
            })
          )
      );
    } catch (e: any) {
      console.error('[Reservation] Notify failed:', e.message || e);
    }
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// Выдача: статус «Выдано» + списание штатным движением outcome
router.post('/:id/issue', async (req: any, res) => {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const r = await tx.reservation.findUnique({ where: { id: req.params.id }, include: { items: true } });
      if (!r) throw new Error('Резерв не найден');
      const reservePrefix = await getReservePrefix();
      // Атомарная смена статуса до списания: условный UPDATE применится один раз,
      // параллельный повторный запрос получит count=0 и откатится — остатки не спишутся дважды
      const flip = await tx.reservation.updateMany({
        where: { id: r.id, status: 'held' },
        data: { status: 'issued', issuedAt: new Date() },
      });
      if (flip.count === 0) throw new Error('Резерв уже выдан или отменён — обновите страницу');
      // Админ/менеджер могут выдавать в минус
      const canMinus = ['admin', 'manager'].includes(req.user?.role) || !!req.user?.stockAccess;
      for (const it of r.items) {
        const stock = await tx.stockBalance.findFirst({
          where: { productId: it.productId, warehouseId: r.warehouseId },
        });
        if (!canMinus && it.quantity > (stock?.quantity ?? 0)) {
          const p = await tx.product.findUnique({ where: { id: it.productId } });
          throw new Error(`Недостаточно остатка для выдачи: ${p?.name}`);
        }
        await tx.stockBalance.updateMany({
          where: { productId: it.productId, warehouseId: r.warehouseId },
          data: { quantity: { decrement: it.quantity }, reserved: { decrement: it.quantity } },
        });
        await tx.stockMovement.create({
          data: {
            type: 'outcome',
            productId: it.productId,
            warehouseId: r.warehouseId,
            quantity: it.quantity,
            price: it.price,
            comment: `Резерв №${formatReserveNumber(reservePrefix, r.number)}`,
            userId: req.user?.id,
          },
        });
      }
      return tx.reservation.findUnique({
        where: { id: r.id },
        include: { items: { include: { product: true } }, contact: true, user: true },
      });
    });
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// PDF документа
router.get('/:id/pdf', async (req, res) => {
  const r = await prisma.reservation.findUnique({
    where: { id: req.params.id },
    include: { items: { include: { product: true } }, contact: true, warehouse: true, user: true },
  });
  if (!r) return res.status(404).json({ error: 'Резерв не найден' });
  // Счёт на оплату по бланку: реквизиты тенанта (Настройки → Реквизиты) + покупатель из контакта,
  // логотип — из настроек брендинга текущего тенанта (fallback — логотип платформы)
  const requisites = await prisma.organizationRequisites.findFirst();
  let logoBuf: Buffer | null = null;
  try {
    const branding = await prisma.branding.findFirst();
    if (branding?.logoPath) {
      const logoFile = path.join(uploadsRoot(), 'branding', 'logo.png');
      if (fs.existsSync(logoFile)) logoBuf = fs.readFileSync(logoFile);
    }
  } catch {
    // логотип не найден — в генераторе используется логотип платформы по умолчанию
  }
  let stampBuf: Buffer | null = null;
  try {
    if (requisites?.stampPath) {
      const stampFile = path.join(uploadsRoot(), 'branding', 'stamp.png');
      if (fs.existsSync(stampFile)) stampBuf = fs.readFileSync(stampFile);
    }
  } catch {
    // штамп не найден — счёт без штампа
  }
  const number = formatReserveNumber(await getReservePrefix(), r.number);
  const doc = await buildInvoicePdf(r as any, requisites as any, logoBuf, stampBuf, number);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="schet-${number}.pdf"`);
  doc.pipe(res);
  doc.end();
});

// АВР по резерву
router.get('/:id/akt.pdf', async (req: any, res) => {
  try {
    const r = await prisma.reservation.findUnique({
      where: { id: req.params.id },
      include: { items: { include: { product: true } }, contact: true },
    });
    if (!r) return res.status(404).json({ error: 'Резерв не найден' });
    const number = formatReserveNumber(await getReservePrefix(), r.number);
    const items = r.items.map((it: any) => ({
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
      date: formatDate(new Date(r.createdAt)),
      organization: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting',
      customer: r.contact?.name || '—',
      basis: `Резерв ${number} от ${formatDate(new Date(r.createdAt))}`,
      basisName: 'Резерв',
      seller: { ...(requisites as any), fullName: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting' },
      buyer: r.contact as any,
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

// УПД по резерву
router.get('/:id/upd.pdf', async (req: any, res) => {
  try {
    const r = await prisma.reservation.findUnique({
      where: { id: req.params.id },
      include: { items: { include: { product: true } }, contact: true },
    });
    if (!r) return res.status(404).json({ error: 'Резерв не найден' });
    const number = formatReserveNumber(await getReservePrefix(), r.number);
    const items = r.items.map((it: any) => ({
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
      date: formatDate(new Date(r.createdAt)),
      organization: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting',
      customer: r.contact?.name || '—',
      basis: `Резерв ${number} от ${formatDate(new Date(r.createdAt))}`,
      basisName: 'Резерв',
      seller: { ...(requisites as any), fullName: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting' },
      buyer: r.contact as any,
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

// Электронный УПД по резерву — XML 5.03, PDF выше остаётся для предпросмотра.
router.get('/:id/upd.xml', async (req: any, res) => {
  try {
    const r = await prisma.reservation.findUnique({
      where: { id: req.params.id },
      include: { items: { include: { product: true } }, contact: true },
    });
    if (!r) return res.status(404).json({ error: 'Резерв не найден' });
    const number = formatReserveNumber(await getReservePrefix(), r.number);
    const items = r.items.map((it: any) => ({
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
      date: formatDate(new Date(r.createdAt)),
      organization: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting',
      customer: r.contact?.name || '—',
      basis: `Резерв ${number} от ${formatDate(new Date(r.createdAt))}`,
      basisName: 'Резерв',
      seller: { ...(requisites as any), fullName: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting' },
      buyer: r.contact as any,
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

// Поделиться в обсуждении задачи (модель Comment: content, authorId, taskId)
router.post('/:id/share', async (req: any, res) => {
  try {
    const { taskId } = req.body || {};
    if (!taskId) return res.status(400).json({ error: 'taskId обязателен' });
    // Задачу можно указать по id или по порядковому номеру (ticketNumber), как в GET /api/tasks/:id
    let task = await prisma.task.findUnique({ where: { id: taskId }, select: { id: true } });
    if (!task && /^\d+$/.test(String(taskId))) {
      task = await prisma.task.findFirst({ where: { ticketNumber: parseInt(String(taskId), 10) }, select: { id: true } });
    }
    if (!task) return res.status(404).json({ error: `Задача с номером «${taskId}» не найдена` });
    const r = await prisma.reservation.findUnique({ where: { id: req.params.id }, include: { contact: true, items: { include: { product: true } } } });
    if (!r) return res.status(404).json({ error: 'Резерв не найден' });
    const statusLabel = r.status === 'held' ? 'Отложено' : r.status === 'issued' ? 'Выдано' : r.status === 'paid' ? 'Оплачен' : r.status === 'completed' ? 'Завершён (списан)' : 'Отменено';
    // Позиции резерва: без названий товара менеджер не видит, что именно отложено
    const itemsLine = r.items.length
      ? `\n${r.items.length === 1 ? 'Товар' : 'Товары'}: ${r.items.map((it: any) => `${it.product?.name || '—'} (${it.quantity} шт. × ${it.price.toFixed(2)} ₽)`).join(', ')}`
      : '';
    const text = `Резерв №${formatReserveNumber(await getReservePrefix(), r.number)} — ${r.contact.name} на сумму ${r.total.toFixed(2)} ₽ (${statusLabel}).${itemsLine}`;
    const comment = await prisma.comment.create({
      data: { taskId: task.id, authorId: req.user?.id, content: text },
    });
    res.json(comment);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// Редактирование резерва: контакт, комментарий, позиции (только в статусе «Отложено») и смена статуса
router.patch('/:id', async (req: any, res) => {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const r = await tx.reservation.findUnique({ where: { id: req.params.id }, include: { items: true } });
      if (!r) throw new Error('Резерв не найден');
      const { contactId, userId, number, comment, items, status } = req.body || {};
      // Админ/менеджер могут резервировать в минус — без проверки свободного остатка
      const canMinus = ['admin', 'manager'].includes(req.user?.role) || !!req.user?.stockAccess;
      const reservePrefix = await getReservePrefix();
      // Смена автора или номера резерва — только администратор и менеджер
      if ((userId || number !== undefined) && !['admin', 'manager'].includes(req.user?.role) && !req.user?.stockAccess) {
        throw new Error('Только администратор или менеджер может менять автора или номер резерва');
      }

      // Смена статуса: admin/manager — любые переходы; автор резерва — только отмена своего резерва
      if (status && status !== r.status && !['admin', 'manager'].includes(req.user?.role) && !req.user?.stockAccess) {
        const isOwnCancel = r.userId === req.user?.id && status === 'canceled';
        if (!isOwnCancel) {
          throw new Error('Только администратор или менеджер может менять статусы резервов');
        }
      }

      // Смена статуса
      if (status && status !== r.status) {
        if (!['held', 'issued', 'canceled', 'paid', 'completed'].includes(status)) {
          throw new Error('Недопустимый статус резерва');
        }
        // Атомарная смена статуса до любых движений остатков: условный UPDATE применится
        // только один раз — параллельный запрос получит count=0 и откатится (защита от двойного клика)
        const flipStatus = async (from: string, data: Record<string, unknown>) => {
          const { count } = await tx.reservation.updateMany({ where: { id: r.id, status: from }, data });
          if (count === 0) throw new Error('Статус уже изменён другим запросом — обновите страницу');
        };
        const withItems = { items: { include: { product: true } }, contact: true, user: true };
        // Вклад статуса в остатки: сколько он забирает из количества (q) и держит в резерве (r).
        // Переход — разница вкладов: admin/manager могут сменить любой статус на любой,
        // остатки при этом пересчитываются автоматически (например, «Выдано» → «Отменён»
        // возвращает товар на склад, а «Оплачен» → «Выдано» списывает его)
        const effect = (s: string, qty: number) =>
          s === 'issued' || s === 'completed' ? { q: -qty, r: 0 }
          : s === 'canceled' ? { q: 0, r: 0 }
          : { q: 0, r: qty }; // held / paid держат резерв без движения остатков; completed = оплачен и списан
        // Проверки остатков до смены статуса (админ/менеджер — в том числе в минус)
        for (const it of canMinus ? [] : r.items) {
          const from = effect(r.status, it.quantity);
          const to = effect(status, it.quantity);
          const dq = to.q - from.q;
          const dr = to.r - from.r;
          if (dq < 0) {
            const stock = await tx.stockBalance.findFirst({ where: { productId: it.productId, warehouseId: r.warehouseId } });
            if (it.quantity > (stock?.quantity ?? 0)) {
              const p = await tx.product.findUnique({ where: { id: it.productId } });
              throw new Error(`Недостаточно остатка для выдачи: ${p?.name}`);
            }
          }
          if (dr > 0) {
            const stock = await tx.stockBalance.findFirst({ where: { productId: it.productId, warehouseId: r.warehouseId } });
            const free = (stock?.quantity ?? 0) - (stock?.reserved ?? 0);
            if (it.quantity > free) {
              const p = await tx.product.findUnique({ where: { id: it.productId } });
              throw new Error(`Недостаточно остатка: ${p?.name} (свободно ${free} ${p?.unit || ''})`);
            }
          }
        }
        await flipStatus(r.status, { status, issuedAt: (status === 'issued' || status === 'completed') ? (r.issuedAt ?? new Date()) : null });
        // Пересчёт остатков и движения товара по разнице вкладов статусов
        for (const it of r.items) {
          const from = effect(r.status, it.quantity);
          const to = effect(status, it.quantity);
          const dq = to.q - from.q;
          const dr = to.r - from.r;
          if (!dq && !dr) continue;
          await tx.stockBalance.updateMany({
            where: { productId: it.productId, warehouseId: r.warehouseId },
            data: {
              ...(dq ? { quantity: { [dq < 0 ? 'decrement' : 'increment']: Math.abs(dq) } } : {}),
              ...(dr ? { reserved: { [dr < 0 ? 'decrement' : 'increment']: Math.abs(dr) } } : {}),
            },
          });
          if (dq < 0) {
            await tx.stockMovement.create({
              data: { type: 'outcome', productId: it.productId, warehouseId: r.warehouseId, quantity: it.quantity, price: it.price, comment: `Резерв №${formatReserveNumber(reservePrefix, r.number)}`, userId: req.user?.id },
            });
          } else if (dq > 0) {
            await tx.stockMovement.create({
              data: { type: 'income', productId: it.productId, warehouseId: r.warehouseId, quantity: it.quantity, price: it.price, comment: `Возврат из резерва №${formatReserveNumber(reservePrefix, r.number)}`, userId: req.user?.id },
            });
          }
        }
        return tx.reservation.findUnique({ where: { id: r.id }, include: withItems });
      }

      // Редактирование состава — только отложенный резерв
      if (r.status !== 'held') throw new Error('Редактировать можно только отложенный резерв');

      if (Array.isArray(items)) {
        // Услуги нельзя резервировать — проверка справедлива и при редактировании состава
        const newProducts = await tx.product.findMany({
          where: { id: { in: (items as any[]).map((i) => i.productId) } },
          select: { id: true, kind: true, name: true },
        });
        for (const p of newProducts) {
          if (p.kind === 'service') throw new Error(`Услугу «${p.name}» нельзя зарезервировать`);
        }
        const oldByProduct = new Map(r.items.map((i) => [i.productId, i]));
        const newByProduct = new Map((items as any[]).map((i) => [i.productId, i]));
        // удалённые позиции — вернуть резерв
        for (const oldIt of r.items) {
          if (!newByProduct.has(oldIt.productId)) {
            await tx.stockBalance.updateMany({
              where: { productId: oldIt.productId, warehouseId: r.warehouseId },
              data: { reserved: { decrement: oldIt.quantity } },
            });
            await tx.reservationItem.delete({ where: { id: oldIt.id } });
          }
        }
        let total = 0;
        for (const [pid, it] of newByProduct) {
          const oldIt = oldByProduct.get(pid);
          const qty = Number(it.quantity) || 0;
          if (qty <= 0) throw new Error('Количество должно быть больше нуля');
          const delta = qty - (oldIt?.quantity ?? 0);
          if (delta > 0) {
            const stock = await tx.stockBalance.findFirst({ where: { productId: pid, warehouseId: r.warehouseId } });
            const free = (stock?.quantity ?? 0) - (stock?.reserved ?? 0);
            if (!canMinus && delta > free) {
              const p = await tx.product.findUnique({ where: { id: pid } });
              throw new Error(`Недостаточно остатка: ${p?.name} (свободно ${free} ${p?.unit || ''})`);
            }
          }
          if (delta !== 0) {
            await tx.stockBalance.updateMany({
              where: { productId: pid, warehouseId: r.warehouseId },
              data: { reserved: { increment: delta } },
            });
          }
          const price = Number(it.price ?? oldIt?.price ?? 0);
          const sum = qty * price;
          total += sum;
          if (oldIt) {
            await tx.reservationItem.update({ where: { id: oldIt.id }, data: { quantity: qty, price, sum } });
          } else {
            await tx.reservationItem.create({ data: { reservationId: r.id, productId: pid, quantity: qty, price, sum } });
          }
        }
        await tx.reservation.update({ where: { id: r.id }, data: { total } });
      }

      return tx.reservation.update({
        where: { id: r.id },
        data: {
          ...(contactId ? { contactId } : {}),
          ...(userId ? { userId } : {}),
          ...(number ? { number: Number(number) } : {}),
          ...(userId ? { userId } : {}),
          ...(comment !== undefined ? { comment } : {}),
        },
        include: { items: { include: { product: true } }, contact: true, user: true },
      });
    });
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// Удаление резерва: резерв возвращается на склад (кроме выданного — товар уже списан движением)
router.delete('/:id', async (req: any, res) => {
  try {
    await prisma.$transaction(async (tx) => {
      const r = await tx.reservation.findUnique({ where: { id: req.params.id }, include: { items: true } });
      if (!r) throw new Error('Резерв не найден');
      if (r.status === 'issued') throw new Error('Выданный резерв нельзя удалить — товар списан');
      if (r.status === 'held') {
        for (const it of r.items) {
          await tx.stockBalance.updateMany({
            where: { productId: it.productId, warehouseId: r.warehouseId },
            data: { reserved: { decrement: it.quantity } },
          });
        }
      }
      await tx.reservation.delete({ where: { id: r.id } });
    });
    res.json({ ok: true });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
