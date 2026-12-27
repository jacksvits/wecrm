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
import { currentTenant, uploadsRoot, pinTenantContext } from '../lib/tenant.js';
import multer from 'multer';
import { parseSupplyFile, matchSupplyRows } from '../lib/supply-parse.js';
import { randomArticle } from '../lib/article.js';
import {
  parseInventoryXls,
  matchInventoryRows,
  roundQty,
  applyInventoryToWarehouse,
  type InventoryColumnMap,
} from '../lib/inventory-count.js';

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
  // Аналоги: движение пишем по карточке строки, а физический баланс меняем на держателе группы
  const productIds = [...new Set(lines.map((l: any) => String(l.productId)))] as string[];
  const lineProducts = productIds.length
    ? await tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, analogGroupId: true } })
    : [];
  const groupIds = [...new Set(lineProducts.map((p: any) => p.analogGroupId).filter(Boolean))] as string[];
  const groups = groupIds.length ? await tx.productAnalogGroup.findMany({ where: { id: { in: groupIds } } }) : [];
  const holderByGroup = new Map<string, string>(groups.map((g: any) => [g.id, g.stockProductId]));
  const analogByProduct = new Map<string, string | null>(lineProducts.map((p: any) => [p.id, p.analogGroupId || null]));
  const balanceIdOf = (pid: string) => {
    const gid = analogByProduct.get(pid);
    return (gid && holderByGroup.get(gid)) || pid;
  };
  for (const l of lines) {
    const qty = l.quantity * sign;
    const balanceProductId = balanceIdOf(l.productId);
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
      where: { productId_warehouseId: { productId: balanceProductId, warehouseId: doc.warehouseId } },
      create: { productId: balanceProductId, warehouseId: doc.warehouseId, quantity: doc.type === 'income' ? qty : -qty },
      update: { quantity: { [doc.type === 'income' ? (sign > 0 ? 'increment' : 'decrement') : (sign > 0 ? 'decrement' : 'increment')]: l.quantity } },
    });
  }
}

/* ============ Инвентаризация по Excel-файлу ============ */

const inventoryUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// Разбор файла инвентаризации: поддерживаются .xlsx, .xls и .csv.
// При нестандартных заголовках возвращает needsMapping + список столбцов для ручного выбора.
router.post('/inventory-parse', inventoryUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Файл не загружен' });
    const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    if (!/\.(xlsx|xls|csv)$/i.test(originalName)) {
      return res.status(400).json({ error: 'Поддерживаются файлы Excel (.xlsx, .xls) и CSV' });
    }
    const colKeys: (keyof InventoryColumnMap)[] = ['name', 'article', 'barcode', 'qty', 'price', 'unit'];
    const map: Partial<InventoryColumnMap> = {};
    for (const k of colKeys) {
      const raw = (req.body || {})[`col_${k}`];
      if (raw !== undefined && raw !== '') {
        const n = Number(raw);
        if (Number.isInteger(n)) map[k] = n;
      }
    }
    const explicit = Object.keys(map).length > 0;
    const headerRowRaw = (req.body || {}).headerRow;
    const headerRow = headerRowRaw !== undefined && headerRowRaw !== '' ? Number(headerRowRaw) : undefined;
    const sheetName = typeof req.body?.sheetName === 'string' ? req.body.sheetName : undefined;

    const parsed = parseInventoryXls(req.file.buffer, explicit ? { map, headerRow, sheetName, explicit } : undefined);
    res.json({ ...parsed, fileName: originalName });
  } catch (e: any) {
    console.error('[stock-docs:inventory-parse]', e?.message || e);
    res.status(400).json({ error: e?.message || 'Не удалось прочитать файл Excel' });
  }
});

// Сопоставление строк файла с номенклатурой контура выбранного склада + текущие остатки и разница
router.post('/inventory-match', async (req, res) => {
  try {
    const { warehouseId, rows } = req.body || {};
    if (!warehouseId) return res.status(400).json({ error: 'Выберите склад' });
    const warehouse = await prisma.warehouse.findUnique({ where: { id: String(warehouseId) } });
    if (!warehouse || !warehouse.isActive) return res.status(400).json({ error: 'Склад не найден или неактивен' });
    if (!Array.isArray(rows)) return res.status(400).json({ error: 'Некорректный список строк' });
    if (rows.length > 20000) return res.status(400).json({ error: 'Слишком много строк в файле (максимум 20000)' });

    const cleanRows = rows.map((r: any, idx: number) => ({
      rowNumber: Number(r?.rowNumber) || idx + 1,
      article: String(r?.article ?? '').slice(0, 200),
      name: String(r?.name ?? '').slice(0, 500),
      barcode: String(r?.barcode ?? '').slice(0, 100),
      unit: String(r?.unit ?? '').slice(0, 30),
      quantity: Math.max(0, roundQty(Number(r?.quantity) || 0)),
      price: r?.price != null && Number.isFinite(Number(r.price)) ? Number(r.price) : null,
      productId: r?.productId === null ? null : (r?.productId ? String(r.productId) : undefined),
    }));
    if (!cleanRows.length) {
      return res.json({
        warehouse: { id: warehouse.id, name: warehouse.name, division: warehouse.division },
        items: [],
        unmatched: [],
        summary: { totalSourceRows: 0, matchedPositions: 0, withDiff: 0, matchedCount: 0, unmatchedPositions: 0 },
      });
    }
    const result = await matchInventoryRows(prisma, cleanRows, warehouse);
    res.json({ warehouse: { id: warehouse.id, name: warehouse.name, division: warehouse.division }, ...result });
  } catch (e: any) {
    console.error('[stock-docs:inventory-match]', e?.message || e);
    res.status(500).json({ error: e?.message || 'Ошибка сопоставления позиций' });
  }
});

// Проведение инвентаризации:
// - сопоставленные позиции выравниваются до количества из документа на выбранном складе
//   (положительная разница — оприходованием, отрицательная — списанием, сразу «Принято»);
// - отмеченные несопоставленные строки — создаются новыми карточками номенклатуры с остатком из файла.
router.post('/inventory-apply', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const { warehouseId, date, comment, fileName, items } = req.body || {};
    if (!Array.isArray(items)) return res.status(400).json({ error: 'Нет списка позиций для проведения' });

    interface ApplyInput {
      productId: string | null;
      name: string;
      article: string;
      barcode: string;
      unit: string;
      quantity: number;
      price: number | null;
      createNew: boolean;
    }
    const normalized: ApplyInput[] = [];
    for (const it of items) {
      const pid = it?.productId ? String(it.productId) : null;
      const createNew = !pid && it?.createNew === true;
      if (!pid && !createNew) continue; // снятая галочка «создать» — строка пропускается
      const qty = Number(it?.quantity);
      if (!Number.isFinite(qty) || qty < 0) {
        return res.status(400).json({ error: `Некорректное количество у позиции «${String(it?.name || pid || '').slice(0, 80)}» (должно быть >= 0)` });
      }
      if (qty > 1e9) return res.status(400).json({ error: 'Слишком большое количество в строке инвентаризации' });
      const price = it?.price != null && it?.price !== '' && Number.isFinite(Number(it.price)) && Number(it.price) >= 0 ? Number(it.price) : null;
      const name = String(it?.name || '').trim().slice(0, 500);
      const article = String(it?.article || '').trim().slice(0, 100);
      const barcode = String(it?.barcode || '').trim().slice(0, 100);
      if (!pid && !name && !article && !barcode) {
        return res.status(400).json({ error: 'У новой позиции должно быть название, артикул или штрихкод' });
      }
      normalized.push({
        productId: pid,
        name,
        article,
        barcode,
        unit: String(it?.unit || 'шт').trim().slice(0, 30) || 'шт',
        quantity: roundQty(qty),
        price,
        createNew,
      });
    }
    if (!normalized.length) return res.status(400).json({ error: 'Нет позиций для проведения: выберите позиции или отметьте новые для создания' });

    const warehouse = await prisma.warehouse.findFirst({ where: { id: String(warehouseId), isActive: true } });
    if (!warehouse) return res.status(400).json({ error: 'Склад не найден или неактивен' });
    const whDiv = warehouse.division || 'sale';
    const docDate = date ? new Date(String(date)) : new Date();
    if (Number.isNaN(docDate.getTime())) return res.status(400).json({ error: 'Некорректная дата документа' });
    const baseComment = String(comment || '').trim().slice(0, 200);
    const fileLabel = String(fileName || '').trim().slice(0, 100);

    const result = await prisma.$transaction(
      (tx: any) => applyInventoryToWarehouse(tx, { warehouse, items: normalized, docDate, userId: user.id, baseComment, fileLabel }),
      { timeout: 120000, maxWait: 15000 },
    );

    res.status(201).json(result);
  } catch (e: any) {
    console.error('[stock-docs:inventory-apply]', e?.message || e);
    res.status(400).json({ error: e?.message || 'Ошибка проведения инвентаризации' });
  }
});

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

// Явно фиксируем tenant-контекст по Host внутри всех обработчиков (в т.ч. загрузки Excel через multer),
// чтобы запросы с поддоменов организаций никогда не писали в БД главной организации.
pinTenantContext(router);

export default router;
