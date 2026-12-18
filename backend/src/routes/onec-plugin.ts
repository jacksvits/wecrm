import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma.js';
import { runOneCSync, getEntitySync } from '../lib/onec-sync.js';
import { OneCClient, OneCPrintableDocumentKind } from '../lib/onec.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { buildAktPdf } from '../lib/akt-upd.js';
import { amountInWords, buildInvoicePdf } from '../lib/invoice-pdf.js';
import { formatDate } from '../lib/pko.js';
import { currentTenant, uploadsRoot } from '../lib/tenant.js';

const router = Router();

// GET /api/onec-plugin — настройки плагина (пароль не возвращается)
router.get('/', authMiddleware, async (_req, res) => {
  try {
    const s = await prisma.oneCPluginSettings.findUnique({ where: { id: 1 } });
    res.json({
      isActive: s?.isActive ?? false,
      serviceUrl: s?.serviceUrl ?? '',
      login: s?.login ?? '',
      hasPassword: !!s?.password,
      syncIntervalMinutes: s?.syncIntervalMinutes ?? 15,
      kindFolder: s?.kindFolder ?? '',
      lastSyncAt: s?.lastSyncAt ?? null,
      lastSyncResult: s?.lastSyncResult ?? null,
      entitySync: getEntitySync(s?.entitySync),
    });
  } catch (err: any) {
    console.error('[onec-plugin] GET error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/onec-plugin — сохранение настроек (только админ; пустой пароль = не менять)
router.post('/', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Только администратор' });
    const { isActive, serviceUrl, login, password, syncIntervalMinutes, entitySync, kindFolder } = req.body || {};
    if (isActive !== undefined && typeof isActive !== 'boolean') {
      return res.status(400).json({ error: 'Некорректный флаг активности' });
    }
    if (serviceUrl !== undefined && typeof serviceUrl !== 'string') {
      return res.status(400).json({ error: 'Некорректная ссылка веб-версии 1С' });
    }
    if (kindFolder !== undefined && typeof kindFolder !== 'string') {
      return res.status(400).json({ error: 'Некорректная папка видов номенклатуры' });
    }
    const existing = await prisma.oneCPluginSettings.findUnique({ where: { id: 1 } });
    const data = {
      isActive: isActive !== undefined ? isActive : (existing?.isActive ?? false),
      serviceUrl: serviceUrl !== undefined ? serviceUrl.trim() : (existing?.serviceUrl ?? ''),
      login: login !== undefined ? login.trim() : (existing?.login ?? ''),
      password: password ? String(password) : (existing?.password ?? ''),
      syncIntervalMinutes: syncIntervalMinutes !== undefined
        ? Math.max(5, Math.min(1440, Number(syncIntervalMinutes) || 15))
        : (existing?.syncIntervalMinutes ?? 15),
      entitySync: entitySync !== undefined ? (getEntitySync(entitySync) as any) : (existing?.entitySync ?? (getEntitySync(undefined) as any)),
      kindFolder: kindFolder !== undefined ? kindFolder.trim() : (existing?.kindFolder ?? ''),
      updatedAt: new Date(),
    };
    const saved = await prisma.oneCPluginSettings.upsert({
      where: { id: 1 },
      create: { id: 1, ...data },
      update: data,
    });
    res.json({
      isActive: saved.isActive,
      serviceUrl: saved.serviceUrl,
      login: saved.login,
      hasPassword: !!saved.password,
      syncIntervalMinutes: saved.syncIntervalMinutes,
      kindFolder: saved.kindFolder,
      lastSyncAt: saved.lastSyncAt,
      lastSyncResult: saved.lastSyncResult,
      entitySync: getEntitySync(saved.entitySync),
    });
  } catch (err: any) {
    console.error('[onec-plugin] POST error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/onec-plugin/orders — read-only список заказов клиента 1С для раздела «Документы»
router.get('/orders', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Только администратор' });

    // prisma привязан к текущему тенанту: настройки и OData-запрос относятся к его 1С.
    const s = await prisma.oneCPluginSettings.findUnique({ where: { id: 1 } });
    if (!s?.isActive || !s.serviceUrl || !s.login || !s.password) {
      return res.status(400).json({ error: 'Плагин 1С не настроен или не активен' });
    }

    const rawDays = Number(req.query.days ?? 0);
    const days = Number.isFinite(rawDays) ? Math.max(0, Math.min(3650, Math.floor(rawDays))) : 0;
    const limitRaw = Number(req.query.limit ?? 200);
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(500, Math.floor(limitRaw))) : 200;
    const offsetRaw = Number(req.query.offset ?? 0);
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.floor(offsetRaw)) : 0;
    const search = String(req.query.search || '').trim().slice(0, 200);
    const dateFrom = days > 0 ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : undefined;
    const includeDetails = req.query.includeDetails === '1';
    let dateTo: Date | undefined;
    if (req.query.dateTo) {
      const parsed = new Date(String(req.query.dateTo));
      if (isNaN(parsed.getTime())) return res.status(400).json({ error: 'Некорректная дата окончания' });
      dateTo = parsed;
    }

    const client = new OneCClient(s.serviceUrl, s.login, s.password);
    const page = await client.getCustomerOrders({ dateFrom, dateTo, search, limit, offset, includePaymentStatus: !includeDetails && req.query.withPaymentStatus === '1', includeDetails });
    res.json({ ...page, days, search });
  } catch (err: any) {
    console.error('[onec-plugin] orders error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/onec-plugin/orders/:id/details — связанные документы и оплата заказа
router.get('/orders/:id/details', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Только администратор' });

    // prisma привязан к текущему тенанту: настройки и OData-запрос относятся к его 1С.
    const s = await prisma.oneCPluginSettings.findUnique({ where: { id: 1 } });
    if (!s?.isActive || !s.serviceUrl || !s.login || !s.password) {
      return res.status(400).json({ error: 'Плагин 1С не настроен или не активен' });
    }

    const client = new OneCClient(s.serviceUrl, s.login, s.password);
    const details = await client.getCustomerOrderDetails(String(req.params.id));
    res.json(details);
  } catch (err: any) {
    console.error('[onec-plugin] order details error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PDF связанного счёта/акта 1С. Формируется из фактических полей OData;
// прямая ссылка документа на заказ проверяется в getCustomerOrderPrintData.
router.get('/orders/:orderId/documents/:kind/:documentId/pdf', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Только администратор' });
    const orderId = String(req.params.orderId);
    const documentId = String(req.params.documentId);
    const kind = String(req.params.kind);
    const guidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!guidPattern.test(orderId) || !guidPattern.test(documentId)) {
      return res.status(400).json({ error: 'Некорректный идентификатор заказа или документа 1С' });
    }
    if (kind !== 'invoice' && kind !== 'act') {
      return res.status(400).json({ error: 'PDF доступен только для счёта и акта выполненных работ' });
    }

    const s = await prisma.oneCPluginSettings.findUnique({ where: { id: 1 } });
    if (!s?.isActive || !s.serviceUrl || !s.login || !s.password) {
      return res.status(400).json({ error: 'Плагин 1С не настроен или не активен' });
    }
    const client = new OneCClient(s.serviceUrl, s.login, s.password);
    const data = await client.getCustomerOrderPrintData(orderId, kind as OneCPrintableDocumentKind, documentId);
    const documentDate = new Date(data.date || data.orderDate);
    if (isNaN(documentDate.getTime())) throw new Error('В документе 1С не указана корректная дата');

    const tenant = currentTenant();
    const requisites = await prisma.organizationRequisites.findFirst();
    const seller = { ...(requisites as any), fullName: requisites?.fullName || tenant?.name || 'WeLANS IT Consulting' };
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

    const safeNumber = data.number.replace(/[^0-9A-Za-z_-]+/g, '_') || data.id;
    const displayName = kind === 'invoice' ? `Счёт-${data.number}.pdf` : `АВР-${data.number}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${kind === 'invoice' ? 'invoice' : 'AVR'}-${safeNumber}.pdf"; filename*=UTF-8''${encodeURIComponent(displayName)}`);
    res.setHeader('Cache-Control', 'private, no-store');

    if (kind === 'invoice') {
      const pdf = await buildInvoicePdf({
        number: data.number,
        createdAt: documentDate,
        total: data.total,
        contact: data.customer,
        items: data.items.map((item) => ({
          quantity: item.qty,
          price: item.price,
          sum: item.sum,
          product: { name: item.name, unit: item.unit },
        })),
      }, {
        ...seller,
        sourceTotals: { subtotal: data.subtotal, vatSum: data.vatSum, total: data.total, vatRate: data.vatRate },
      }, logoBuf, null, data.number);
      pdf.on('error', (error) => {
        console.error('[onec-plugin] invoice PDF stream error:', error.message);
        if (!res.headersSent) res.status(500).json({ error: 'Ошибка формирования PDF счёта 1С' });
        else res.destroy(error);
      });
      pdf.pipe(res);
      pdf.end();
      return;
    }

    const orderDate = data.orderDate ? new Date(data.orderDate) : null;
    const basis = `Заказ клиента ${data.orderNumber || '—'}${orderDate && !isNaN(orderDate.getTime()) ? ` от ${formatDate(orderDate)}` : ''}`;
    const pdf = await buildAktPdf({
      number: data.number,
      date: formatDate(documentDate),
      organization: seller.fullName,
      customer: data.customer.name,
      basis,
      basisName: 'Заказ клиента',
      seller,
      buyer: data.customer,
      items: data.items,
      total: data.total,
      subtotal: data.subtotal,
      vatSum: data.vatSum,
      vatRate: data.vatRate,
      totalWords: amountInWords(data.total),
      directorName: requisites?.directorName || '',
      directorPosition: requisites?.directorPosition || '',
    }, logoBuf);
    res.send(pdf);
  } catch (err: any) {
    console.error('[onec-plugin] linked document PDF error:', err.message);
    const status = /не найден|не связан|HTTP 404/i.test(err.message || '') ? 404 : 500;
    res.status(status).json({ error: err.message || 'Ошибка формирования PDF документа 1С' });
  }
});

// POST /api/onec-plugin/test — проверка соединения с 1С
router.post('/test', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Только администратор' });
    const s = await prisma.oneCPluginSettings.findUnique({ where: { id: 1 } });
    const url = req.body?.serviceUrl ?? s?.serviceUrl ?? '';
    const login = req.body?.login ?? s?.login ?? '';
    const password = req.body?.password || s?.password || '';
    if (!url || !login || !password) {
      return res.status(400).json({ error: 'Заполните ссылку, логин и пароль' });
    }
    // pingDetailed возвращает реальную причину (401/404/тайм-аут) — без неё тенант видел
    // просто «Не удалось подключиться» и не мог понять, что чинить
    const result = await new OneCClient(url, login, password).pingDetailed();
    res.json(result);
  } catch (err: any) {
    res.json({ ok: false, message: err.message });
  }
});

// Фоновый запуск синхронизации (полный цикл может занимать минуты — HTTP-запрос не ждёт)
let syncRunning = false;

function startBackgroundSync() {
  syncRunning = true;
  runOneCSync()
    .catch((e: any) => console.error('[onec-plugin] background sync error:', e.message))
    .finally(() => { syncRunning = false; });
}

// POST /api/onec-plugin/sync — ручной запуск синхронизации в фоне
router.post('/sync', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Только администратор' });
    if (syncRunning) return res.status(409).json({ error: 'Синхронизация уже выполняется, дождитесь завершения' });
    startBackgroundSync();
    res.json({ started: true, message: 'Синхронизация запущена в фоне' });
  } catch (err: any) {
    console.error('[onec-plugin] sync error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/onec-plugin/prune-categories — удалить категории CRM, чьи виды 1С вне выбранной папки kindFolder
// (у товаров categoryId станет NULL по FK SetNull; сами товары не удаляются)
router.post('/prune-categories', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Только администратор' });
    const s = await prisma.oneCPluginSettings.findUnique({ where: { id: 1 } });
    const kindFolders = (s?.kindFolder || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (!kindFolders.length) return res.status(400).json({ error: 'Сначала укажите «Папку видов номенклатуры» в настройках' });
    if (!s?.serviceUrl || !s?.login || !s?.password) return res.status(400).json({ error: 'Заполните подключение к 1С (ссылка, логин, пароль)' });

    const client = new OneCClient(s.serviceUrl, s.login, s.password);
    const kindTree = await client.getKindTree();
    const lowers = kindFolders.map((x) => x.toLowerCase());
    const folderIds = new Set(kindTree.filter((n) => n.isGroup && lowers.includes(n.name.trim().toLowerCase())).map((n) => n.onecId));
    if (!folderIds.size) return res.status(404).json({ error: `Папки «${kindFolders.join('», «')}» не найдены в справочнике видов номенклатуры 1С` });

    // onecId узлов выбранной папки и всех её потомков
    const scope = new Set<string>();
    const walk = (id: string) => {
      if (scope.has(id)) return;
      scope.add(id);
      for (const n of kindTree) if (n.parentOnecId === id) walk(n.onecId);
    };
    for (const id of folderIds) walk(id);

    const result = await prisma.productCategory.deleteMany({ where: { onecId: { not: null, notIn: [...scope] } } });
    res.json({ success: true, deleted: result.count });
  } catch (err: any) {
    console.error('[onec-plugin] prune-categories error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/onec-plugin/sync-status — статус фоновой синхронизации
router.get('/sync-status', authMiddleware, async (_req, res) => {
  try {
    const s = await prisma.oneCPluginSettings.findUnique({ where: { id: 1 } });
    res.json({
      running: syncRunning,
      lastSyncAt: s?.lastSyncAt ?? null,
      lastSyncResult: s?.lastSyncResult ?? null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
