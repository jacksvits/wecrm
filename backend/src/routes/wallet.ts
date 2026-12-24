import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();
router.use(authMiddleware);

router.get('/:contactId', async (req, res) => {
  try {
    const wallet = await prisma.contactWallet.findUnique({ where: { contactId: req.params.contactId } });
    const transactions = await prisma.walletTransaction.findMany({
      where: { contactId: req.params.contactId }, orderBy: { createdAt: 'desc' }, take: 50,
    });
    res.json({ balance: wallet?.balance ?? 0, transactions });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post('/:contactId/adjust', async (req: any, res) => {
  if (!['admin', 'manager'].includes(req.user?.role) && !req.user?.stockAccess) return res.status(403).json({ error: 'Недостаточно прав' });
  const amount = Number(req.body?.amount);
  if (!Number.isFinite(amount) || amount === 0) return res.status(400).json({ error: 'Сумма корректировки должна быть ненулевым числом' });
  try {
    const result = await prisma.$transaction(async (tx) => {
      const w = await tx.contactWallet.upsert({
        where: { contactId: req.params.contactId },
        create: { contactId: req.params.contactId, balance: 0 },
        update: {},
      });
      const next = Math.round((w.balance + amount) * 100) / 100;
      if (next < 0) throw new Error(`Недостаточно баллов на счёте (доступно ${w.balance})`);
      const upd = await tx.contactWallet.update({ where: { id: w.id }, data: { balance: next } });
      await tx.walletTransaction.create({
        data: {
          contactId: req.params.contactId, amount: Math.round(amount * 100) / 100,
          reason: amount > 0 ? 'bonus' : 'adjust', comment: req.body?.comment || 'Ручная корректировка',
        },
      });
      return upd;
    });
    res.json({ balance: result.balance });
  } catch (e: any) { res.status(400).json({ error: e.message }); }
});

export default router;
