// Реферальная программа платформы (welans.cc).
// Баллы начисляются на тот же кошелёк, что и VK-бонус (contact_wallets + wallet_transactions).
// Все операции строго идемпотентны: транзакционный advisory-lock + проверка дубля операции.
import { platformPrisma } from './tenant.js';

export const REF_BONUS_REFERRER = 25;   // пригласившему за регистрацию по ссылке
export const REF_BONUS_REFERRED = 25;   // вновь зарегистрированному по ссылке
export const REF_PURCHASE_PERCENT = 5;  // % с оплаченных покупок реферала через витрину
// claim допустим только для свежих аккаунтов (атрибуция = регистрация по ссылке)
const REF_CLAIM_WINDOW_MS = 30 * 60 * 1000;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateReferralCode(): string {
  let code = '';
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return code;
}

// Контакт кошелька привязывается к userId (как в grantNewVkUserBonus)
async function ensureContact(tx: any, userId: string) {
  let contact = await tx.contact.findFirst({ where: { userId } });
  if (!contact) {
    const u = await tx.user.findUnique({ where: { id: userId } });
    if (!u) return null;
    contact = await tx.contact.create({
      data: { name: u.name || u.email || 'Пользователь', email: u.email || null, emails: u.email ? [u.email] : [], userId: u.id } as any,
    });
  }
  return contact;
}

async function creditBonus(tx: any, userId: string, amount: number, comment: string, reason = 'bonus', saleId: string | null = null): Promise<boolean> {
  if (amount <= 0) return false;
  const contact = await ensureContact(tx, userId);
  if (!contact) return false;
  const dup = await tx.walletTransaction.findFirst({ where: { contactId: contact.id, reason, comment }, select: { id: true } });
  if (dup) return false;
  await tx.contactWallet.upsert({
    where: { contactId: contact.id },
    create: { contactId: contact.id, balance: amount },
    update: { balance: { increment: amount } },
  });
  await tx.walletTransaction.create({ data: { contactId: contact.id, amount, reason, comment, saleId } });
  return true;
}

/**
 * Атрибуция реферала: вызывается при создании пользователя (регистрация с refCode)
 * или сразу после входа/регистрации через VK (claim). Ставит referredById и начисляет
 * 25 баллов обоим. Повторно не срабатывает (advisory-lock + проверка referredById).
 */
export async function attributeReferral(newUserId: string, refCode: string): Promise<{ referrerGot: number; referredGot: number }> {
  const empty = { referrerGot: 0, referredGot: 0 };
  const code = String(refCode || '').trim().toUpperCase();
  if (!code || code.length < 4 || code.length > 16) return empty;
  const db = platformPrisma as any;
  try {
    return await db.$transaction(async (tx: any) => {
      await tx.$queryRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))::text', `ref:${newUserId}`);
      const me = await tx.user.findUnique({ where: { id: newUserId }, select: { id: true, email: true, referredById: true, createdAt: true } });
      if (!me || me.referredById) return empty;
      // Атрибуция — только для свежих регистраций по ссылке, не для старых аккаунтов
      if (Date.now() - new Date(me.createdAt).getTime() > REF_CLAIM_WINDOW_MS) return empty;
      const referrer = await tx.user.findFirst({ where: { referralCode: code }, select: { id: true, email: true } });
      if (!referrer || referrer.id === newUserId) return empty;
      await tx.user.update({ where: { id: newUserId }, data: { referredById: referrer.id } });
      const referrerGot = (await creditBonus(tx, referrer.id, REF_BONUS_REFERRER, `Бонус за приглашённого пользователя ${me.email}`)) ? REF_BONUS_REFERRER : 0;
      const referredGot = (await creditBonus(tx, newUserId, REF_BONUS_REFERRED, `Бонус за регистрацию по приглашению ${referrer.email}`)) ? REF_BONUS_REFERRED : 0;
      return { referrerGot, referredGot };
    }, { timeout: 15000 });
  } catch {
    return empty;
  }
}

/**
 * Начисление пригласившему REF_PURCHASE_PERCENT% с оплаченного заказа витрины.
 * Покупатель определяется по email платформенного аккаунта. Идемпотентно по saleId.
 * Вызывается из тенант-контекста (витрина), работает с платформенной БД напрямую.
 */
export async function accrueReferralPurchase(opts: { buyerEmail?: string | null; total: number; saleId: string; orderNumber: number | string }): Promise<number> {
  const email = String(opts.buyerEmail || '').trim().toLowerCase();
  const amount = Math.round((Number(opts.total || 0) * REF_PURCHASE_PERCENT / 100) * 100) / 100;
  if (!email || !(amount > 0) || !opts.saleId) return 0;
  const db = platformPrisma as any;
  try {
    return await db.$transaction(async (tx: any) => {
      await tx.$queryRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))::text', `ref-purchase:${opts.saleId}`);
      const dup = await tx.walletTransaction.findFirst({ where: { reason: 'referral_purchase', saleId: opts.saleId }, select: { id: true } });
      if (dup) return 0;
      const buyer = await tx.user.findUnique({ where: { email }, select: { id: true, referredById: true } });
      if (!buyer || !buyer.referredById || buyer.referredById === buyer.id) return 0;
      const credited = await creditBonus(tx, buyer.referredById, amount, `Реферальные ${REF_PURCHASE_PERCENT}% с заказа №${opts.orderNumber} (покупатель ${email})`, 'referral_purchase', opts.saleId);
      return credited ? amount : 0;
    }, { timeout: 15000 });
  } catch {
    return 0;
  }
}

/** Данные для блока «Реферальная программа» в профиле: код, баланс, список рефералов. */
export async function getReferralInfo(userId: string) {
  const db = platformPrisma as any;
  let me: any = await db.user.findUnique({ where: { id: userId }, select: { referralCode: true } });
  if (!me) return null;
  if (!me.referralCode) {
    const code = generateReferralCode();
    try {
      me = await db.user.update({ where: { id: userId }, data: { referralCode: code }, select: { referralCode: true } });
    } catch {
      me = { referralCode: code };
    }
  }
  const contact = await db.contact.findFirst({ where: { userId }, select: { id: true } });
  const wallet = contact ? await db.contactWallet.findUnique({ where: { contactId: contact.id }, select: { balance: true } }) : null;
  const referrals: any[] = await db.user.findMany({
    where: { referredById: userId },
    select: { id: true, name: true, email: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
  // Заработано с каждого реферала: сумма операций, где в комментарии есть его email
  const earnedByEmail: Record<string, number> = {};
  for (const r of referrals) earnedByEmail[r.email] = 0;
  if (contact && referrals.length) {
    const txs = await db.walletTransaction.findMany({
      where: { contactId: contact.id, comment: { contains: '@' } },
      select: { amount: true, comment: true },
    });
    for (const t of txs) {
      for (const r of referrals) {
        if (t.comment && t.comment.includes(r.email)) earnedByEmail[r.email] += t.amount;
      }
    }
  }
  return {
    code: me.referralCode as string,
    balance: (wallet?.balance ?? 0) as number,
    referrals: referrals.map(r => ({
      id: r.id, name: r.name, email: r.email, createdAt: r.createdAt,
      earned: Math.round((earnedByEmail[r.email] || 0) * 100) / 100,
    })),
  };
}
