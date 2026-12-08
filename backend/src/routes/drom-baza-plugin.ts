// ===== Настройки плагина «Дром BAZA» (baza.drom.ru) =====
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { syncDromBaza, buildDromBazaFullPrice } from '../lib/drom.js';

const router = Router();

router.use(authMiddleware);
const adminOnly = (req: AuthRequest, res: any, next: any) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Требуются права администратора' });
  }
  next();
};

// Настройки: ключ отдаётся замаскированным (полностью виден только при вводе)
router.get('/', adminOnly, async (_req, res) => {
  try {
    const s = await prisma.dromBazaSettings.findFirst();
    res.json({
      packetId: s?.packetId || '',
      apiKeyMasked: s?.apiKey ? s.apiKey.slice(0, 4) + '…' + s.apiKey.slice(-4) : '',
      isActive: s?.isActive || false,
      autoSync: s?.autoSync ?? true,
      priceView: s?.priceView || 'base',
      lastSyncAt: s?.lastSyncAt || null,
      lastSyncResult: s?.lastSyncResult || '',
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Сохранение настроек (apiKey — только при непустом значении)
router.post('/', adminOnly, async (req, res) => {
  try {
    const { packetId, apiKey, isActive, autoSync, priceView } = req.body || {};
    const data: any = {
      packetId: typeof packetId === 'string' ? packetId.trim() : undefined,
      isActive: !!isActive,
      autoSync: autoSync !== false,
      priceView: priceView === 'for_drom' ? 'for_drom' : 'base',
    };
    if (typeof apiKey === 'string' && apiKey.trim()) data.apiKey = apiKey.trim();
    const s = await prisma.dromBazaSettings.upsert({
      where: { id: (await prisma.dromBazaSettings.findFirst())?.id || '' },
      create: data,
      update: data,
    });
    res.json({ ok: true, id: s.id });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Ручная синхронизация всех отмеченных товаров
router.post('/sync', adminOnly, async (_req, res) => {
  try {
    res.json(await syncDromBaza());
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Полный прайс CSV для обновления раз в 14 дней
router.get('/price', adminOnly, async (_req, res) => {
  try {
    const csv = await buildDromBazaFullPrice();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="drom-baza-price.csv"');
    res.send('﻿' + csv);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
