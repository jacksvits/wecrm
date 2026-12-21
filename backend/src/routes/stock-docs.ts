// Складские документы: оприходование / списание.
// Проведение документа в транзакции создаёт stockMovement на каждую строку
// и пересчитывает stockBalance — документ сразу виден в складском учёте.
import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { buildStockDocPdf } from '../lib/stock-doc-pdf.js';
import { amountToWords, formatDate } from '../lib/pko.js';
import { currentTenant, uploadsRoot } from '../lib/tenant.js';
import multer from 'multer';
import { parseSupplyFile, matchSupplyRows } from '../lib/supply-parse.js';

const router = Router();
router.use(authMiddleware);

const DOC_TYPE_TITLES: Record<string, string> = {
  income: 'Счёт-фактура',
  outcome: 'Акт списания',
};

// Загрузка файла поступления (счёт/счёт-фактура/УПД/накладная): разбор и сопоставление с каталогом
const supplyUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

router.post('/supply-parse', supplyUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Файл не загружен' });
    // busboy отдаёт имя файла в latin1 — приводим к UTF-8 (кириллица в счетах)
    const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const { rows, supplierOrg, supplierRequisites } = await parseSupplyFile(req.file.buffer, originalName);
    if (!rows.length) {
      return res.status(400).json({ error: 'Не удалось извлечь строки: поддерживаются XLSX и текстовые PDF (счёт, счёт-фактура, УПД, накладная)' });
    }
    const matched = await matchSupplyRows(rows, prisma, supplierOrg || '');
    // текущая закупочная цена сопоставленных товаров (последний приход) — для колонки «Закупка в CRM»
    const productIds = Array.from(new Set(matched.map((r: any) => r.productId).filter(Boolean)));
    const lastPrices = new Map<string, number>();
    if (productIds.length) {
      const moves = await prisma.stockMovement.findMany({
        where: { type: 'income', price: { not: null }, productId: { in: productIds } },
        orderBy: { date: 'desc' },
        select: { productId: true, price: true },
        take: 5000,
      });
      for (const m of moves) {
        if (!lastPrices.has(m.productId) && m.price != null) lastPrices.set(m.productId, Number(m.price));
      }
    }
    for (const r of matched as any[]) {
      r.currentPurchasePrice = r.productId ? (lastPrices.get(r.productId) ?? null) : null;
    }
    // предпросмотр организации по ИНН (без изменений в БД)
    let supplierContact: { id: string; name: string; requisitesStatus: string | null } | null = null;
    if (supplierRequisites?.inn) {
      const org = await prisma.contact.findFirst({
        where: { kind: 'organization', inn: supplierRequisites.inn },
        select: { id: true, name: true, requisitesStatus: true, kpp: true, ogrn: true, bik: true, account: true, corrAccount: true, bankName: true, legalAddress: true },
      });
      if (org) {
        // статус для бейджа: сравниваем реквизиты документа с карточкой, а не только флаг
        const REQ_FIELDS = ['kpp', 'ogrn', 'bik', 'account', 'corrAccount', 'bankName', 'legalAddress'] as const;
        let differs = false;
        for (const k of REQ_FIELDS) {
          const v = (supplierRequisites as any)?.[k];
          if (v && (org as any)[k] !== String(v)) differs = true;
        }
        supplierContact = { id: org.id, name: org.name, requisitesStatus: differs ? 'updated' : (org.requisitesStatus || 'actual') };
      }
    }
    res.json({ rows: matched, fileName: originalName, supplierOrg, supplierRequisites, supplierContact });
  } catch (e: any) {
    console.error('[stock-docs:supply-parse]', e);
    res.status(400).json({ error: e.message });
  }
});

// Применение/сторно движений документа (sign = +1 проведение, -1 сторно)
async function applyDocumentMovements(tx: any, doc: any, sign: 1 | -1, userId: string) {
  const title = DOC_TYPE_TITLES[doc.type] || 'Документ';
  const lines = await tx.stockDocumentLine.findMany({ where: { documentId: doc.id } });
  for (const l of lines) {
    const qty = l.quantity * sign;
    // сторно пишем движением ОБРАТНОГО типа: приход->расход, расход->приход,
    // иначе откат прихода выглядит в журнале как повторное оприходование
    const movementType = sign > 0 ? doc.type : (doc.type === 'income' ? 'outcome' : 'income');
    await tx.stockMovement.create({
      data: {
        productId: l.productId,
        warehouseId: doc.warehouseId,
        type: movementType,
        quantity: l.quantity,
        price: l.price,
        date: new Date(),
        comment: `${sign < 0 ? 'Сторно: ' : ''}${title} №${doc.number}`,
        userId,
      },
    });
    await tx.stockBalance.upsert({
      where: { productId_warehouseId: { productId: l.productId, warehouseId: doc.warehouseId } },
      create: { productId: l.productId, warehouseId: doc.warehouseId, quantity: doc.type === 'income' ? qty : -qty },
      update: { quantity: { [doc.type === 'income' ? (sign > 0 ? 'increment' : 'decrement') : (sign > 0 ? 'decrement' : 'increment')]: l.quantity } },
    });
  }
}

// PATCH /api/stock-docs/:id — комментарий/дата документа
router.patch('/:id', async (req, res) => {
  try {
    const { comment, date } = req.body || {};
    const data: any = {};
    if (comment !== undefined) data.comment = String(comment).slice(0, 500);
    if (date) {
      const d = new Date(String(date));
      if (!Number.isNaN(d.getTime())) data.date = d;
    }
    const doc = await prisma.stockDocument.update({ where: { id: String(req.params.id) }, data });
    res.json(doc);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/stock-docs/:id/status — смена статуса: «Принято» проводит (ставит на остатки),
// «Ожидание»/«Отменено» с принятого документа снимает остатки обратно
router.post('/:id/status', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const newStatus = String((req.body || {}).status || '');
    if (!['waiting', 'accepted', 'cancelled'].includes(newStatus)) {
      return res.status(400).json({ error: 'Статус должен быть waiting, accepted или cancelled' });
    }
    const doc = await prisma.stockDocument.findUnique({ where: { id: String(req.params.id) } });
    if (!doc) return res.status(404).json({ error: 'Документ не найден' });
    if (doc.status === newStatus) return res.json(doc);

    const updated = await prisma.$transaction(async (tx) => {
      if (newStatus === 'accepted' && doc.status !== 'accepted') {
        await applyDocumentMovements(tx, doc, 1, user.id); // принято → товар на остатки
      } else if (newStatus !== 'accepted' && doc.status === 'accepted') {
        await applyDocumentMovements(tx, doc, -1, user.id); // сторно остатков
      }
      return tx.stockDocument.update({ where: { id: doc.id }, data: { status: newStatus } });
    });
    res.json(updated);
  } catch (e: any) {
    console.error('[stock-docs:status]', e?.message || e);
    res.status(400).json({ error: e?.message || 'Ошибка смены статуса' });
  }
});

// GET /api/stock-docs/supplier-nomenclature — запомненные сопоставления поставщиков
router.get('/supplier-nomenclature', async (_req, res) => {
  try {
    const items = await prisma.supplierNomenclature.findMany({
      orderBy: [{ organization: 'asc' }, { article: 'asc' }],
      include: { product: { select: { id: true, name: true, article: true } } },
    });
    res.json(items);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// PUT /api/stock-docs/supplier-nomenclature/:id — перепривязка товара каталога
router.put('/supplier-nomenclature/:id', async (req, res) => {
  try {
    const { productId } = req.body || {};
    if (!productId) return res.status(400).json({ error: 'Укажите товар' });
    const item = await prisma.supplierNomenclature.update({
      where: { id: String(req.params.id) },
      data: { productId: String(productId) },
      include: { product: { select: { id: true, name: true, article: true } } },
    });
    res.json(item);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// DELETE /api/stock-docs/supplier-nomenclature/:id
router.delete('/supplier-nomenclature/:id', async (req, res) => {
  try {
    await prisma.supplierNomenclature.delete({ where: { id: String(req.params.id) } });
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// Список складских документов
router.get('/', async (req: AuthRequest, res) => {
  try {
    const docs = await prisma.stockDocument.findMany({
      orderBy: { number: 'desc' },
      take: 200,
      include: {
        lines: { include: { product: { select: { id: true, name: true, article: true, unit: true } } } },
        warehouse: { select: { id: true, name: true } },
      },
    });
    res.json(docs);
  } catch (e: any) {
    console.error('[stock-docs] list error:', e?.message || e);
    res.status(500).json({ error: 'Ошибка получения списка документов' });
  }
});

// Создание и проведение документа
router.post('/', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const { type, warehouseId, comment, date, lines, status, supplierOrg, supplierRequisites } = req.body || {};
    // waiting = документ зафиксирован, остатки НЕ меняются; accepted = проведён
    const docStatus = status === 'waiting' ? 'waiting' : 'accepted';
    if (!['income', 'outcome'].includes(type)) {
      return res.status(400).json({ error: 'Тип документа должен быть income (оприходование) или outcome (списание)' });
    }
    if (!Array.isArray(lines) || lines.length === 0) {
      return res.status(400).json({ error: 'Добавьте хотя бы одну позицию' });
    }
    const warehouse = await prisma.warehouse.findFirst({ where: { id: String(warehouseId), isActive: true } });
    if (!warehouse) return res.status(400).json({ error: 'Склад не найден' });

    const max = await prisma.stockDocument.aggregate({ _max: { number: true } });
    const number = (max._max.number || 0) + 1;
    const docDate = date ? new Date(String(date)) : new Date();
    if (Number.isNaN(docDate.getTime())) return res.status(400).json({ error: 'Некорректная дата' });


    // Реквизиты поставщика из документа: создаём организацию (по ИНН) или обновляем реквизиты.
    // Статус: «updated» — документ принёс новые/изменённые реквизиты (ждут кнопку «Подтвердить»),
    // «actual» — карточка уже содержит те же данные (или только что создана по этому документу).
    const reqFields = ['inn', 'kpp', 'ogrn', 'bik', 'account', 'corrAccount', 'bankName', 'legalAddress'] as const;
    let supplierContactIdRef: { id: string | null } = { id: null };
    if (supplierRequisites && typeof supplierRequisites === 'object' && (supplierRequisites.inn || supplierOrg)) {
      const req: Record<string, string | null> = {};
      for (const k of reqFields) {
        const v = supplierRequisites[k];
        req[k] = v ? String(v).slice(0, 300) : null;
      }
      const orgName = String(supplierRequisites.name || supplierOrg || 'Организация').slice(0, 300);
      const existing = req.inn
        ? await prisma.contact.findFirst({ where: { kind: 'organization', inn: req.inn } })
        : null;
      if (!existing) {
        const created = await prisma.contact.create({
          data: {
            kind: 'organization',
            name: orgName,
            inn: req.inn, kpp: req.kpp, ogrn: req.ogrn,
            bik: req.bik, account: req.account, corrAccount: req.corrAccount,
            bankName: req.bankName, legalAddress: req.legalAddress,
            requisitesStatus: 'actual',
          },
        });
        supplierContactIdRef.id = created.id;
      } else {
        let changed = false;
        const data: Record<string, string> = {};
        for (const k of reqFields) {
          const v = req[k];
          if (v && (existing as any)[k] !== v) {
            data[k] = v;
            if ((existing as any)[k]) changed = true; // изменение заполненного поля = обновление
          }
        }
        if (Object.keys(data).length) changed = true; // заполнение пустых тоже обновление
        await prisma.contact.update({
          where: { id: existing.id },
          data: { ...data, requisitesStatus: changed ? 'updated' : 'actual' },
        });
        supplierContactIdRef.id = existing.id;
      }
    }

    const doc = await prisma.$transaction(async (tx) => {

      const created = await tx.stockDocument.create({
        data: {
          type,
          number,
          date: docDate,
          warehouseId: warehouse.id,
          comment: comment ? String(comment).slice(0, 500) : null,
          userId: user.id,
          status: docStatus,
          supplierOrg: supplierOrg ? String(supplierOrg).slice(0, 300) : null,
        },
      });
      // Запоминаем сопоставления «номенклатура поставщика → товар» для автоподстановки
      const org = supplierOrg ? String(supplierOrg).slice(0, 300) : '';
      for (const l of lines) {
        const art = l.supplierArticle ? String(l.supplierArticle).slice(0, 200) : '';
        const nm = l.supplierName ? String(l.supplierName).slice(0, 500) : '';
        if (!art || !l.productId) continue;
        const existing = await tx.supplierNomenclature.findUnique({
          where: { organization_article: { organization: org, article: art } },
        });
        if (existing) {
          await tx.supplierNomenclature.update({
            where: { id: existing.id },
            data: { productId: String(l.productId), name: nm || existing.name },
          });
        } else {
          await tx.supplierNomenclature.create({
            data: { organization: org, article: art, name: nm, productId: String(l.productId) },
          });
        }
      }
      for (const l of lines) {
        const qty = Number(l.quantity);
        const price = l.price === null || l.price === undefined || l.price === '' ? null : Number(l.price);
        if (!l.productId || !Number.isFinite(qty) || qty <= 0) {
          throw new Error('Некорректная строка документа: проверьте товар и количество');
        }
        const product = await tx.product.findUnique({ where: { id: String(l.productId) } });
        if (!product) throw new Error('Товар не найден');
        await tx.stockDocumentLine.create({
          data: { documentId: created.id, productId: product.id, quantity: qty, price },
        });
        if (docStatus !== 'accepted') continue; // «Ожидание»: документ зафиксирован, остатки не меняем
        await tx.stockMovement.create({
          data: {
            productId: product.id,
            warehouseId: warehouse.id,
            type,
            quantity: qty,
            price,
            date: docDate,
            comment: `${DOC_TYPE_TITLES[type]} №${number}${comment ? ` (${String(comment).slice(0, 120)})` : ''}`,
            userId: user.id,
          },
        });
        await tx.stockBalance.upsert({
          where: { productId_warehouseId: { productId: product.id, warehouseId: warehouse.id } },
          create: { productId: product.id, warehouseId: warehouse.id, quantity: type === 'income' ? qty : -qty },
          update: { quantity: { [type === 'income' ? 'increment' : 'decrement']: qty } },
        });
      }
      return created;
    });

    res.status(201).json(doc);
  } catch (e: any) {
    console.error('[stock-docs] create error:', e?.message || e);
    res.status(400).json({ error: e?.message || 'Ошибка создания документа' });
  }
});

// Печать: /:id/pdf — Счёт-фактура (оприходование) / Акт списания (списание)
router.get('/:id/pdf', async (req: AuthRequest, res) => {
  try {
    const doc = await prisma.stockDocument.findUnique({
      where: { id: req.params.id },
      include: {
        lines: { include: { product: { select: { name: true, article: true, sku: true, unit: true } } } },
        warehouse: { select: { name: true } },
      },
    });
    if (!doc) return res.status(404).json({ error: 'Документ не найден' });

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
      // При недоступном файле печатаем без логотипа.
    }

    const items = doc.lines.map((l) => {
      const qty = Number(l.quantity);
      const price = l.price === null ? 0 : Number(l.price);
      return {
        name: l.product.name,
        article: l.product.article || l.product.sku || '',
        unit: l.product.unit || 'шт',
        qty,
        price,
        sum: qty * price,
      };
    });
    const total = items.reduce((acc: number, it) => acc + it.sum, 0);

    const pdf = await buildStockDocPdf({
      kind: doc.type === 'income' ? 'sf' : 'akt',
      number: String(doc.number),
      date: formatDate(new Date(doc.date)),
      organization: requisites?.fullName || tenant?.name || '—',
      warehouseName: doc.warehouse?.name || '—',
      basis: doc.comment || `Складской документ №${doc.number}`,
      items,
      total,
      totalWords: amountToWords(total),
      directorName: (requisites as any)?.directorName || (requisites as any)?.ceoName || '',
      directorPosition: (requisites as any)?.directorPosition || 'Директор',
      logoPng: logoBuf,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="stock-doc-${doc.number}.pdf"`);
    res.send(pdf);
  } catch (e: any) {
    console.error('[stock-docs] pdf error:', e?.message || e);
    res.status(500).json({ error: 'Ошибка формирования печатной формы' });
  }
});

export default router;
