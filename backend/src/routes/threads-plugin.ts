// Плагин «Скачивание из Threads» — резолв ссылки на пост и отдача медиа на скачивание.
// Ядро — lib/threads.ts (VPN-прокси обязателен: threads.com заблокирован на сервере).
// Настроек у плагина нет: доступен любому авторизованному пользователю.
import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { resolveThreadsMedia, streamThreadsMedia, isAllowedMediaUrl } from '../lib/threads.js';

const router = Router();

router.use(authMiddleware);

// POST /api/threads-plugin/resolve — { url } -> { postUrl, title, media: [{kind,url,width,height}] }
router.post('/resolve', async (req, res) => {
  try {
    const url = String(req.body?.url || '');
    const result = await resolveThreadsMedia(url);
    res.json(result);
  } catch (err: any) {
    console.error('[threads] resolve error:', err.message);
    res.status(400).json({ error: err.message || 'Не удалось разобрать ссылку Threads' });
  }
});

// GET /api/threads-plugin/download?u=<url> — стрим файла на скачивание
router.get('/download', async (req, res) => {
  try {
    const u = String(req.query.u || '');
    if (!u || !isAllowedMediaUrl(u)) {
      return res.status(400).json({ error: 'Недопустимый URL медиа' });
    }
    await streamThreadsMedia(u, res);
  } catch (err: any) {
    console.error('[threads] download error:', err.message);
    if (!res.headersSent) res.status(502).json({ error: err.message || 'Ошибка скачивания' });
    else res.end();
  }
});

export default router;
