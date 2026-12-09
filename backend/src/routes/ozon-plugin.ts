import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { testOzonConnection, runOzonFullSync, fetchOzonCategoryTree, importOzonProducts, fetchOzonPostings, ozonApiRawFull, ozonApiJson } from '../lib/ozon.js';

const router = Router();

// GET /api/ozon-plugin — состояние: настройки (без API-ключа), статистика по товарам
router.get('/', authMiddleware, async (_req, res) => {
  try {
    const s = await prisma.ozonSellerSettings.findUnique({ where: { id: 1 } });
    const [flagged, synced] = await Promise.all([
      prisma.product.count({ where: { syncToOzon: true, isActive: true } }),
      prisma.product.count({ where: { syncToOzon: true, ozonProductId: { not: null } } }),
    ]);
    let lastSync: any = null;
    if (s?.lastSyncResult) {
      try { lastSync = JSON.parse(s.lastSyncResult); } catch { lastSync = null; }
    }
    res.json({
      isActive: s?.isActive ?? false,
      // опция «Авто синхронизация»: фоновая синхронизация по расписанию (worker)
      autoSync: s?.autoSync ?? true,
      // режимы синхронизации (направление): 'to_ozon' — из CRM в кабинет (по умолчанию); 'from_ozon' — из кабинета в CRM
      productsMode: s?.productsMode ?? 'to_ozon',
      pricesMode: s?.pricesMode ?? 'to_ozon',
      stocksMode: s?.stocksMode ?? 'to_ozon',
      // расписание: независимые интервалы авто-синхронизации товаров, цен и остатков (минуты)
      productsIntervalMinutes: s?.productsIntervalMinutes ?? 60,
      pricesIntervalMinutes: s?.pricesIntervalMinutes ?? 60,
      stocksIntervalMinutes: s?.stocksIntervalMinutes ?? 60,
      // целевой склад CRM для остатков из кабинета (NULL — первый активный склад)
      stockWarehouseId: s?.stockWarehouseId ?? null,
      clientId: s?.clientId ?? '',
      apiKeySet: !!s?.apiKey,
      defaultTypeId: s?.defaultTypeId ?? null,
      lastSyncAt: s?.lastSyncAt ?? null,
      lastSync,
      flagged,
      synced,
      error: null as string | null,
    });
  } catch (err: any) {
    console.error('[ozon-plugin] GET error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/ozon-plugin — сохранить подключение (admin; пустой apiKey = не менять).
// После сохранения выполняется проверка подключения к OZON API.
router.post('/', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Только администратор' });
    const { clientId, apiKey, defaultTypeId, autoSync, stockWarehouseId,
      productsMode, pricesMode, stocksMode,
      productsIntervalMinutes, pricesIntervalMinutes, stocksIntervalMinutes } = req.body || {};
    if (clientId !== undefined && typeof clientId !== 'string') return res.status(400).json({ error: 'Некорректный Client-Id' });
    if (stockWarehouseId !== undefined && stockWarehouseId !== null && typeof stockWarehouseId !== 'string') {
      return res.status(400).json({ error: 'Некорректный склад для остатков' });
    }
    // режимы синхронизации: только 'to_ozon' или 'from_ozon'
    for (const value of [productsMode, pricesMode, stocksMode]) {
      if (value !== undefined && value !== 'to_ozon' && value !== 'from_ozon') {
        return res.status(400).json({ error: 'Некорректный режим синхронизации' });
      }
    }
    // интервалы расписания: 5–1440 минут
    for (const value of [productsIntervalMinutes, pricesIntervalMinutes, stocksIntervalMinutes]) {
      if (value !== undefined && (!Number.isInteger(value) || value < 5 || value > 1440)) {
        return res.status(400).json({ error: 'Интервал синхронизации должен быть целым числом от 5 до 1440 минут' });
      }
    }

    const existing = await prisma.ozonSellerSettings.findUnique({ where: { id: 1 } });
    const data = {
      clientId: clientId !== undefined ? clientId.trim() : (existing?.clientId ?? ''),
      apiKey: apiKey ? String(apiKey) : (existing?.apiKey ?? ''),
      // расписание: независимые интервалы товаров/цен/остатков (минуты); не переданы — сохраняем текущие
      productsIntervalMinutes: productsIntervalMinutes !== undefined ? productsIntervalMinutes : (existing?.productsIntervalMinutes ?? 60),
      pricesIntervalMinutes: pricesIntervalMinutes !== undefined ? pricesIntervalMinutes : (existing?.pricesIntervalMinutes ?? 60),
      stocksIntervalMinutes: stocksIntervalMinutes !== undefined ? stocksIntervalMinutes : (existing?.stocksIntervalMinutes ?? 60),
      // режимы синхронизации: не переданы — сохраняем текущие
      productsMode: productsMode !== undefined ? productsMode : (existing?.productsMode ?? 'to_ozon'),
      pricesMode: pricesMode !== undefined ? pricesMode : (existing?.pricesMode ?? 'to_ozon'),
      stocksMode: stocksMode !== undefined ? stocksMode : (existing?.stocksMode ?? 'to_ozon'),
      defaultTypeId:
        defaultTypeId !== undefined
          ? (defaultTypeId === null || defaultTypeId === '' ? null : Math.max(1, Number(defaultTypeId)))
          : (existing?.defaultTypeId ?? null),
      // опция «Авто синхронизация»: не передана (старые клиенты) — сохраняем текущее значение
      autoSync: typeof autoSync === 'boolean' ? autoSync : (existing?.autoSync ?? true),
      // целевой склад для остатков из кабинета: пустая строка — сброс (первый активный склад)
      stockWarehouseId: stockWarehouseId !== undefined ? (stockWarehouseId || null) : (existing?.stockWarehouseId ?? null),
    };

    // Проверка подключения при сохранении
    let isActive = false;
    let error: string | null = null;
    if (data.clientId && data.apiKey) {
      const check = await testOzonConnection({ clientId: data.clientId, apiKey: data.apiKey });
      isActive = check.ok;
      error = check.error ?? null;
    }

    const saved = await prisma.ozonSellerSettings.upsert({
      where: { id: 1 },
      create: { id: 1, ...data, isActive },
      update: { ...data, isActive },
    });
    res.json({
      isActive: saved.isActive,
      autoSync: saved.autoSync,
      clientId: saved.clientId,
      apiKeySet: !!saved.apiKey,
      productsMode: saved.productsMode,
      pricesMode: saved.pricesMode,
      stocksMode: saved.stocksMode,
      productsIntervalMinutes: saved.productsIntervalMinutes,
      pricesIntervalMinutes: saved.pricesIntervalMinutes,
      stocksIntervalMinutes: saved.stocksIntervalMinutes,
      stockWarehouseId: saved.stockWarehouseId ?? null,
      error,
    });
  } catch (err: any) {
    console.error('[ozon-plugin] POST error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/ozon-plugin/categories — дерево категорий OZON (для выбора категории по умолчанию)
router.get('/categories', authMiddleware, async (_req, res) => {
  try {
    const tree = await fetchOzonCategoryTree();
    res.json({ items: tree });
  } catch (err: any) {
    console.error('[ozon-plugin] categories error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

// POST /api/ozon-plugin/import — привязка каталога OZON к товарам CRM (по артикулу)
router.post('/import', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const summary = await importOzonProducts(req.user?.id);
    res.json(summary);
  } catch (err: any) {
    console.error('[ozon-plugin] import error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

// POST /api/ozon-plugin/postings/:postingNumber/ship — «Передать к отгрузке» (аналог кнопки в Seller-кабинете)
// Оставлен для совместимости; новый интерфейс использует единый роут /action ниже
router.post('/postings/:postingNumber/ship', authMiddleware, async (req, res) => {
  try {
    const r = await ozonApiJson('/v2/posting/fbs/ship', 'POST', { posting_number: req.params.postingNumber });
    res.json({ ok: r?.result !== false });
  } catch (e: any) {
    res.status(502).json({ error: e.message || 'Не удалось перевести отправление к отгрузке' });
  }
});

// Единый роут действий со статусом отправления — полная обработка заказа без Seller-кабинета.
// Схемы v4 (актуальные после миграции OZON) перебираются в порядке вероятности;
// ответ OZON с деталями валидации пробрасывается в ошибку.
router.post('/postings/:postingNumber/action', authMiddleware, async (req, res) => {
  try {
    const action = String(req.body?.action || '');
    const pn = req.params.postingNumber;

    if (action === 'ship') {
      // v4 ship: нужны sku и количество товаров отправления — берём из свежего списка v4
      const postings = await fetchOzonPostings(7);
      const posting = postings.find((x: any) => x.posting_number === pn);
      if (!posting) return res.status(404).json({ error: 'Отправление не найдено в OZON за последние 7 дней' });
      const products = (posting.products || [])
        .filter((x: any) => Number(x.sku) > 0)
        .map((x: any) => ({ sku: Number(x.sku), quantity: Math.max(1, Number(x.quantity) || 1) }));
      if (!products.length) return res.status(502).json({ error: 'OZON не вернул sku товаров отправления — перевод к отгрузке невозможен' });
      // Варианты схемы FbsPostingShipV3Request (валидация OZON раскрыта пошагово: packages -> posting_number -> products)
      const shipBodies = [
        { posting_number: pn, packages: [{ products }] },
        { posting_number: pn, packages: [{ items: products }] },
        { packages: [{ posting_number: pn, products }] },
        { packages: [{ posting_number: pn, items: products }] },
      ];
      let lastErr = '';
      for (const body of shipBodies) {
        try {
          const r = await ozonApiJson('/v4/posting/fbs/ship', 'POST', body);
          return res.json({ ok: r?.result !== false });
        } catch (e: any) {
          lastErr = e.message || String(e);
          if (!/INVALID_ARGUMENT|invalid FbsPostingShip/i.test(lastErr)) break; // не схема — сразу отдать ошибку
        }
      }
      return res.status(502).json({ error: lastErr || 'OZON не выполнил перевод к отгрузке' });
    }

    const ACTION_ENDPOINTS: Record<string, string[]> = {
      confirm: ['/v4/posting/fbs/confirm', '/v2/posting/fbs/awaiting-confirm'],
      assemble: ['/v4/posting/fbs/assemble', '/v2/posting/fbs/assembling'],
      cancel: ['/v4/posting/fbs/cancel', '/v2/posting/fbs/cancel'],
    };
    const candidates = ACTION_ENDPOINTS[action];
    if (!candidates) return res.status(400).json({ error: 'Неизвестное действие' });
    let lastErr = '';
    for (const path of candidates) {
      try {
        const r = await ozonApiJson(path, 'POST', { posting_number: pn });
        return res.json({ ok: r?.result !== false });
      } catch (e: any) {
        lastErr = e.message || String(e);
      }
    }
    res.status(502).json({ error: lastErr || 'OZON не выполнил действие' });
  } catch (e: any) {
    res.status(502).json({ error: e.message || 'Не удалось выполнить действие' });
  }
});

// GET /api/ozon-plugin/postings/:postingNumber/label — PDF-наклейка OZON для печати (без входа в Seller-кабинет)
router.get('/postings/:postingNumber/label', authMiddleware, async (req, res) => {
  const pn = req.params.postingNumber;
  const sendPdf = (buffer: Buffer) => {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="label-${pn}.pdf"`);
    res.send(buffer);
  };
  const diagnostics: string[] = [];
  try {
    // 1. Задача генерации этикетки v3 (актуальный flow после миграции OZON 2026).
    //    Ответ без обёртки: {tasks:[{task_id, task_type}]} — парсим все известные формы.
    const created = await ozonApiJson('/v3/posting/fbs/package-label/create', 'POST', { posting_numbers: [pn] });
    const taskId = created?.result?.task_id ?? created?.result?.taskId
      ?? created?.tasks?.[0]?.task_id ?? created?.tasks?.[0]?.taskId
      ?? created?.task_id ?? null;
    if (taskId) {
      // Кандидаты эндпоинта статуса задачи (схема get менялась между версиями API)
      const getCandidates: ((id: string) => [string, 'GET' | 'POST', any])[] = [
        (id: string) => [`/v3/posting/fbs/package-label/get?task_id=${id}`, 'GET', null],
        (id: string) => [`/v3/posting/fbs/package-label/get?task_ids=${id}`, 'GET', null],
        (id: string) => [`/v3/posting/fbs/package-label/get`, 'POST', { task_id: Number(id) || id }],
        (id: string) => [`/v3/posting/fbs/package-label/tasks?task_id=${id}`, 'GET', null],
        (id: string) => [`/v4/posting/fbs/package-label/get?task_id=${id}`, 'GET', null],
        (id: string) => [`/v2/posting/fbs/package-label/get?task_id=${id}`, 'GET', null],
      ];
      for (let round = 0; round < 8; round++) {
        if (round > 0) await new Promise(x => setTimeout(x, 1500));
        for (const build of getCandidates) {
          const [path, method, body] = build(String(taskId));
          try {
            if (method === 'GET') {
              const g = await ozonApiRawFull(path, 'GET');
              diagnostics.push(`${method} ${path} -> ${g.status} ${g.text.slice(0, 120)}`);
              const gj = JSON.parse(g.text);
              const gr = gj?.result ?? gj?.tasks?.[0] ?? gj ?? {};
              const fileUrl = gr?.file_url ?? gr?.fileUrl ?? gr?.url ?? null;
              const st = gr?.status ?? null;
              if (g.status === 200 && fileUrl) {
                const dl = await ozonApiRawFull(fileUrl, 'GET');
                if (dl.status === 200 && dl.buffer.length > 100) return sendPdf(dl.buffer);
              }
              if (st === 'failed') diagnostics.push('OZON: задание на этикетку завершилось со статусом failed');
            }
          } catch (e: any) {
            const msg = String(e.message || e).slice(0, 120);
            if (!diagnostics.some(d => d.startsWith(`${method} ${path}`))) diagnostics.push(`${method} ${path} -> ${msg}`);
          }
        }
      }
    } else {
      diagnostics.push('create не вернул task_id: ' + JSON.stringify(created).slice(0, 200));
    }

    // 2. Синхронная печать (старые кабинеты): прямой PDF
    for (const path of ['/v2/posting/fbs/package-label']) {
      try {
        const r1 = await ozonApiRawFull(path, 'POST', { posting_numbers: [pn] });
        diagnostics.push(`${path} -> ${r1.status} ${r1.text.slice(0, 120)}`);
        if (r1.status === 200 && r1.contentType.includes('application/pdf') && r1.buffer.length > 100) return sendPdf(r1.buffer);
      } catch (e: any) {
        diagnostics.push(`${path} -> ${String(e.message || e).slice(0, 120)}`);
      }
    }

    // 3. Понятная ошибка с диагностикой (task_id + ответы всех попыток)
    res.status(502).json({
      error: 'OZON не выдал этикетку. Этикетка доступна для отправлений «Собирается» / «Ожидает отгрузки» — соберите заказ и переведите его к отгрузке, затем повторите.'
        + (taskId ? ` Task ID: ${taskId}.` : '')
        + ' Попытки: ' + diagnostics.slice(0, 8).join(' | '),
    });
  } catch (e: any) {
    res.status(502).json({ error: e.message || 'Не удалось получить наклейку из OZON' });
  }
});

// v4 API возвращает «awaiting_deliver», канонический код статуса в проекте — awaiting_delivering
const normalizeOzonStatus = (s: string) => (s === 'awaiting_deliver' ? 'awaiting_delivering' : s);

// GET /api/ozon-plugin/postings — заказы из кабинета OZON за период + агрегированные резервы по новым заказам
// (только просмотр: на складской учёт не влияет)
router.get('/postings', authMiddleware, async (req, res) => {
  try {
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 30));
    const postings = await fetchOzonPostings(days);
    // статусы «новых» заказов — резерв ещё не списан со склада OZON
    const RESERVE_STATUSES = new Set(['awaiting_registration', 'awaiting_confirm', 'assembling', 'awaiting_packaging', 'awaiting_delivering']);
    const result = postings.map((p: any) => ({
      posting_number: p.posting_number,
      order_number: p.order_number ?? null,
      status: normalizeOzonStatus(p.status),
      substatus: p.substatus ?? null,
      created_at: p.created_at ?? p.in_process_at ?? null,
      shipment_date: p.shipment_date ?? null,
      products: (p.products || []).map((it: any) => ({
        offer_id: it.offer_id ?? '',
        name: it.name ?? '',
        quantity: Number(it.quantity) || 0,
        price: Number(it.price) || 0,
      })),
    }));
    // резервы: сумма по товарам из незавершённых заказов
    const reserves = new Map<string, { offer_id: string; name: string; quantity: number; postings: string[] }>();
    for (const p of result) {
      if (!RESERVE_STATUSES.has(p.status)) continue;
      for (const it of p.products) {
        if (!it.offer_id) continue;
        const row = reserves.get(it.offer_id) || { offer_id: it.offer_id, name: it.name, quantity: 0, postings: [] as string[] };
        row.quantity += it.quantity;
        if (!row.postings.includes(p.posting_number)) row.postings.push(p.posting_number);
        reserves.set(it.offer_id, row);
      }
    }
    // свежие заказы сверху (по дате создания/обработки, у части отправлений created_at пустой)
    result.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
    res.json({ postings: result, reserves: [...reserves.values()].sort((a, b) => b.quantity - a.quantity) });
  } catch (err: any) {
    console.error('[ozon-plugin] postings error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

// POST /api/ozon-plugin/sync — выгрузить товары с отметкой «OZON Seller» в маркетплейс
router.post('/sync', authMiddleware, async (req: AuthRequest, res) => {
  try {
    // Полная синхронизация по настройкам режимов: товары, цены и остатки — каждый блок в своём направлении
    const summary = await runOzonFullSync(req.user?.id);
    res.json(summary);
  } catch (err: any) {
    console.error('[ozon-plugin] sync error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

export default router;
