import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authMiddleware } from '../middleware/auth.js';
import { pinTenantContext } from '../lib/tenant.js';
import { createSubscriptionPaymentLink, checkPaymentStatusNow } from './tochka-acquiring.js';

// Личный кабинет и подписка «Доступ к онлайн сервисам» для портала welans.click.
// База пользователей — общая с welans.cc (главная организация), подписки — product_subscriptions
// с userId, баллы — contact_wallets/contact_transactions привязанного контакта (1 балл = 1 ₽).
const router = Router();
router.use(authMiddleware);

const PRODUCT_ARTICLE = '88733910';
const PRODUCT_NAME = 'Доступ к онлайн сервисам';

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

function addPaidPeriod(date: Date, period: string): Date {
  const d = new Date(date);
  if (period === 'year') d.setFullYear(d.getFullYear() + 1);
  else if (period === 'quarter') d.setMonth(d.getMonth() + 3);
  else d.setMonth(d.getMonth() + 1);
  return d;
}

let productCache: { at: number; product: any; prices: { month: number; year: number } } | null = null;

async function getProductAndPrices() {
  if (productCache && Date.now() - productCache.at < 60_000) return productCache;
  const product = await prisma.product.findFirst({
    where: { OR: [{ article: PRODUCT_ARTICLE }, { name: PRODUCT_NAME }, { id: 'cmy51rtfb14uocpzndv745689' }], isSubscription: true },
    include: { prices: { include: { priceType: true } } },
  });
  if (!product) throw new Error('Тариф «Доступ к онлайн сервисам» не найден в каталоге CRM');
  const rows: any[] = (product as any).prices || [];
  const findPrice = (key: 'month' | 'year') => {
    const hit = rows.find((p: any) => p.priceType?.name === key && Number(p.price) > 0)
      || rows.find((p: any) => {
        const lbl = String(p.priceType?.label || p.priceType?.name || '').toLowerCase();
        return (key === 'month' ? lbl.includes('месяц') : lbl.includes('год')) && Number(p.price) > 0;
      });
    return hit ? Number(hit.price) : 0;
  };
  const prices = { month: findPrice('month') || 150, year: findPrice('year') || 1500 };
  productCache = { at: Date.now(), product, prices };
  return productCache;
}

async function computeSubState(userId: string) {
  const { product, prices } = await getProductAndPrices();
  const rows = await prisma.productSubscription.findMany({
    where: { userId, productId: product.id },
    orderBy: { updatedAt: 'desc' },
  });
  const now = Date.now();
  const activeCandidates = rows
    .filter((s: any) => s.status === 'active')
    .map((s: any) => ({ s, until: s.endsAt ?? addPaidPeriod(s.updatedAt, s.period) }))
    .filter((x: any) => x.until.getTime() > now)
    .sort((a: any, b: any) => b.until.getTime() - a.until.getTime());

  if (activeCandidates.length) {
    const best = activeCandidates[0];
    return {
      active: true,
      status: 'active',
      activeUntil: best.until.toISOString(),
      subscriptionId: best.s.id,
      period: best.s.period,
      price: Number(best.s.price),
      prices,
    };
  }

  // Просрочена — только если раньше была оплаченная (active/expired) подписка этого тарифа.
  // Неоплаченные заявки pending_payment не показываем как «просрочена», чтобы не путать пользователя.
  const past = rows.find((s: any) => ['active', 'expired'].includes(s.status));
  if (past) {
    const until = past.endsAt ?? addPaidPeriod(past.updatedAt, past.period);
    return {
      active: false,
      status: 'expired',
      activeUntil: until ? until.toISOString() : null,
      subscriptionId: past.id,
      period: past.period,
      price: Number(past.price),
      prices,
    };
  }
  return { active: false, status: 'none', activeUntil: null, subscriptionId: null, period: 'month', price: prices.month, prices };
}

async function findUserContact(user: { id: string; email?: string | null }) {
  let contact = await prisma.contact.findFirst({ where: { userId: user.id } });
  if (!contact && user.email) {
    contact = await prisma.contact.findFirst({ where: { email: { equals: user.email, mode: 'insensitive' } } });
  }
  return contact;
}

async function ensureContactForUser(user: { id: string; name?: string | null; email?: string | null; phone?: string | null }) {
  let contact = await findUserContact(user);
  if (!contact) {
    contact = await prisma.contact.create({
      data: {
        name: user.name || user.email || 'Пользователь',
        email: user.email || null,
        emails: user.email ? [user.email] : [],
        phone: user.phone || null,
        phones: user.phone ? [user.phone] : [],
        userId: user.id,
      } as any,
    });
  } else if (!contact.userId) {
    await prisma.contact.update({ where: { id: contact.id }, data: { userId: user.id } }).catch(() => {});
  }
  return contact;
}

// Профиль + статус подписки + баланс и история баллов для личного кабинета.
router.get('/me', async (req: any, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { id: true, name: true, email: true, phone: true, avatar: true },
    });
    if (!user) return res.status(401).json({ error: 'Пользователь не найден' });
    const st = await computeSubState(user.id);
    const contact = await findUserContact(user);
    let balance = 0;
    let transactions: any[] = [];
    if (contact) {
      const w = await prisma.contactWallet.findUnique({ where: { contactId: contact.id } });
      balance = round2(w?.balance ?? 0);
      transactions = await prisma.walletTransaction.findMany({
        where: { contactId: contact.id },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { amount: true, reason: true, comment: true, createdAt: true },
      });
    }
    const ts = await prisma.tochkaAcquiringSettings.findFirst({ select: { isActive: true } });
    res.json({
      user,
      subscription: st,
      wallet: { balance, transactions },
      paymentEnabled: !!ts?.isActive,
    });
  } catch (err: any) {
    console.error('[portal/me]', err);
    res.status(500).json({ error: err.message });
  }
});

// Лёгкая проверка права на скачивание — вызывается порталом на сервере при отдаче файла.
router.get('/entitlement', async (req: any, res) => {
  try {
    const st = await computeSubState(req.user.id);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ userId: req.user.id, active: st.active, status: st.status, activeUntil: st.activeUntil });
  } catch (err: any) {
    console.error('[portal/entitlement]', err);
    res.status(500).json({ error: err.message });
  }
});

// Оплата / продление подписки: баллами — максимум до 50% стоимости периода,
// остаток оплачивается через Точка Банк (карта / СБП). Баллы списываются только после
// подтверждения оплаты банком (в markPaid по суффиксу -pc<копейки> в orderId).
router.post('/subscription/pay', async (req: any, res) => {
  try {
    const period = req.body?.period === 'year' ? 'year' : 'month';
    const { product, prices } = await getProductAndPrices();
    const price = round2(prices[period]);
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) return res.status(401).json({ error: 'Пользователь не найден' });
    const contact = await ensureContactForUser(user);
    const w = await prisma.contactWallet.findUnique({ where: { contactId: contact.id } });
    const balance = round2(w?.balance ?? 0);

    const maxPoints = Math.max(0, Math.min(balance, Math.floor(round2(price) * 0.5 * 100) / 100));
    const requested = Math.max(0, round2(Number(req.body?.usePoints) || 0));
    const pointsToSpend = Math.min(maxPoints, requested);
    const moneyAmount = round2(price - pointsToSpend);

    // Находим активную/просроченную запись подписки для продления или создаём неоплаченную заявку.
    let sub: any = await prisma.productSubscription.findFirst({
      where: { userId: user.id, productId: product.id, status: { in: ['active', 'expired'] } },
      orderBy: { updatedAt: 'desc' },
    });
    if (sub) {
      // Не меняем period/price у активной подписки до подтверждения оплаты банком:
      // новый период применится в markPaid. Обновляем только привязку контакта.
      sub = await prisma.productSubscription.update({
        where: { id: sub.id },
        data: sub.status === 'pending_payment' ? { contactId: contact.id, period, price } : { contactId: contact.id },
      });
      // Старые неоплаченные черновики больше не нужны — помечаем отменёнными.
      await prisma.productSubscription.updateMany({
        where: { userId: user.id, productId: product.id, status: 'pending_payment' },
        data: { status: 'cancelled' },
      });
    } else {
      await prisma.productSubscription.updateMany({
        where: { userId: user.id, productId: product.id, status: 'pending_payment' },
        data: { status: 'cancelled' },
      });
      for (let attempt = 0; attempt < 3; attempt++) {
        const last = await prisma.productSubscription.findFirst({ orderBy: { number: 'desc' }, select: { number: true } });
        const number = (last?.number ?? 0) + 1;
        try {
          sub = await prisma.productSubscription.create({
            data: {
              number, productId: product.id, contactId: contact.id, userId: user.id,
              price, period, status: 'pending_payment', endsAt: null,
            },
          });
          break;
        } catch (e: any) {
          if (attempt === 2) throw e;
        }
      }
    }

    if (moneyAmount <= 0) {
      // Полная оплата баллами (на случай нулевой цены периода): списание и активация атомарно.
      await prisma.$transaction(async (tx: any) => {
        const freshSub = await tx.productSubscription.findUnique({ where: { id: sub.id } });
        const base = freshSub.endsAt && freshSub.endsAt > new Date() ? freshSub.endsAt : new Date();
        if (pointsToSpend > 0) {
          const upd = await tx.contactWallet.updateMany({
            where: { contactId: contact.id, balance: { gte: pointsToSpend } },
            data: { balance: { decrement: pointsToSpend } },
          });
          if (!upd.count) throw new Error('Недостаточно баллов на кошельке');
          await tx.walletTransaction.create({
            data: { contactId: contact.id, amount: -pointsToSpend, reason: 'spend', comment: `Оплата подписки «${product.name}» баллами` },
          });
        }
        await tx.productSubscription.update({
          where: { id: sub.id },
          data: { status: 'active', endsAt: addPaidPeriod(base, period), price, period },
        });
      });
      return res.json({ ok: true, paidByPointsOnly: true, moneyAmount: 0, pointsToSpend, subscription: await computeSubState(user.id) });
    }

    const link: any = await createSubscriptionPaymentLink(sub.id, moneyAmount, pointsToSpend, period);
    if (link?.error || !link?.paymentUrl) {
      return res.status(400).json({ error: link?.error || 'Не удалось создать ссылку на оплату' });
    }
    res.json({
      ok: true, paymentUrl: link.paymentUrl, orderId: link.orderId,
      moneyAmount, pointsToSpend, price, period,
      subscription: await computeSubState(user.id),
    });
  } catch (err: any) {
    console.error('[portal/subscription/pay]', err);
    res.status(500).json({ error: err.message });
  }
});

// Активная проверка статуса платежа для опроса из кабинета/модалки (сверяет с API банка).
router.post('/subscription/check', async (req: any, res) => {
  try {
    const orderId = String(req.body?.orderId || '');
    if (!orderId) return res.status(400).json({ error: 'orderId обязателен' });
    const payment = await prisma.tochkaAcquiringPayment.findUnique({
      where: { orderId },
      include: { subscription: { select: { userId: true } } },
    });
    if (!payment || payment.subscription?.userId !== req.user.id) {
      return res.status(404).json({ error: 'Платёж не найден' });
    }
    const st = await checkPaymentStatusNow(orderId);
    res.json({ status: st.status, subscription: await computeSubState(req.user.id) });
  } catch (err: any) {
    console.error('[portal/subscription/check]', err);
    res.status(500).json({ error: err.message });
  }
});

pinTenantContext(router);

export default router;
