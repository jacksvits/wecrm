import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { runOneCSync, getEntitySync } from '../lib/onec-sync.js';
import { OneCClient } from '../lib/onec.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { currentTenant } from '../lib/tenant.js';
import { amountToWords, buildPkoPdf, formatDate } from '../lib/pko.js';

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
    const tenant = currentTenant();
    if (!tenant?.isMain) return res.status(403).json({ error: 'Доступно только в главном проекте' });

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
    const tenant = currentTenant();
    if (!tenant?.isMain) return res.status(403).json({ error: 'Доступно только в главном проекте' });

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

// GET /api/onec-plugin/orders/:id/pko.pdf — приходный кассовый ордер по заказу
router.get('/orders/:id/pko.pdf', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Только администратор' });
    const tenant = currentTenant();
    if (!tenant?.isMain) return res.status(403).json({ error: 'Доступно только в главном проекте' });

    const s = await prisma.oneCPluginSettings.findUnique({ where: { id: 1 } });
    if (!s?.isActive || !s.serviceUrl || !s.login || !s.password) {
      return res.status(400).json({ error: 'Плагин 1С не настроен или не активен' });
    }

    const client = new OneCClient(s.serviceUrl, s.login, s.password);
    const details = await client.getCustomerOrderDetails(String(req.params.id));
    const order = details.order;
    if (!order?.id) return res.status(404).json({ error: 'Заказ 1С не найден' });
    if (order.amount === undefined || !Number.isFinite(order.amount)) {
      return res.status(400).json({ error: 'У заказа нет суммы для формирования ПКО' });
    }

    const counterparty = order.counterparty || await client.getCounterpartyName(order.counterpartyKey);
    const now = new Date();
    const orderDate = order.date ? new Date(order.date) : now;
    const pdf = await buildPkoPdf({
      number: order.number,
      date: formatDate(now),
      dateShort: formatDate(now),
      organization: tenant?.name || 'WeLANS IT Consulting',
      payer: counterparty || '—',
      basis: `Оплата по заказу клиента ${order.number} от ${formatDate(orderDate)}`,
      amount: order.amount,
      amountWords: amountToWords(order.amount),
      attachment: `Заказ клиента ${order.number}`,
    });

    const filename = `PKO_${order.number.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.send(pdf);
  } catch (err: any) {
    console.error('[onec-plugin] PKO PDF error:', err.message);
    res.status(500).json({ error: err.message });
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
