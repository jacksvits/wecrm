import { Router, Response } from 'express';
import { prisma } from '../lib/prisma.js';
import { platformPrisma, invalidateTenantCache, tenantKey } from '../lib/tenant.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { loadTokens, refreshTokens, tochkaRequest } from './tochka.js';
import { getSalePrefix, formatSaleNumber } from '../lib/number-prefixes.js';

const router = Router();

// === Плагин «Эквайринг от Точки» (uapi) ===
// Создание платёжной ссылки: POST /uapi/acquiring/v1.0/payments?customerCode={cc}
//   тело: {"Data":{"customerCode":cc,"merchantId":mid,"amount":"1.00","purpose":"...","paymentMode":["card","sbp"],"paymentLinkId":"wecrm-sale-<номер>"}}
//   ответ: {"Data":{"paymentLink":"https://...","operationId":"..."}}
// Подтверждение оплаты — опрос статуса: GET /uapi/acquiring/v1.0/payments/{operationId}?customerCode={cc}
//   status: CREATED (новый) -> APPROVED (оплачен, для СБП всегда APPROVED)
// Webhook acquiringInternetPayment (если банк примет регистрацию) — мгновенное подтверждение,
//   тело JWT, payload: paymentLinkId, amount (рубли), status (APPROVED), paymentType (card|sbp).
// Авторизация — OAuth «Точка Банк» (общие токены), требуется scope acquiring.

const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || 'https://welans.cc';
const WEBHOOK_PATH = '/api/tochka-acquiring/webhook';

// customerCode кешируем на сессию: получаем через Get Customers List (первый Business-клиент)
const customerCodeCache = new Map<string, string>();
// merchantId кешируем: из Get Retailers выбираем точку с режимом card (приоритет — домен PUBLIC_BASE_URL)
const merchantIdCache = new Map<string, string>();

async function getCustomerCode(): Promise<string | null> {
  const key = tenantKey();
  if (customerCodeCache.has(key)) return customerCodeCache.get(key)!;
  const { response } = await withAuthRetry((h) => tochkaRequest('/open-banking/v1.0/customers', { headers: h }));
  if (response.status !== 200) return null;
  const list = response.body?.Data?.Customer || [];
  const business = list.find((c: any) => c.customerType === 'Business') || list[0];
  const value = business?.customerCode ? String(business.customerCode) : null;
  if (value) customerCodeCache.set(key, value);
  return value;
}

async function getMerchantId(customerCode: string): Promise<string | null> {
  const key = tenantKey();
  if (merchantIdCache.has(key)) return merchantIdCache.get(key)!;
  const { response } = await withAuthRetry((h) => tochkaRequest(`/acquiring/v1.0/retailers?customerCode=${customerCode}`, { headers: h }));
  if (response.status !== 200) return null;
  const list = response.body?.Data?.Retailer || response.body?.Data?.Operation || [];
  const host = PUBLIC_BASE_URL.replace(/^https?:\/\//, '');
  const pick =
    list.find((r: any) => Array.isArray(r.paymentModes) && r.paymentModes.includes('card') && String(r.url || '').includes(host)) ||
    list.find((r: any) => Array.isArray(r.paymentModes) && r.paymentModes.includes('card')) ||
    list[0];
  const value = pick?.merchantId ? String(pick.merchantId) : null;
  if (value) merchantIdCache.set(key, value);
  return value;
}

// Обёртка с авто-refresh токена при 401/403 (как в tochka.ts)
async function withAuthRetry(
  call: (headers: Record<string, string>) => Promise<{ status: number; body: any; text: string }>,
): Promise<{ response: { status: number; body: any; text: string }; refreshed: boolean }> {
  const tokens = loadTokens();
  if (!tokens?.access_token) return { response: { status: 0, body: null, text: 'no token' }, refreshed: false };
  let response = await call({ Authorization: `Bearer ${loadTokens()?.access_token || ''}` });
  if ((response.status === 401 || response.status === 403) && await refreshTokens()) {
    response = await call({ Authorization: `Bearer ${loadTokens()?.access_token || ''}` });
    return { response, refreshed: true };
  }
  return { response, refreshed: false };
}

async function getSettings() {
  return prisma.tochkaAcquiringSettings.findUnique({ where: { id: 1 } });
}

// Дата окончания оплаченного периода + один период (month/quarter/year)
// — так же, как в routes/subscriptions.ts
function addPaidPeriod(date: Date, period: string): Date {
  const d = new Date(date);
  if (period === 'year') d.setFullYear(d.getFullYear() + 1);
  else if (period === 'quarter') d.setMonth(d.getMonth() + 3);
  else d.setMonth(d.getMonth() + 1);
  return d;
}

// Активность плагина для /api/integrations/status
export async function isTochkaAcquiringActive(): Promise<boolean> {
  const s = await getSettings();
  return !!s?.isActive;
}

// Отметить платёж оплаченным; заодно — продажу, продление подписки и списание баллов.
// Атомарно и идемпотентно: повторный webhook или параллельный опрос статуса не продлит
// подписку и не спишет баллы дважды. В orderId может быть закодирован период и баллы:
// ...-(year|month)(-pc<копейки>) — период продления и часть, оплаченная баллами (<=50%).
async function markPaid(
  payment: { id: string; orderId?: string | null; saleId: string | null; subscriptionId: string | null; paymentId: string | null },
  operationId?: string | null,
): Promise<boolean> {
  return prisma.$transaction(async (tx: any) => {
    const upd = await tx.tochkaAcquiringPayment.updateMany({
      where: { id: payment.id, status: { not: 'paid' } },
      data: { status: 'paid', paymentId: payment.paymentId || (operationId ? String(operationId) : null), paidAt: new Date() },
    });
    if (!upd.count) return false; // уже применён другим запросом/webhook

    if (payment.saleId) {
      await tx.sale.updateMany({
        where: { id: payment.saleId },
        data: { status: 'paid', paymentMethod: 'tochka', paidAt: new Date() },
      });
    }

    if (payment.subscriptionId) {
      const sub = await tx.productSubscription.findUnique({ where: { id: payment.subscriptionId } });
      if (sub) {
        const oid = String(payment.orderId || '');
        const perMatch = /-(year|month)(?:-pc\d+)?$/.exec(oid);
        const period = perMatch ? perMatch[1] : (sub.period || 'month');
        const pcMatch = /-pc(\d+)$/.exec(oid);
        const pointsPlanned = pcMatch ? Math.round(Number(pcMatch[1]) || 0) / 100 : 0;

        const base = sub.endsAt && sub.endsAt > new Date() ? sub.endsAt : new Date();
        await tx.productSubscription.update({
          where: { id: sub.id },
          data: { status: 'active', endsAt: addPaidPeriod(base, period), period },
        });

        if (pointsPlanned > 0) {
          let contactId = sub.contactId || null;
          if (!contactId && sub.userId) {
            const c = await tx.contact.findFirst({ where: { userId: sub.userId } });
            contactId = c?.id || null;
          }
          if (contactId) {
            await tx.contactWallet.upsert({
              where: { contactId },
              create: { contactId, balance: 0 },
              update: {},
            });
            const w = await tx.contactWallet.findUnique({ where: { contactId } });
            const balance = Number(w?.balance || 0);
            const deduct = Math.min(balance, pointsPlanned);
            const roundDeduct = Math.round(deduct * 100) / 100;
            if (roundDeduct > 0) {
              const dw = await tx.contactWallet.updateMany({
                where: { contactId, balance: { gte: roundDeduct } },
                data: { balance: { decrement: roundDeduct } },
              });
              if (dw.count) {
                await tx.walletTransaction.create({
                  data: {
                    contactId,
                    amount: -roundDeduct,
                    reason: 'spend',
                    comment: 'Оплата подписки «Доступ к онлайн сервисам» (баллы при оплате картой/СБП)',
                  },
                });
              }
            }
          }
        }
      }
    }
    return true;
  });
}

// Платёжная ссылка для подписки с частичной оплатой баллами (заказ в БД + заказ в Точка Банке).
// Баллы в orderId только фиксируют намерение и списываются в markPaid после подтверждения банком.
export async function createSubscriptionPaymentLink(
  subscriptionId: string,
  amountRub: number,
  pointsRub: number,
  periodOverride?: string,
): Promise<{ paymentUrl: string; orderId: string } | { error: string }> {
  const s = await getSettings();
  if (!s?.isActive) return { error: 'Эквайринг от Точки не активирован' };
  if (!loadTokens()?.access_token) return { error: 'Точка Банк не подключена (OAuth)' };

  const sub = await prisma.productSubscription.findUnique({
    where: { id: subscriptionId },
    include: { product: { select: { name: true } }, contact: { select: { name: true } }, user: { select: { name: true } } },
  });
  if (!sub) return { error: 'Подписка не найдена' };
  const amount = Math.round(Number(amountRub) * 100) / 100;
  if (!(amount > 0)) return { error: 'Сумма оплаты должна быть больше нуля' };

  const cc = await getCustomerCode();
  if (!cc) return { error: 'Не удалось получить customerCode (проверьте подключение Точки)' };
  const merchantId = await getMerchantId(cc);
  if (!merchantId) return { error: 'Не удалось получить merchantId (нет торговых точек в Точке)' };

  const period = periodOverride === 'year' ? 'year' : periodOverride === 'month' ? 'month' : (sub.period === 'year' ? 'year' : 'month');
  const pointsCents = Math.max(0, Math.round(Number(pointsRub || 0) * 100));
  const suffix = `-${period}${pointsCents > 0 ? `-pc${pointsCents}` : ''}`;
  const orderId = `SUB-${String(sub.number).padStart(9, '0')}-${Date.now().toString(36).slice(-6)}${suffix}`;
  const customerName = sub.user?.name || sub.contact?.name || '';
  const periodLbl = period === 'year' ? 'год' : 'месяц';
  const purpose = `Подписка «${sub.product.name}» (${periodLbl})${pointsCents > 0 ? `, баллами ${(pointsCents / 100).toFixed(2)} руб.` : ''}${customerName ? ` (${customerName})` : ''}`.slice(0, 140);

  const body = {
    Data: {
      customerCode: cc,
      merchantId,
      amount: amount.toFixed(2),
      purpose,
      paymentMode: ['card', 'sbp'],
      paymentLinkId: orderId,
    },
  };
  const { response } = await withAuthRetry((h) =>
    tochkaRequest(`/acquiring/v1.0/payments?customerCode=${cc}`, { method: 'POST', headers: h, body: JSON.stringify(body) }),
  );
  const data = response.body;
  if (response.status !== 200 && response.status !== 201) {
    console.error('[tochka-acquiring] subscription pay-link error:', response.status, JSON.stringify(data).slice(0, 300));
    return { error: data?.message || 'Банк отклонил создание платежа' };
  }
  const op = data?.Data || {};
  const paymentUrl: string | null = op.paymentLink || op.PaymentLink || null;
  const operationId: string | null = op.operationId || op.OperationId || null;
  if (!paymentUrl) return { error: 'Банк не вернул ссылку на оплату' };

  await prisma.tochkaAcquiringPayment.create({
    data: {
      saleId: null, subscriptionId, orderId,
      paymentId: operationId ? String(operationId) : null,
      amount: Math.round(amount * 100), method: 'link', status: 'created', paymentUrl,
    },
  });
  return { paymentUrl, orderId };
}

// Сверка статуса платежа с API банка и применение оплаты (общий код для /status и кабинета портала).
export async function checkPaymentStatusNow(orderId: string): Promise<{ status: string; paidAt: Date | null }> {
  const payment = await prisma.tochkaAcquiringPayment.findUnique({ where: { orderId } });
  if (!payment) throw new Error('Платёж не найден');
  if (payment.status !== 'paid' && payment.paymentId && loadTokens()?.access_token) {
    const op = await getVerifiedBankOperation(payment);
    const status = String(op?.status || op?.Status || '');
    if (status === 'APPROVED' || status === 'PAID') {
      await markPaid(payment, payment.paymentId);
      return { status: 'paid', paidAt: new Date() };
    }
    if (['REJECTED', 'CANCELLED', 'EXPIRED'].includes(status)) {
      await prisma.tochkaAcquiringPayment.updateMany({
        where: { id: payment.id, status: { not: 'paid' } },
        data: { status: 'failed' },
      });
      return { status: 'failed', paidAt: null };
    }
  }
  return { status: payment.status, paidAt: payment.paidAt };
}

// POST /uapi/webhook/v1.0/{customerCode} — регистрация webhook acquiringInternetPayment (идемпотентно)
async function registerWebhook(): Promise<{ ok: boolean; detail?: string }> {
  const cc = await getCustomerCode();
  if (!cc) return { ok: false, detail: 'customerCode не получен' };
  const { response } = await withAuthRetry((h) =>
    tochkaRequest(`/webhook/v1.0/${cc}`, {
      method: 'POST',
      headers: h,
      body: JSON.stringify({ url: `${PUBLIC_BASE_URL}${WEBHOOK_PATH}`, webhooks_list: ['acquiringInternetPayment'] }),
    }),
  );
  if (response.status === 200 || response.status === 201 || response.status === 409) return { ok: true };
  return { ok: false, detail: `${response.status} ${JSON.stringify(response.body).slice(0, 200)}` };
}

// GET /api/tochka-acquiring — состояние плагина и последние платежи
router.get('/', authMiddleware, async (_req, res) => {
  try {
    const s = await getSettings();
    const connected = !!loadTokens()?.access_token;
    let cc: string | null = null;
    let webhook: { ok: boolean; detail?: string } | null = null;
    if (connected) {
      cc = await getCustomerCode();
      webhook = await registerWebhook(); // идемпотентная регистрация при каждом открытии настроек
    }
    const payments = await prisma.tochkaAcquiringPayment.findMany({
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { sale: { select: { number: true, total: true } } },
    });
    res.json({
      isActive: !!s?.isActive,
      connected,
      customerCode: cc,
      webhookOk: webhook ? webhook.ok && !webhook.detail?.includes('Forbidden') : null,
      webhookUrl: `${PUBLIC_BASE_URL}${WEBHOOK_PATH}`,
      payments: payments.map((p) => ({
        id: p.id,
        orderId: p.orderId,
        paymentId: p.paymentId,
        amount: p.amount,
        method: p.method,
        status: p.status,
        saleNumber: p.sale?.number,
        paidAt: p.paidAt,
        createdAt: p.createdAt,
      })),
    });
  } catch (err: any) {
    console.error('[tochka-acquiring] GET error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/tochka-acquiring — включение/выключение плагина (только админ)
router.post('/', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Только администратор' });
    const { isActive } = req.body || {};
    const nextIsActive = typeof isActive === 'boolean' ? isActive : !!(await getSettings())?.isActive;
    const s = await prisma.tochkaAcquiringSettings.upsert({
      where: { id: 1 },
      create: { id: 1, isActive: nextIsActive },
      update: { isActive: nextIsActive },
    });
    res.json({ isActive: s.isActive });
  } catch (err: any) {
    console.error('[tochka-acquiring] POST error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/tochka-acquiring/pay — создать платёжную ссылку по продаже (карта + СБП выбор на странице банка)
async function createSalePaymentLink(saleId: string, res: Response): Promise<any> {
  try {
    const s = await getSettings();
    if (!s?.isActive) return res.status(400).json({ error: 'Эквайринг от Точки не активирован' });
    if (!loadTokens()?.access_token) return res.status(400).json({ error: 'Точка Банк не подключена (OAuth)' });

    const sale = await prisma.sale.findUnique({ where: { id: saleId }, include: { contact: true } });
    if (!sale) return res.status(404).json({ error: 'Продажа не найдена' });
    if (sale.status === 'paid') return res.status(400).json({ error: 'Заказ уже оплачен' });

    const amount = Number(sale.total);
    if (!(amount > 0)) return res.status(400).json({ error: 'Сумма заказа должна быть больше нуля' });

    const cc = await getCustomerCode();
    if (!cc) return res.status(400).json({ error: 'Не удалось получить customerCode (проверьте подключение Точки)' });
    const merchantId = await getMerchantId(cc);
    if (!merchantId) return res.status(400).json({ error: 'Не удалось получить merchantId (нет торговых точек в Точке)' });

    // Один платёж на заказ: повторное нажатие возвращает существующую ссылку (свежую)
    // Номер заказа для банка: WE- + номер продажи с ведущими нулями (9 цифр), виден клиенту на странице оплаты
    // Номер заказа для банка: префикс заказов (настройка Каталога, по умолчанию WE-) + 9 цифр
    const salePrefix = await getSalePrefix();
    const orderId = formatSaleNumber(salePrefix, sale.number);
    const existing = await prisma.tochkaAcquiringPayment.findUnique({ where: { orderId } });
    if (existing?.status === 'paid') return res.status(400).json({ error: 'Заказ уже оплачен' });
    if (existing?.paymentUrl && existing.createdAt.getTime() > Date.now() - 24 * 3600 * 1000) {
      return res.json({ orderId, paymentUrl: existing.paymentUrl, paymentId: existing.paymentId, amount: existing.amount });
    }

    const purpose = `Оплата заказа №${formatSaleNumber(salePrefix, sale.number)}${sale.contact ? ` (${sale.contact.name})` : ''}`.slice(0, 140);
    // Создание платёжной ссылки; при конфликте paymentLinkId («заказ существует» в банке)
    // пересоздаём с уникальным суффиксом — ссылки одноразовые на стороне банка
    let paymentLinkId = orderId;
    let data: any = null;
    let response: { status: number; body: any; text: string } = { status: 0, body: null, text: '' };
    for (let attempt = 0; attempt < 2; attempt++) {
      const body = {
        Data: {
          customerCode: cc,
          merchantId,
          amount: amount.toFixed(2),
          purpose,
          paymentMode: ['card', 'sbp'],
          paymentLinkId,
        },
      };
      const r = await withAuthRetry((h) =>
        tochkaRequest(`/acquiring/v1.0/payments?customerCode=${cc}`, { method: 'POST', headers: h, body: JSON.stringify(body) }),
      );
      response = r.response;
      data = response.body;
      const conflict =
        (response.status === 400 || response.status === 409 || response.status === 424) &&
        JSON.stringify(data?.Errors || '').includes('существует');
      if (!conflict || attempt === 1) break;
      paymentLinkId = `${orderId}-${Date.now().toString(36)}`;
    }
    if (response.status !== 200 && response.status !== 201) {
      console.error('[tochka-acquiring] payments error:', response.status, JSON.stringify(data).slice(0, 300));
      return res.status(400).json({ error: data?.message || 'Банк отклонил создание платежа', details: data?.Errors });
    }
    const op = data?.Data || {};
    const paymentUrl = op.paymentLink || op.PaymentLink || null;
    const operationId = op.operationId || op.OperationId || null;
    if (!paymentUrl) {
      console.error('[tochka-acquiring] нет paymentLink в ответе:', JSON.stringify(data).slice(0, 300));
      return res.status(502).json({ error: 'Банк не вернул ссылку на оплату' });
    }

    const payment = await prisma.tochkaAcquiringPayment.upsert({
      where: { orderId },
      create: {
        saleId: sale.id, orderId, paymentId: operationId ? String(operationId) : null,
        amount: Math.round(amount * 100), method: 'link', status: 'created', paymentUrl,
      },
      update: {
        paymentId: operationId ? String(operationId) : null,
        amount: Math.round(amount * 100), method: 'link', paymentUrl, status: 'created', paidAt: null,
      },
    });
    await prisma.sale.update({
      where: { id: sale.id },
      data: { paymentMethod: 'tochka', paymentId: operationId ? String(operationId) : null },
    });

    res.json({ orderId, paymentUrl, paymentId: payment.paymentId, amount: payment.amount });
  } catch (err: any) {
    console.error('[tochka-acquiring] pay error:', err.message);
    res.status(500).json({ error: err.message });
  }
}

router.post('/pay', authMiddleware, async (req: AuthRequest, res) => {
  await createSalePaymentLink(String(req.body?.saleId || ''), res);
});

// Публичная оплата свежего заказа витрины гостем без входа в CRM:
// доступна только для заказа, созданного не более 2 часов назад (id заказа — неугадываемый cuid),
// возвращает ту же платёжную ссылку банка (повторный вызов не плодит дубли).
router.post('/pay-vitrine-public', async (req, res) => {
  try {
    const saleId = String(req.body?.saleId || '');
    if (!saleId) { res.status(400).json({ error: 'Не указан заказ' }); return; }
    const sale = await prisma.sale.findUnique({ where: { id: saleId } });
    if (!sale) { res.status(404).json({ error: 'Заказ не найден' }); return; }
    if (Date.now() - new Date(sale.createdAt).getTime() > 2 * 3600 * 1000) {
      res.status(403).json({ error: 'Ссылка на оплату этого заказа устарела — войдите в аккаунт для оплаты из списка заказов' });
      return;
    }
    await createSalePaymentLink(saleId, res);
  } catch (err: any) {
    console.error('[tochka-acquiring] pay-vitrine-public error:', err.message);
    res.status(500).json({ error: err.message || 'Ошибка создания платежа' });
  }
});

// POST /api/tochka-acquiring/pay-subscription — платёжная ссылка для продления подписки.
// Оплата проходит на странице банка; после подтверждения срок подписки продлевается
// на один период тарифа (см. markPaid).
router.post('/pay-subscription', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const s = await getSettings();
    if (!s?.isActive) return res.status(400).json({ error: 'Эквайринг от Точки не активирован' });
    if (!loadTokens()?.access_token) return res.status(400).json({ error: 'Точка Банк не подключена (OAuth)' });

    const { subscriptionId } = req.body || {};
    const sub = await prisma.productSubscription.findUnique({
      where: { id: subscriptionId },
      include: { product: { select: { name: true } }, contact: { select: { name: true } }, user: { select: { name: true } } },
    });
    if (!sub) return res.status(404).json({ error: 'Подписка не найдена' });
    const isPrivileged = ['admin', 'manager'].includes(req.user?.role || '');
    if (!isPrivileged && sub.userId !== req.user?.id) {
      return res.status(403).json({ error: 'Нет доступа к этой подписке' });
    }
    if (!['active', 'expired'].includes(sub.status)) {
      return res.status(400).json({ error: 'Оплатить продление можно только активную или закончившуюся подписку' });
    }

    const amount = Number(sub.price);
    if (!(amount > 0)) return res.status(400).json({ error: 'Сумма подписки должна быть больше нуля' });

    const cc = await getCustomerCode();
    if (!cc) return res.status(400).json({ error: 'Не удалось получить customerCode (проверьте подключение Точки)' });
    const merchantId = await getMerchantId(cc);
    if (!merchantId) return res.status(400).json({ error: 'Не удалось получить merchantId (нет торговых точек в Точке)' });

    // Номер заказа для банка: SUB-<номер подписки>-<суффикс> (продлений может быть много)
    const orderId = `SUB-${String(sub.number).padStart(9, '0')}-${Date.now().toString(36)}`;
    const customerName = sub.user?.name || sub.contact?.name || '';
    const periodLbl = { month: 'месяц', quarter: 'квартал', year: 'год' }[sub.period] || sub.period;
    const purpose = `Продление подписки №${sub.number} (${sub.product.name}, ${periodLbl})${customerName ? ` (${customerName})` : ''}`.slice(0, 140);

    const body = {
      Data: {
        customerCode: cc,
        merchantId,
        amount: amount.toFixed(2),
        purpose,
        paymentMode: ['card', 'sbp'],
        paymentLinkId: orderId,
      },
    };
    const { response } = await withAuthRetry((h) =>
      tochkaRequest(`/acquiring/v1.0/payments?customerCode=${cc}`, { method: 'POST', headers: h, body: JSON.stringify(body) }),
    );
    const data = response.body;
    if (response.status !== 200 && response.status !== 201) {
      console.error('[tochka-acquiring] payments(subscription) error:', response.status, JSON.stringify(data).slice(0, 300));
      return res.status(400).json({ error: data?.message || 'Банк отклонил создание платежа', details: data?.Errors });
    }
    const op = data?.Data || {};
    const paymentUrl = op.paymentLink || op.PaymentLink || null;
    const operationId = op.operationId || op.OperationId || null;
    if (!paymentUrl) {
      console.error('[tochka-acquiring] нет paymentLink в ответе:', JSON.stringify(data).slice(0, 300));
      return res.status(502).json({ error: 'Банк не вернул ссылку на оплату' });
    }

    const payment = await prisma.tochkaAcquiringPayment.create({
      data: {
        saleId: null,
        subscriptionId: sub.id,
        orderId,
        paymentId: operationId ? String(operationId) : null,
        amount: Math.round(amount * 100),
        method: 'link',
        status: 'created',
        paymentUrl,
      },
    });

    res.json({ orderId, paymentUrl, paymentId: payment.paymentId, amount: payment.amount });
  } catch (err: any) {
    console.error('[tochka-acquiring] pay-subscription error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Webhook — только сигнал для проверки. Оплаченным платёж считается исключительно
// после авторизованного запроса к API банка по сохранённому operationId.
async function getVerifiedBankOperation(payment: { orderId: string; paymentId: string | null; amount: number }) {
  if (!payment.paymentId || !loadTokens()?.access_token) return null;
  const cc = await getCustomerCode();
  if (!cc) return null;
  const { response } = await withAuthRetry((h) =>
    tochkaRequest(`/acquiring/v1.0/payments/${encodeURIComponent(payment.paymentId!)}?customerCode=${cc}`, { headers: h }),
  );
  if (response.status !== 200) return null;
  const op = response.body?.Data?.Operation?.[0] || response.body?.Data || {};
  const bankOrderId = String(op.paymentLinkId || op.PaymentLinkId || '');
  if (bankOrderId && bankOrderId !== payment.orderId) return null;
  const rawAmount = op.amount ?? op.Amount;
  if (rawAmount !== undefined && rawAmount !== null && rawAmount !== '' && Math.round(Number(rawAmount) * 100) !== payment.amount) return null;
  return op;
}

// POST /api/tochka-acquiring/webhook — уведомление acquiringInternetPayment от банка.
// Без пользовательской авторизации: JWT лишь запускает авторизованную сверку с API банка.
/**
 * Платёжная ссылка для оплаты подписки организации (tenant'а).
 * orderId кодирует slug: TENANT-<slug>-<suffix> — webhook по нему активирует организацию.
 */
export async function createTenantPaymentLink(
  slug: string,
  tenantName: string,
  planName: string,
  amountKopecks: number,
): Promise<{ paymentUrl: string; orderId: string } | { error: string }> {
  const settings = await prisma.tochkaAcquiringSettings.findFirst();
  if (!settings || !settings.isActive) return { error: 'Эквайринг Точки не настроен' };
  if (!amountKopecks || amountKopecks <= 0) return { error: 'Не задана сумма подписки' };
  const customerCode = await getCustomerCode();
  if (!customerCode) return { error: 'Не удалось определить код клиента Точки' };
  const merchantId = await getMerchantId(customerCode);
  if (!merchantId) return { error: 'Не удалось определить мерчанта Точки' };
  const orderId = `TENANT-${slug}-${Date.now().toString(36)}`;
  const purpose = `Подписка CRM «${planName}» — ${tenantName} (${slug})`;
  const body = {
    Data: {
      customerCode,
      merchantId,
      amount: (amountKopecks / 100).toFixed(2),
      purpose,
      paymentMode: ['card', 'sbp'],
      paymentLinkId: orderId,
    },
  };
  try {
    const { response } = await withAuthRetry((h) =>
      tochkaRequest(`/acquiring/v1.0/payments?customerCode=${customerCode}`, { method: 'POST', headers: h, body: JSON.stringify(body) }),
    );
    const data = response.body;
    if (response.status !== 200 && response.status !== 201) {
      console.error('[tochka-acquiring] tenant pay-link error:', response.status, JSON.stringify(data).slice(0, 300));
      return { error: (data as any)?.message || 'Банк отклонил создание платежа' };
    }
    const op = (data as any)?.Data || {};
    const paymentUrl: string | null = op.paymentLink || op.PaymentLink || null;
    const operationId: string | null = op.operationId || op.OperationId || null;
    if (!paymentUrl) return { error: 'Банк не вернул ссылку на оплату' };
    await prisma.tochkaAcquiringPayment.create({
      data: { saleId: null, subscriptionId: null, orderId, paymentId: operationId ? String(operationId) : null, amount: amountKopecks, method: 'link', status: 'created', paymentUrl },
    });
    return { paymentUrl, orderId };
  } catch (e: any) {
    console.error('[tochka-acquiring] tenant pay-link error:', e.message);
    return { error: 'Ошибка создания платёжной ссылки' };
  }
}
router.post('/webhook', async (req, res) => {
  try {
    // JWT здесь лишь транспорт уведомления: его payload не является доказательством оплаты.
    const jwt = typeof req.body === 'string' ? req.body : (req.body?.jwt || req.body?.token || '');
    if (!jwt || typeof jwt !== 'string' || jwt.split('.').length !== 3) return res.status(400).send('invalid jwt');
    let payload: any;
    try { payload = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()); }
    catch { return res.status(400).send('invalid jwt payload'); }
    const orderId = String(payload.paymentLinkId || '');
    if (!orderId) return res.send('ok');
    const payment = await prisma.tochkaAcquiringPayment.findUnique({ where: { orderId } });
    if (!payment || payment.status === 'paid') return res.send('ok');

    const op = await getVerifiedBankOperation(payment);
    if (!op) return res.send('ok'); // банк повторит уведомление; клиентский polling также проверит статус
    const bankStatus = String(op.status || op.Status || '');
    if (['APPROVED', 'PAID'].includes(bankStatus)) {
      const applied = await markPaid(payment, payment.paymentId);
      if (applied && payment.orderId.startsWith('TENANT-')) {
        const slug = payment.orderId.slice('TENANT-'.length, payment.orderId.lastIndexOf('-'));
        try {
          const t = await (platformPrisma as any).tenant.findUnique({ where: { slug } });
          if (t) {
            const base = t.paidUntil && new Date(t.paidUntil) > new Date() ? new Date(t.paidUntil) : new Date();
            const paidUntil = new Date(base.getTime() + 30 * 24 * 60 * 60 * 1000);
            await (platformPrisma as any).tenant.update({ where: { id: t.id }, data: { status: 'active', activatedAt: new Date(), paidUntil } });
            invalidateTenantCache(t.slug);
            const admins = await platformPrisma.user.findMany({ where: { role: { name: 'admin' } }, select: { id: true } });
            for (const a of admins) {
              await platformPrisma.notification.create({ data: { userId: a.id, title: 'Подписка оплачена', body: `«${t.name}» (${slug}) — доступ активирован до ${paidUntil.toLocaleDateString('ru-RU')}`, type: 'system' } });
            }
          }
        } catch (e: any) { console.error('[tochka-acquiring] tenant activation:', e.message); }
      }
      console.log('[tochka-acquiring] оплата подтверждена API банка:', orderId);
    } else if (['REJECTED', 'CANCELLED', 'EXPIRED'].includes(bankStatus)) {
      await prisma.tochkaAcquiringPayment.updateMany({ where: { id: payment.id, status: { not: 'paid' } }, data: { status: 'failed' } });
    }
    res.send('ok');
  } catch (err: any) {
    console.error('[tochka-acquiring] webhook error:', err.message);
    res.status(500).send('error');
  }
});

// GET /api/tochka-acquiring/status/:orderId — статус платежа.
// Если в БД ещё не «paid» — спрашиваем статус у банка (опрос платёжной ссылки).
router.get('/status/:orderId', authMiddleware, async (req, res) => {
  try {
    const payment = await prisma.tochkaAcquiringPayment.findUnique({ where: { orderId: req.params.orderId } });
    if (!payment) return res.status(404).json({ error: 'Платёж не найден' });

    const st = await checkPaymentStatusNow(payment.orderId);
    res.json(st);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
