// ===== Публичный XML-фид Автозагрузки Авито =====
// ВНЕ /api и без авторизации: его забирает сервер Авито по расписанию.
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { buildAvitoFeed } from '../lib/avito.js';

const router = Router();

router.get('/:token', async (req, res) => {
  try {
    const settings = await prisma.avitoSettings.findFirst({
      where: { feedToken: String(req.params.token || '') },
    });
    if (!settings?.feedToken) return res.status(404).send('not found');
    const xml = await buildAvitoFeed();
    res.setHeader('Content-Type', 'text/xml; charset=utf-8');
    res.send(xml);
  } catch (err: any) {
    console.error('[avito-feed] error:', err.message);
    res.status(500).send('error');
  }
});

export default router;
