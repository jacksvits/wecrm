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
    const rows = await parseSupplyFile(req.file.buffer, originalName);
    if (!rows.length) {
      return res.status(400).json({ error: 'Не удалось извлечь строки: поддерживаются XLSX и текстовые PDF (счёт, счёт-фактура, УПД, накладная)' });
    }
    const matched = await matchSupplyRows(rows, prisma);
    res.json({ rows: matched, fileName: originalName });
  } catch (e: any) {
    console.error('[stock-docs:supply-parse]', e);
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
    const { type, warehouseId, comment, date, lines } = req.body || {};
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

    const doc = await prisma.$transaction(async (tx) => {
      const created = await tx.stockDocument.create({
        data: {
          type,
          number,
          date: docDate,
          warehouseId: warehouse.id,
          comment: comment ? String(comment).slice(0, 500) : null,
          userId: user.id,
        },
      });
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
