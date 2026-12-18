import { Router } from 'express';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { createDownloadUrl } from '../lib/download-tickets.js';

const router = Router();

// Выдаёт короткую одноразовую ссылку для нативного скачивания браузером.
// Сам файл по-прежнему проверяет права через обычный authMiddleware.
router.post('/ticket', authMiddleware, (req: AuthRequest, res) => {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const target = typeof req.body?.target === 'string' ? req.body.target : '';
    const url = createDownloadUrl(req, req.user, target);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ url, expiresIn: 120 });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Некорректный адрес скачивания' });
  }
});

export default router;
