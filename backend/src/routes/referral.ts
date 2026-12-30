import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { attributeReferral, getReferralInfo } from '../lib/referral.js';

const router = Router();
router.use(authMiddleware);

// Моя реферальная ссылка, баланс баллов и список приглашённых
router.get('/', async (req, res) => {
  try {
    const info = await getReferralInfo((req as any).user.id);
    if (!info) return res.status(404).json({ error: 'Пользователь не найден' });
    res.json(info);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Атрибуция реферала после входа/регистрации (в т.ч. через VK):
// сохранённый в localStorage ?ref= отправляется сразу после авторизации.
// Бонус начислится, только если аккаунт создан недавно и ещё без пригласившего.
router.post('/claim', async (req, res) => {
  try {
    const refCode = String(req.body?.refCode || '');
    if (!refCode) return res.status(400).json({ error: 'Не указан код приглашения' });
    const result = await attributeReferral((req as any).user.id, refCode);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
