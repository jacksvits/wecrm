// ===== Настройки плагина «Авито сообщения» =====
// Активность опроса переписки и исполнитель по умолчанию для задач из Авито.
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';

const router = Router();

router.use(authMiddleware);
const adminOnly = (req: AuthRequest, res: any, next: any) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Требуются права администратора' });
  }
  next();
};

const settingsSchema = z.object({
  isActive: z.boolean().optional(),
  defaultAssigneeId: z.string().max(100).nullable().optional(),
});

// GET /api/avito-messages-settings
router.get('/', async (_req, res) => {
  try {
    const settings = await prisma.avitoMessagesSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    const userToken = await prisma.avitoSettings.findFirst({ select: { userAccessToken: true } });
    const tasksCount = await prisma.task.count({ where: { avitoChatId: { not: null } } });
    res.json({
      isActive: settings?.isActive ?? false,
      defaultAssigneeId: settings?.defaultAssigneeId || '',
      hasUserToken: !!userToken?.userAccessToken,
      tasksCount,
    });
  } catch (err: any) {
    console.error('[avito-messages-settings] GET error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/avito-messages-settings
router.post('/', adminOnly, async (req, res) => {
  try {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Некорректные данные: ' + parsed.error.issues.map((i: any) => i.message).join(', ') });
    }
    const data: any = {};
    if (parsed.data.isActive !== undefined) data.isActive = parsed.data.isActive;
    if (parsed.data.defaultAssigneeId !== undefined) data.defaultAssigneeId = parsed.data.defaultAssigneeId || null;
    if (!Object.keys(data).length) return res.status(400).json({ error: 'Нечего сохранять' });
    const existing = await prisma.avitoMessagesSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    const settings = existing
      ? await prisma.avitoMessagesSettings.update({ where: { id: existing.id }, data })
      : await prisma.avitoMessagesSettings.create({ data });
    res.json({ ok: true, isActive: settings.isActive });
  } catch (err: any) {
    console.error('[avito-messages-settings] POST error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
